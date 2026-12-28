import { Router, type Request, type Response } from "express";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
  type WebAuthnCredential,
} from "@simplewebauthn/server";
import { and, eq, gt, isNull, lt, sql } from "drizzle-orm";
import crypto from "crypto";
import { db } from "../db/index.js";
import {
  passkeyAuthRateLimits,
  passkeyChallenges,
  passkeys,
  users,
} from "../db/schema.js";
import { createSession, validateSession, type ActiveSession } from "./session-manager.js";

const router = Router();
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const RATE_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_ATTEMPTS = 20;
const MAX_STORED_DATA_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_DEVICE_NAME_LENGTH = 64;

type ChallengePurpose = "registration" | "authentication";
type MemberSession = ActiveSession & { role: "user"; userId: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRegistrationResponse(
  value: unknown,
): value is RegistrationResponseJSON {
  if (!isRecord(value) || !isRecord(value.response)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.rawId === "string" &&
    value.type === "public-key" &&
    typeof value.response.clientDataJSON === "string" &&
    typeof value.response.attestationObject === "string" &&
    isRecord(value.clientExtensionResults)
  );
}

function isAuthenticationResponse(
  value: unknown,
): value is AuthenticationResponseJSON {
  if (!isRecord(value) || !isRecord(value.response)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.rawId === "string" &&
    value.type === "public-key" &&
    typeof value.response.clientDataJSON === "string" &&
    typeof value.response.authenticatorData === "string" &&
    typeof value.response.signature === "string" &&
    isRecord(value.clientExtensionResults)
  );
}

function sha256(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function getWebAuthnConfig(): { rpId: string; origins: string[] } {
  const rpId = process.env.PASSKEY_RP_ID?.trim().toLowerCase();
  const origins = (process.env.PASSKEY_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (!rpId || !origins.length || /[/:]/.test(rpId)) {
    throw new Error("Passkey RP ID or allowed origins are not configured");
  }

  const normalizedOrigins = origins.map((origin) => {
    const parsed = new URL(origin);
    const localOrigin = parsed.hostname === "localhost";
    const hostMatchesRpId =
      rpId === "localhost"
        ? localOrigin
        : parsed.hostname === rpId || parsed.hostname.endsWith(`.${rpId}`);
    if (
      parsed.origin !== origin ||
      (parsed.protocol !== "https:" && !(localOrigin && parsed.protocol === "http:")) ||
      !hostMatchesRpId
    ) {
      throw new Error("Passkey allowed origin does not match the RP ID");
    }
    return parsed.origin;
  });

  return { rpId, origins: [...new Set(normalizedOrigins)] };
}

function getClientChallenge(response: unknown): string | null {
  if (!isRecord(response) || !isRecord(response.response)) return null;
  const encoded = response.response.clientDataJSON;
  if (
    typeof encoded !== "string" ||
    encoded.length > 8192 ||
    !/^[A-Za-z0-9_-]+$/.test(encoded)
  ) {
    return null;
  }

  try {
    const clientData = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8"),
    ) as { challenge?: unknown };
    return typeof clientData.challenge === "string" &&
      /^[A-Za-z0-9_-]{16,256}$/.test(clientData.challenge)
      ? clientData.challenge
      : null;
  } catch {
    return null;
  }
}

async function storeChallenge(
  challenge: string,
  purpose: ChallengePurpose,
  userId: string | null,
): Promise<void> {
  const now = new Date();
  await db
    .delete(passkeyChallenges)
    .where(
      lt(
        passkeyChallenges.expiresAt,
        new Date(now.getTime() - MAX_STORED_DATA_AGE_MS),
      ),
    );
  await db.insert(passkeyChallenges).values({
    challengeHash: sha256(challenge),
    purpose,
    userId,
    expiresAt: new Date(now.getTime() + CHALLENGE_TTL_MS),
  });
}

async function consumeChallenge(
  challenge: string,
  purpose: ChallengePurpose,
  userId: string | null,
): Promise<"valid" | "expired" | "used" | "invalid"> {
  const challengeHash = sha256(challenge);
  const now = new Date();
  const userCondition =
    userId === null
      ? isNull(passkeyChallenges.userId)
      : eq(passkeyChallenges.userId, userId);
  const [consumed] = await db
    .update(passkeyChallenges)
    .set({ consumedAt: now })
    .where(
      and(
        eq(passkeyChallenges.challengeHash, challengeHash),
        eq(passkeyChallenges.purpose, purpose),
        userCondition,
        isNull(passkeyChallenges.consumedAt),
        gt(passkeyChallenges.expiresAt, now),
      ),
    )
    .returning({ id: passkeyChallenges.id });

  if (consumed) return "valid";

  const [existing] = await db
    .select({
      expiresAt: passkeyChallenges.expiresAt,
      consumedAt: passkeyChallenges.consumedAt,
      userId: passkeyChallenges.userId,
    })
    .from(passkeyChallenges)
    .where(
      and(
        eq(passkeyChallenges.challengeHash, challengeHash),
        eq(passkeyChallenges.purpose, purpose),
      ),
    )
    .limit(1);

  if (!existing || existing.userId !== userId) return "invalid";
  if (existing.expiresAt <= now) return "expired";
  if (existing.consumedAt) return "used";
  return "invalid";
}

async function isAuthenticationRateLimited(req: Request): Promise<boolean> {
  const ipAddress = req.ip || req.socket.remoteAddress || "unknown";
  const ipHash = sha256(ipAddress);
  const now = new Date();
  const windowStart = new Date(now.getTime() - RATE_WINDOW_MS);

  await db
    .delete(passkeyAuthRateLimits)
    .where(
      lt(
        passkeyAuthRateLimits.windowStartedAt,
        new Date(now.getTime() - MAX_STORED_DATA_AGE_MS),
      ),
    );

  const [result] = await db
    .insert(passkeyAuthRateLimits)
    .values({ ipHash, attempts: 1, windowStartedAt: now })
    .onConflictDoUpdate({
      target: passkeyAuthRateLimits.ipHash,
      set: {
        attempts: sql`CASE WHEN ${passkeyAuthRateLimits.windowStartedAt} <= ${windowStart} THEN 1 ELSE ${passkeyAuthRateLimits.attempts} + 1 END`,
        windowStartedAt: sql`CASE WHEN ${passkeyAuthRateLimits.windowStartedAt} <= ${windowStart} THEN ${now} ELSE ${passkeyAuthRateLimits.windowStartedAt} END`,
      },
    })
    .returning({ attempts: passkeyAuthRateLimits.attempts });

  return (result?.attempts ?? RATE_LIMIT_MAX_ATTEMPTS + 1) > RATE_LIMIT_MAX_ATTEMPTS;
}

async function requireMemberSession(
  req: Request,
  res: Response,
): Promise<MemberSession | null> {
  const authorization = req.headers.authorization;
  const token = authorization?.startsWith("Bearer ")
    ? authorization.slice(7)
    : (req.headers["x-session-token"] as string | undefined);

  if (!token) {
    res.status(401).json({ errorCode: "session_required" });
    return null;
  }

  const validation = await validateSession(token);
  if (!validation.valid || !validation.session) {
    res.status(401).json({ errorCode: "session_invalid" });
    return null;
  }
  const session = validation.session;

  if (!isMemberSession(session)) {
    res.status(403).json({ errorCode: "members_only" });
    return null;
  }

  return session;
}

function sendServerError(res: Response): void {
  res.status(500).json({ errorCode: "passkey_server_error" });
}

function isMemberSession(session: ActiveSession): session is MemberSession {
  return session.role === "user" && typeof session.userId === "string";
}

function sendChallengeError(
  res: Response,
  result: "expired" | "used" | "invalid",
): void {
  const errorCode =
    result === "expired"
      ? "challenge_expired"
      : result === "used"
        ? "challenge_used"
        : "challenge_invalid";
  res.status(400).json({ errorCode });
}

router.post(
  "/registration/options",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const session = await requireMemberSession(req, res);
      if (!session) return;

      const config = getWebAuthnConfig();
      const [user] = await db
        .select({ id: users.id, email: users.email, name: users.name })
        .from(users)
        .where(eq(users.id, session.userId))
        .limit(1);
      if (!user) {
        res.status(401).json({ errorCode: "session_invalid" });
        return;
      }

      const existingPasskeys = await db
        .select({
          credentialId: passkeys.credentialId,
          transports: passkeys.transports,
        })
        .from(passkeys)
        .where(eq(passkeys.userId, user.id));

      const options = await generateRegistrationOptions({
        rpName: "St. Mark Music & Instruments",
        rpID: config.rpId,
        userID: Buffer.from(user.id, "utf8"),
        userName: user.email,
        userDisplayName: user.name,
        timeout: 60_000,
        attestationType: "none",
        excludeCredentials: existingPasskeys.map((passkey) => ({
          id: passkey.credentialId,
          transports: passkey.transports,
        })),
        authenticatorSelection: {
          residentKey: "required",
          userVerification: "required",
        },
      });

      await storeChallenge(options.challenge, "registration", user.id);
      res.json({ options });
    } catch {
      sendServerError(res);
    }
  },
);

router.post(
  "/registration/verify",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const session = await requireMemberSession(req, res);
      if (!session) return;

      const response: unknown = req.body?.response;
      const challenge = getClientChallenge(response);
      if (!challenge || !isRegistrationResponse(response)) {
        res.status(400).json({ errorCode: "passkey_response_invalid" });
        return;
      }

      const challengeStatus = await consumeChallenge(
        challenge,
        "registration",
        session.userId,
      );
      if (challengeStatus !== "valid") {
        sendChallengeError(res, challengeStatus);
        return;
      }

      const config = getWebAuthnConfig();
      const verification = await verifyRegistrationResponse({
        response,
        expectedChallenge: challenge,
        expectedOrigin: config.origins,
        expectedRPID: config.rpId,
        requireUserVerification: true,
      });

      if (
        !verification.verified ||
        !verification.registrationInfo ||
        !verification.registrationInfo.userVerified ||
        verification.registrationInfo.credential.id !== response.id
      ) {
        res.status(400).json({ errorCode: "passkey_verification_failed" });
        return;
      }

      const rawDeviceName = req.body?.deviceName;
      const deviceName =
        typeof rawDeviceName === "string"
          ? rawDeviceName.trim().slice(0, MAX_DEVICE_NAME_LENGTH)
          : "";
      const transports = Array.isArray(response.response.transports)
        ? response.response.transports.filter(
            (transport: unknown): transport is string =>
              typeof transport === "string",
          )
        : [];
      const credential = verification.registrationInfo.credential;

      const [saved] = await db
        .insert(passkeys)
        .values({
          userId: session.userId,
          credentialId: credential.id,
          publicKey: Buffer.from(credential.publicKey).toString("base64url"),
          counter: credential.counter,
          transports,
          deviceName: deviceName || "Passkey",
        })
        .returning({
          id: passkeys.id,
          deviceName: passkeys.deviceName,
          createdAt: passkeys.createdAt,
        });

      res.status(201).json({ passkey: saved });
    } catch (error) {
      if (isRecord(error) && error.code === "23505") {
        res.status(409).json({ errorCode: "passkey_already_registered" });
        return;
      }
      sendServerError(res);
    }
  },
);

router.post(
  "/authentication/options",
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (await isAuthenticationRateLimited(req)) {
        res.status(429).json({ errorCode: "rate_limited" });
        return;
      }

      const config = getWebAuthnConfig();
      const options = await generateAuthenticationOptions({
        rpID: config.rpId,
        timeout: 60_000,
        userVerification: "required",
      });
      await storeChallenge(options.challenge, "authentication", null);
      res.json({ options });
    } catch {
      sendServerError(res);
    }
  },
);

router.post(
  "/authentication/verify",
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (await isAuthenticationRateLimited(req)) {
        res.status(429).json({ errorCode: "rate_limited" });
        return;
      }

      const response: unknown = req.body?.response;
      const challenge = getClientChallenge(response);
      if (!challenge || !isAuthenticationResponse(response)) {
        res.status(400).json({ errorCode: "passkey_response_invalid" });
        return;
      }

      const challengeStatus = await consumeChallenge(
        challenge,
        "authentication",
        null,
      );
      if (challengeStatus !== "valid") {
        sendChallengeError(res, challengeStatus);
        return;
      }

      const [passkey] = await db
        .select()
        .from(passkeys)
        .where(eq(passkeys.credentialId, response.id))
        .limit(1);
      if (!passkey) {
        res.status(404).json({ errorCode: "passkey_unknown" });
        return;
      }

      const [user] = await db
        .select()
        .from(users)
        .where(eq(users.id, passkey.userId))
        .limit(1);
      if (!user) {
        res.status(404).json({ errorCode: "passkey_unknown" });
        return;
      }

      const expectedUserHandle = Buffer.from(user.id, "utf8").toString("base64url");
      if (
        !isRecord(response.response) ||
        response.response.userHandle !== expectedUserHandle
      ) {
        res.status(401).json({ errorCode: "passkey_verification_failed" });
        return;
      }

      const config = getWebAuthnConfig();
      const credential: WebAuthnCredential = {
        id: passkey.credentialId,
        publicKey: new Uint8Array(Buffer.from(passkey.publicKey, "base64url")),
        counter: passkey.counter,
        transports: passkey.transports,
      };
      const verification = await verifyAuthenticationResponse({
        response,
        expectedChallenge: challenge,
        expectedOrigin: config.origins,
        expectedRPID: config.rpId,
        credential,
        requireUserVerification: true,
      });

      if (!verification.verified || !verification.authenticationInfo.userVerified) {
        res.status(401).json({ errorCode: "passkey_verification_failed" });
        return;
      }

      if (user.approvalStatus === "pending") {
        res.status(403).json({ errorCode: "account_pending" });
        return;
      }
      if (user.approvalStatus === "rejected") {
        res.status(403).json({ errorCode: "account_rejected" });
        return;
      }
      if (!user.isActive || user.approvalStatus !== "approved") {
        res.status(403).json({ errorCode: "account_deactivated" });
        return;
      }

      const [updated] = await db
        .update(passkeys)
        .set({
          counter: verification.authenticationInfo.newCounter,
          lastUsedAt: new Date(),
        })
        .where(
          and(
            eq(passkeys.id, passkey.id),
            eq(passkeys.counter, passkey.counter),
          ),
        )
        .returning({ id: passkeys.id });
      if (!updated) {
        res.status(401).json({ errorCode: "passkey_verification_failed" });
        return;
      }

      const { token, session } = await createSession(user.id, "user");
      res.json({ token, profile: session.user });
    } catch {
      sendServerError(res);
    }
  },
);

router.get("/", async (req: Request, res: Response): Promise<void> => {
  try {
    const session = await requireMemberSession(req, res);
    if (!session) return;

    const rows = await db
      .select({
        id: passkeys.id,
        deviceName: passkeys.deviceName,
        transports: passkeys.transports,
        createdAt: passkeys.createdAt,
        lastUsedAt: passkeys.lastUsedAt,
      })
      .from(passkeys)
      .where(eq(passkeys.userId, session.userId))
      .orderBy(passkeys.createdAt);
    res.json({ passkeys: rows });
  } catch {
    sendServerError(res);
  }
});

router.delete("/:id", async (req: Request, res: Response): Promise<void> => {
  try {
    const session = await requireMemberSession(req, res);
    if (!session) return;

    const passkeyId = req.params.id;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(passkeyId)) {
      res.status(400).json({ errorCode: "passkey_id_invalid" });
      return;
    }

    const [removed] = await db
      .delete(passkeys)
      .where(
        and(
          eq(passkeys.id, passkeyId),
          eq(passkeys.userId, session.userId),
        ),
      )
      .returning({ id: passkeys.id });
    if (!removed) {
      res.status(404).json({ errorCode: "passkey_not_found" });
      return;
    }
    res.json({ success: true });
  } catch {
    sendServerError(res);
  }
});

export default router;
