import {
  browserSupportsWebAuthnAutofill,
  browserSupportsWebAuthn,
  platformAuthenticatorIsAvailable,
  startAuthentication,
  startRegistration,
  WebAuthnAbortService,
} from "@simplewebauthn/browser";
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from "@simplewebauthn/browser";
import type { UserProfile } from "../contexts/AuthContext";
import { isInAppBrowser } from "./push-client";

export type PasskeyAvailability =
  | { supported: true }
  | { supported: false; reason: "unsupported" | "in_app" };

export interface PasskeyRecord {
  id: string;
  deviceName: string;
  transports: string[];
  createdAt: string;
  lastUsedAt: string | null;
}

export function isMobilePasskeyDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  return (
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

interface ApiResult<T> {
  response: globalThis.Response;
  data: T;
}

async function requestJson<T>(
  path: string,
  options: RequestInit = {},
  sessionToken?: string,
): Promise<ApiResult<T>> {
  const headers = new Headers(options.headers);
  headers.set("Content-Type", "application/json");
  if (sessionToken) headers.set("Authorization", `Bearer ${sessionToken}`);

  const response = await fetch(path, { ...options, headers });
  const data = (await response.json().catch(() => ({}))) as T;
  return { response, data };
}

function getErrorCode(data: unknown, fallback: string): string {
  if (
    typeof data === "object" &&
    data !== null &&
    "errorCode" in data &&
    typeof data.errorCode === "string"
  ) {
    return data.errorCode;
  }
  return fallback;
}

function isCancellation(error: unknown): boolean {
  return getErrorName(error) === "NotAllowedError" ||
    getErrorName(error) === "AbortError";
}

function getErrorName(error: unknown): string | null {
  return typeof error === "object" &&
    error !== null &&
    "name" in error &&
    typeof error.name === "string"
    ? error.name
    : null;
}

function getBrowserOperationError(error: unknown): string {
  const name = getErrorName(error);
  if (name === "InvalidStateError") return "passkey_already_registered";
  if (name === "SecurityError" || name === "NotSupportedError") {
    return "unsupported";
  }
  return isCancellation(error) ? "cancelled" : "network_error";
}

export async function getPasskeyAvailability(): Promise<PasskeyAvailability> {
  try {
    if (!isMobilePasskeyDevice()) {
      return { supported: false, reason: "unsupported" };
    }
    if (isInAppBrowser()) return { supported: false, reason: "in_app" };
    if (!browserSupportsWebAuthn()) {
      return { supported: false, reason: "unsupported" };
    }
    if (!(await browserSupportsWebAuthnAutofill())) {
      return { supported: false, reason: "unsupported" };
    }

    return (await platformAuthenticatorIsAvailable())
      ? { supported: true }
      : { supported: false, reason: "unsupported" };
  } catch {
    return { supported: false, reason: "unsupported" };
  }
}

export function cancelPasskeyAuthentication(): void {
  WebAuthnAbortService.cancelCeremony();
}

export async function authenticateWithPasskey(
  useBrowserAutofill = false,
  signal?: AbortSignal,
): Promise<
  | { success: true; token: string; profile: UserProfile }
  | { success: false; errorCode: string }
> {
  try {
    const optionsResult = await requestJson<{
      options?: PublicKeyCredentialRequestOptionsJSON;
    }>("/api/auth/passkeys/authentication/options", {
      method: "POST",
      signal,
    });
    if (!optionsResult.response.ok || !optionsResult.data.options) {
      return {
        success: false,
        errorCode: getErrorCode(optionsResult.data, "passkey_server_error"),
      };
    }
    if (signal?.aborted) {
      return { success: false, errorCode: "cancelled" };
    }

    const response: AuthenticationResponseJSON = await startAuthentication({
      optionsJSON: optionsResult.data.options,
      useBrowserAutofill,
      overrideGetOptions: signal
        ? (options) => ({ ...options, signal })
        : undefined,
    });
    const verifyResult = await requestJson<{
      token?: string;
      profile?: UserProfile;
    }>(
      "/api/auth/passkeys/authentication/verify",
      {
        method: "POST",
        body: JSON.stringify({ response }),
      },
    );
    if (
      !verifyResult.response.ok ||
      typeof verifyResult.data.token !== "string" ||
      !verifyResult.data.profile
    ) {
      return {
        success: false,
        errorCode: getErrorCode(verifyResult.data, "passkey_server_error"),
      };
    }

    return {
      success: true,
      token: verifyResult.data.token,
      profile: verifyResult.data.profile,
    };
  } catch (error) {
    return {
      success: false,
      errorCode: getBrowserOperationError(error),
    };
  }
}

export async function registerPasskey(
  sessionToken: string,
  deviceName: string,
): Promise<{ success: true } | { success: false; errorCode: string }> {
  try {
    const optionsResult = await requestJson<{
      options?: PublicKeyCredentialCreationOptionsJSON;
    }>(
      "/api/auth/passkeys/registration/options",
      { method: "POST" },
      sessionToken,
    );
    if (!optionsResult.response.ok || !optionsResult.data.options) {
      return {
        success: false,
        errorCode: getErrorCode(optionsResult.data, "passkey_server_error"),
      };
    }

    const response: RegistrationResponseJSON = await startRegistration({
      optionsJSON: optionsResult.data.options,
    });
    const verifyResult = await requestJson(
      "/api/auth/passkeys/registration/verify",
      {
        method: "POST",
        body: JSON.stringify({ response, deviceName }),
      },
      sessionToken,
    );
    if (!verifyResult.response.ok) {
      return {
        success: false,
        errorCode: getErrorCode(
          verifyResult.data,
          "passkey_server_error",
        ),
      };
    }

    return { success: true };
  } catch (error) {
    return {
      success: false,
      errorCode: getBrowserOperationError(error),
    };
  }
}

export async function listPasskeys(
  sessionToken: string,
): Promise<
  | { success: true; passkeys: PasskeyRecord[] }
  | { success: false; errorCode: string }
> {
  try {
    const result = await requestJson<{ passkeys?: PasskeyRecord[] }>(
      "/api/auth/passkeys",
      { method: "GET" },
      sessionToken,
    );
    if (!result.response.ok || !Array.isArray(result.data.passkeys)) {
      return {
        success: false,
        errorCode: getErrorCode(result.data, "passkey_server_error"),
      };
    }
    return { success: true, passkeys: result.data.passkeys };
  } catch {
    return { success: false, errorCode: "network_error" };
  }
}

export async function removePasskey(
  sessionToken: string,
  passkeyId: string,
): Promise<{ success: true } | { success: false; errorCode: string }> {
  try {
    const result = await requestJson(
      `/api/auth/passkeys/${encodeURIComponent(passkeyId)}`,
      { method: "DELETE" },
      sessionToken,
    );
    if (!result.response.ok) {
      return {
        success: false,
        errorCode: getErrorCode(result.data, "passkey_server_error"),
      };
    }
    return { success: true };
  } catch {
    return { success: false, errorCode: "network_error" };
  }
}
