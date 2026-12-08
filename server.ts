import "./src/env-loader";
import path from "path";
import express from "express";
import { createServer as createViteServer } from "vite";
import { createExpressApp } from "./src/server-app";
import { seedSuperAdmin } from "./src/db/seed-super-admin";
import { ensureEnhancedColumns, ensurePushTables, ensureServiceVisibilitySchema, ensureDoorAccessSchema } from "./src/db/index";
import { runStatusTransitions } from "./src/services/reservation-logic";

export async function createServer() {
  const app = createExpressApp();

  let PORT = 3000;
  const portIdx = process.argv.indexOf("--port");
  if (portIdx !== -1 && process.argv[portIdx + 1]) {
    PORT = parseInt(process.argv[portIdx + 1], 10) || 3000;
  } else if (process.env.PORT) {
    PORT = parseInt(process.env.PORT, 10) || 3000;
  }

  let HOST = "0.0.0.0";
  const hostIdx = process.argv.indexOf("--host");
  if (hostIdx !== -1 && process.argv[hostIdx + 1]) {
    HOST = process.argv[hostIdx + 1];
  }

  // Run Super Admin DB-level idempotent seed & verify enhanced table columns lazily in background
  seedSuperAdmin().catch((err: any) => {
    console.warn("[Super Admin Seed Notice]:", err.message || err);
  });

  ensureEnhancedColumns().catch((err: any) => {
    console.warn("[DB Columns Check Notice]:", err.message || err);
  });

  ensurePushTables().catch((err: any) => {
    console.warn("[DB Push Tables Check Notice]:", err.message || err);
  });

  ensureServiceVisibilitySchema().catch((err: any) => {
    console.warn("[DB Service Visibility Check Notice]:", err.message || err);
  });

  ensureDoorAccessSchema().catch((err: any) => {
    console.warn("[DB Door Access Check Notice]:", err.message || err);
  });

  // Vite middleware for development vs static build in production
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  return { app, PORT, HOST };
}

// Global safety net to prevent transient background errors from crashing the dev server process
process.on("unhandledRejection", (reason) => {
  console.warn("[Unhandled Rejection Notice (handled)]:", reason);
});
process.on("uncaughtException", (err) => {
  console.warn("[Uncaught Exception Notice (handled)]:", err?.message || err);
});

// Start listener for local development / Cloud Run environments
async function startServer() {
  const { app, PORT, HOST } = await createServer();
  const server = app.listen(PORT, HOST, () => {
    console.log(`Server running on http://${HOST}:${PORT}`);
  });

  server.on("error", (err: any) => {
    if (err.code === "EADDRINUSE") {
      console.warn(`[Server] Port ${PORT} busy, retrying in 1s...`);
      setTimeout(() => {
        try {
          server.close();
        } catch {}
        server.listen(PORT, "0.0.0.0");
      }, 1000);
    } else {
      console.error("[Server Error]:", err);
    }
  });

  process.on("SIGTERM", () => {
    server.close(() => process.exit(0));
  });
  process.on("SIGINT", () => {
    server.close(() => process.exit(0));
  });

  return server;
}

// In Node/TS execution, start server
if (process.env.VERCEL !== "1") {
  startServer().catch((err) => {
    console.error("Failed to start server:", err);
  });
}

export default createExpressApp;
