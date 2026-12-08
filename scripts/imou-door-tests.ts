// Save as: scripts/imou-door-tests.ts  (in your project folder)
// Run:     npx tsx scripts/imou-door-tests.ts keys
// Commands: keys | power | records | wake
// Self-contained: no other project files needed. Reads .env from the folder you run it in.

import { createHash, createHmac, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

// ---------- load .env (tiny loader, no packages needed) ----------
function loadEnvFile(): void {
  const file = resolve(process.cwd(), ".env");
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    let value = m[2];
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[m[1]] === undefined) process.env[m[1]] = value;
  }
}
loadEnvFile();

const BASE = (process.env.IMOU_OPENAPI_BASE_URL ?? "").replace(/\/+$/, "");
const APP_ID = process.env.IMOU_APP_ID ?? "";
const APP_SECRET = process.env.IMOU_APP_SECRET ?? "";
const DEVICE_ID = process.env.IMOU_LOCK_DEVICE_ID ?? "";

// ---------- signing and requests ----------
function buildSign(time: number, nonce: string): string {
  const message = `time:${time},nonce:${nonce},appSecret:${APP_SECRET}`;
  const key = createHash("sha256")
    .update(APP_SECRET)
    .digest("hex")
    .toLowerCase();
  return createHmac("sha256", key).update(message).digest("base64");
}

interface ImouResult {
  code: string;
  msg: string;
  data?: any;
}

async function post(
  path: string,
  params: Record<string, unknown>,
): Promise<ImouResult> {
  const time = Math.floor(Date.now() / 1000);
  const nonce = randomUUID();
  const body = {
    id: randomUUID(),
    system: {
      ver: "1.0",
      appId: APP_ID,
      sign: buildSign(time, nonce),
      time,
      nonce,
    },
    params,
  };
  const response = await fetch(`${BASE}/openapi/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const json = (await response.json()) as { result?: ImouResult };
  if (!json.result) throw new Error(`${path}: response had no result object`);
  return json.result;
}

async function getToken(): Promise<string> {
  const result = await post("accessToken", {});
  if (result.code !== "0")
    throw new Error(`accessToken: ${result.code} ${result.msg}`);
  return result.data.accessToken as string;
}

// Returns the FULL data object, so nothing in the response is hidden.
async function call(
  method: string,
  extra: Record<string, unknown> = {},
): Promise<any> {
  const token = await getToken();
  const result = await post(method, { token, deviceId: DEVICE_ID, ...extra });
  if (result.code !== "0")
    throw new Error(`${method}: ${result.code} ${result.msg}`);
  return result.data;
}

// ---------- commands ----------
async function main(): Promise<void> {
  const missing = [
    ["IMOU_OPENAPI_BASE_URL", BASE],
    ["IMOU_APP_ID", APP_ID],
    ["IMOU_APP_SECRET", APP_SECRET],
    ["IMOU_LOCK_DEVICE_ID", DEVICE_ID],
  ].filter(([, value]) => !value);
  if (missing.length > 0) {
    throw new Error(
      `Missing in .env: ${missing.map(([name]) => name).join(", ")}`,
    );
  }

  const command = process.argv[2];
  switch (command) {
    case "keys": {
      const data = await call("getDoorKeys");
      console.log("Full response data:");
      console.log(JSON.stringify(data, null, 2));
      console.log(
        `Number of keys: ${Array.isArray(data?.keys) ? data.keys.length : "n/a"}`,
      );
      break;
    }
    case "power":
      console.log(JSON.stringify(await call("getDevicePowerInfo"), null, 2));
      break;
    case "records": {
      const count = Number(process.argv[3] ?? 30);
      console.log(
        JSON.stringify(
          await call("getOpenDoorRecord", { recordId: "-1", count }),
          null,
          2,
        ),
      );
      break;
    }
    case "wake":
      await call("wakeUpDevice");
      console.log("wakeUpDevice: success");
      break;
    default:
      console.log(
        "Usage: npx tsx scripts/imou-door-tests.ts <keys|power|records [count]|wake>",
      );
      process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
