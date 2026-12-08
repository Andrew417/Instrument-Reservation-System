import { createHash, createHmac, randomUUID } from "node:crypto";

export interface ImouConfig {
  baseUrl: string; // https://openapi-<DataCenter>.easy4ip.com
  appId: string;
  appSecret: string;
}

export interface ImouResult<T = unknown> {
  code: string;
  msg: string;
  data: T;
}

export class ImouError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(`Imou ${code}: ${message}`);
  }
}

export function loadImouConfig(): ImouConfig {
  const read = (name: string): string => {
    const value = process.env[name];
    if (!value) throw new Error(`Missing env var ${name}`);
    return value;
  };
  return {
    baseUrl: read("IMOU_OPENAPI_BASE_URL").replace(/\/+$/, ""),
    appId: read("IMOU_APP_ID"),
    appSecret: read("IMOU_APP_SECRET"),
  };
}

/** sign = Base64(HMAC-SHA256(message, key = lowercase hex SHA-256(appSecret))) */
export function buildSignature(
  time: number,
  nonce: string,
  appSecret: string,
): string {
  const key = createHash("sha256").update(appSecret, "utf8").digest("hex");
  const message = `time:${time},nonce:${nonce},appSecret:${appSecret}`;
  return createHmac("sha256", key).update(message, "utf8").digest("base64");
}

async function post<T>(
  config: ImouConfig,
  path: string,
  params: Record<string, unknown>,
): Promise<ImouResult<T>> {
  const time = Math.floor(Date.now() / 1000);
  const nonce = randomUUID();
  const response = await fetch(`${config.baseUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json;charset=UTF-8" },
    body: JSON.stringify({
      id: randomUUID(),
      system: {
        ver: "1.0",
        appId: config.appId,
        sign: buildSignature(time, nonce, config.appSecret),
        time,
        nonce,
      },
      params,
    }),
  });
  if (!response.ok) throw new Error(`Imou HTTP ${response.status}`);
  const body = (await response.json()) as { result: ImouResult<T> };
  return body.result;
}

// ---- Token cache (in-memory; fine for a single server process) ----
let cached: { token: string; expiresAt: number } | null = null;
let inflight: Promise<string> | null = null;

async function fetchToken(config: ImouConfig): Promise<string> {
  const result = await post<{ accessToken: string; expireTime: number }>(
    config,
    "/openapi/accessToken",
    {},
  );
  if (result.code !== "0") throw new ImouError(result.code, result.msg);
  cached = {
    token: result.data.accessToken,
    // expireTime = remaining seconds. Refresh 10 minutes early.
    expiresAt: Date.now() + (result.data.expireTime - 600) * 1000,
  };
  return cached.token;
}

export async function getAccessToken(
  config: ImouConfig,
  forceRefresh = false,
): Promise<string> {
  if (!forceRefresh && cached && Date.now() < cached.expiresAt)
    return cached.token;
  // Share one request between concurrent callers: tokens are meant to be minted rarely.
  inflight ??= fetchToken(config).finally(() => {
    inflight = null;
  });
  return inflight;
}

/** v2 capability calls: POST /openapi/v2/<method> */
export async function callImouV2<T = unknown>(
  config: ImouConfig,
  method: string,
  params: Record<string, unknown>,
): Promise<ImouResult<T>> {
  const run = async (forceRefresh: boolean) =>
    post<T>(config, `/openapi/v2/${method}`, {
      token: await getAccessToken(config, forceRefresh),
      ...params,
    });

  let result = await run(false);
  if (result.code === "TK1002") result = await run(true); // expired: refresh once, retry once
  return result;
}

/** Legacy calls (door APIs etc.): POST /openapi/<method> */
export async function callImouLegacy<T = unknown>(
  config: ImouConfig,
  method: string,
  params: Record<string, unknown>,
): Promise<ImouResult<T>> {
  const run = async (forceRefresh: boolean) =>
    post<T>(config, `/openapi/${method}`, {
      token: await getAccessToken(config, forceRefresh),
      ...params,
    });

  let result = await run(false);
  if (result.code === "TK1002") result = await run(true);
  return result;
}
