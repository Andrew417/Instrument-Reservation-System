export interface SafeJsonResult<T = any> {
  ok: boolean;
  status: number;
  data: T | null;
  isNonJson: boolean;
}

/**
 * Safely parses a Fetch Response as JSON without throwing SyntaxError when an
 * HTML page (such as a server warm-up page or proxy error) is returned.
 */
export async function parseJsonSafe<T = any>(
  res: Response,
): Promise<SafeJsonResult<T>> {
  const contentType = (res.headers.get("content-type") || "").toLowerCase();
  if (!contentType.includes("application/json")) {
    return {
      ok: false,
      status: res.status,
      data: null,
      isNonJson: true,
    };
  }
  try {
    const data = (await res.json()) as T;
    return {
      ok: res.ok,
      status: res.status,
      data,
      isNonJson: false,
    };
  } catch {
    return {
      ok: false,
      status: res.status,
      data: null,
      isNonJson: true,
    };
  }
}

const TRANSIENT_HTTP_STATUSES = new Set([502, 503, 504]);

/**
 * Fetches JSON and retries briefly if the server/proxy returns a non-JSON
 * warm-up HTML page, transient 502/503/504 gateway response, or temporary
 * network error while booting or restarting.
 */
export async function fetchJsonWithRetry<T = any>(
  input: RequestInfo | URL,
  init?: RequestInit & { retries?: number; retryDelayMs?: number },
): Promise<SafeJsonResult<T>> {
  const { retries = 2, retryDelayMs = 800, ...fetchInit } = init || {};
  let attempt = 0;
  while (true) {
    try {
      const res = await fetch(input, fetchInit);
      const parsed = await parseJsonSafe<T>(res);
      const shouldRetry =
        (parsed.isNonJson || TRANSIENT_HTTP_STATUSES.has(parsed.status)) &&
        attempt < retries &&
        !fetchInit.signal?.aborted;
      if (!shouldRetry) {
        return parsed;
      }
    } catch (err: any) {
      if (
        err?.name === "AbortError" ||
        fetchInit.signal?.aborted ||
        attempt >= retries
      ) {
        throw err;
      }
    }
    attempt += 1;
    await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
  }
}
