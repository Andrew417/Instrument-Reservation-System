// Client-side Web Push subscription and detection helpers

export interface PushSubscriptionPayload {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}

export type PushSubscriptionErrorCode =
  | "subscription_owned"
  | "pending_link_expired"
  | "invalid_subscription"
  | "server_error";

export interface PushSaveResult {
  success: boolean;
  error?: string;
  errorCode?: PushSubscriptionErrorCode;
}

export const PUSH_PROMPT_STATUS_KEY = "push_prompt_status_v1";

export function getPushPromptStatus(): "enabled" | "dismissed" | null {
  try {
    const status = localStorage.getItem(PUSH_PROMPT_STATUS_KEY);
    return status === "enabled" || status === "dismissed" ? status : null;
  } catch {
    return null;
  }
}

export function markPushPromptHandled(
  status: "enabled" | "dismissed",
): void {
  try {
    localStorage.setItem(PUSH_PROMPT_STATUS_KEY, status);
  } catch {
    // Prompt persistence is best-effort when browser storage is unavailable.
  }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding)
    .replace(/\-/g, "+")
    .replace(/_/g, "/");

  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);

  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function isPushSupported(): boolean {
  if (typeof window === "undefined") return false;
  return (
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

/**
 * Detects if the site was opened inside an in-app browser (e.g. WhatsApp, Facebook)
 * where Web Push cannot function properly.
 */
export function isInAppBrowser(): boolean {
  if (typeof window === "undefined") return false;
  const ua = navigator.userAgent || navigator.vendor || "";
  return /WhatsApp|FBAN|FBAV|Instagram|Line|Messenger/i.test(ua);
}

/**
 * Detects iOS device (iPhone, iPad, iPod)
 */
export function isIOS(): boolean {
  if (typeof window === "undefined") return false;
  const ua = navigator.userAgent || "";
  return (
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

/**
 * Detects if the web app is running in Standalone (Home Screen / PWA) mode on iOS.
 * On iOS, Web Push is only enabled once the user adds the site to Home Screen.
 */
export function isIOSStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const isStandaloneNavigator =
    "standalone" in window.navigator &&
    Boolean((window.navigator as any).standalone);
  const isStandaloneDisplay = window.matchMedia(
    "(display-mode: standalone)",
  ).matches;
  return isStandaloneNavigator || isStandaloneDisplay;
}

/**
 * Returns current permission state
 */
export function getNotificationPermission(): NotificationPermission | "unsupported" {
  if (!isPushSupported()) return "unsupported";
  return Notification.permission;
}

/**
 * Registers the Service Worker at /sw.js
 */
export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!isPushSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.register("/sw.js", {
      scope: "/",
    });
    return reg;
  } catch (err) {
    console.warn("[SW Registration Error]:", err);
    return null;
  }
}

/**
 * Checks if the current browser device already has an active push subscription
 */
export async function getCurrentSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.ready;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function requestPushSubscription(): Promise<{
  success: boolean;
  subscription?: PushSubscription;
  error?: string;
  permission?: NotificationPermission;
}> {
  if (!isPushSupported()) {
    return {
      success: false,
      error: "Push notifications are not supported in this browser.",
    };
  }

  try {
    const permission =
      Notification.permission === "default"
        ? await Notification.requestPermission()
        : Notification.permission;
    if (permission !== "granted") {
      return { success: false, permission, error: "Permission not granted" };
    }

    const keyRes = await fetch("/api/push/public-key");
    const keyData = await keyRes.json();
    if (!keyData.success || !keyData.publicKey) {
      return { success: false, error: "Failed to retrieve VAPID public key" };
    }

    const registration = await registerServiceWorker();
    if (!registration) {
      return { success: false, error: "Failed to register the service worker" };
    }
    const reg = await navigator.serviceWorker.ready;
    const applicationServerKey = urlBase64ToUint8Array(keyData.publicKey);
    let subscription = await reg.pushManager.getSubscription();
    if (!subscription) {
      subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      });
    }

    return { success: true, subscription, permission: "granted" };
  } catch (err) {
    console.error("[Subscribe Error]:", err);
    const error = err instanceof Error ? err.message : "Failed to subscribe";
    return { success: false, error };
  }
}

function isPushSubscriptionPayload(
  value: PushSubscriptionJSON,
): value is PushSubscriptionJSON & PushSubscriptionPayload {
  return Boolean(
    value.endpoint &&
      value.keys?.p256dh &&
      value.keys?.auth,
  );
}

async function saveSubscription(
  url: string,
  authorization: string,
  subscription: PushSubscription,
  language: string,
): Promise<PushSaveResult> {
  const payload = subscription.toJSON();
  if (!isPushSubscriptionPayload(payload)) {
    return { success: false, error: "The browser returned an invalid subscription." };
  }

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: authorization,
    },
    body: JSON.stringify({ subscription: payload, language }),
  });
  const data = await response.json();
  if (!response.ok || !data.success) {
    return {
      success: false,
      error: data.error || "Failed to save subscription on server",
      errorCode:
        data.code === "subscription_owned" ||
        data.code === "pending_link_expired" ||
        data.code === "invalid_subscription"
          ? data.code
          : "server_error",
    };
  }

  return { success: true };
}

export async function saveAuthenticatedPushSubscription(
  sessionToken: string,
  subscription: PushSubscription,
  language: string = "ar",
): Promise<PushSaveResult> {
  try {
    return await saveSubscription(
      "/api/push/subscribe",
      `Bearer ${sessionToken}`,
      subscription,
      language,
    );
  } catch (err) {
    const error = err instanceof Error ? err.message : "Failed to save subscription";
    return { success: false, error, errorCode: "server_error" };
  }
}

export async function savePendingAccountPushSubscription(
  pendingToken: string,
  subscription: PushSubscription,
  language: string = "ar",
): Promise<PushSaveResult> {
  try {
    return await saveSubscription(
      "/api/push/subscribe-pending",
      `Bearer ${pendingToken}`,
      subscription,
      language,
    );
  } catch (err) {
    const error = err instanceof Error ? err.message : "Failed to save subscription";
    return { success: false, error, errorCode: "server_error" };
  }
}

/**
 * Subscribes the current device to Web Push and associates it with the session.
 */
export async function subscribeToPush(
  sessionToken: string,
  language: string = "ar",
): Promise<{
  success: boolean;
  error?: string;
  errorCode?: PushSubscriptionErrorCode;
  permission?: NotificationPermission;
}> {
  const result = await requestPushSubscription();
  if (!result.success || !result.subscription) {
    return {
      success: false,
      error: result.error,
      permission: result.permission,
    };
  }

  const saved = await saveAuthenticatedPushSubscription(
    sessionToken,
    result.subscription,
    language,
  );
  if (!saved.success) {
    return {
      success: false,
      error: saved.error,
      errorCode: saved.errorCode,
      permission: result.permission,
    };
  }

  return { success: true, permission: result.permission };
}

/**
 * Unsubscribes current device from Web Push
 */
export async function unsubscribeFromPush(sessionToken?: string | null): Promise<boolean> {
  if (!isPushSupported()) return true;
  try {
    const reg = await navigator.serviceWorker.ready;
    const subscription = await reg.pushManager.getSubscription();
    if (subscription) {
      const endpoint = subscription.endpoint;
      await subscription.unsubscribe();

      if (sessionToken) {
        await fetch("/api/push/unsubscribe", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${sessionToken}`,
          },
          body: JSON.stringify({ endpoint }),
        }).catch(() => {});
      }
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Sends a test push notification to this device
 */
export async function sendTestNotification(
  sessionToken: string,
  language: string = "ar",
): Promise<{ success: boolean; message?: string; error?: string }> {
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    const endpoint = sub?.endpoint;

    const res = await fetch("/api/push/test", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify({ endpoint, language }),
    });

    const data = await res.json();
    if (res.ok && data.success) {
      return { success: true, message: data.message };
    }
    return { success: false, error: data.error || "Failed to send test push" };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Network error",
    };
  }
}

/**
 * Re-sync on login:
 * Associate an existing browser subscription with the logged-in account.
 * The server rejects subscriptions owned by a different account.
 */
export async function resyncPushSubscriptionOnLogin(
  sessionToken: string,
  language: string = "ar",
): Promise<boolean> {
  if (!isPushSupported() || getNotificationPermission() !== "granted") {
    return false;
  }
  try {
    const sub = await getCurrentSubscription();
    if (!sub) return false;
    const res = await saveAuthenticatedPushSubscription(
      sessionToken,
      sub,
      language,
    );
    return res.success;
  } catch (err) {
    console.warn("[Push resync on login error]:", err);
    return false;
  }
}
