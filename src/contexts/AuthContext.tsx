import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  ReactNode,
  useCallback,
} from "react";
import {
  normalizeEmail,
  normalizePhoneNumber,
  isValidEmail,
} from "../lib/auth-helpers";
import {
  unsubscribeFromPush,
  resyncPushSubscriptionOnLogin,
} from "../lib/push-client";
import { authenticateWithPasskey } from "../lib/passkey-client";

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  phoneNumber: string;
  role: "user" | "musician" | "room_servant" | "admin" | "super_admin";
  isTrusted?: boolean;
  isMusician?: boolean;
  isActive?: boolean;
  approvalStatus?: "pending" | "approved" | "rejected";
  isSuperAdmin?: boolean;
  createdAt: string;
}

interface AuthContextType {
  user: UserProfile | null;
  profile: UserProfile | null;
  sessionToken: string | null;
  isAuthenticated: boolean;
  firebaseUser: any | null; // Alias for backward compatibility
  loading: boolean;
  error: string | null;
  isLocked: boolean;
  lockRemainingSeconds: number;
  login: (email: string, password: string) => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  loginWithPasskey: (
    useBrowserAutofill?: boolean,
    signal?: AbortSignal,
  ) => Promise<{ success: true } | { success: false; errorCode: string }>;
  loginWithGoogle: (
    idToken: string,
    name?: string,
    phoneNumber?: string,
    pushSubscription?: PushSubscriptionJSON,
    language?: string,
  ) => Promise<
    | {
        profileRequired?: boolean;
        errorCode?: string;
        email?: string;
        suggestedName?: string;
        pendingApproval?: boolean;
        message?: string;
        pushSubscriptionSaved?: boolean;
        pendingPushToken?: string | null;
        pendingPushTokenExpiresAt?: string | null;
      }
    | void
  >;
  loginWithPhone: (phoneOrEmail: string, password: string) => Promise<void>;
  register: (
    name: string,
    email: string,
    phone: string,
    password: string,
    pushSubscription?: PushSubscriptionJSON,
    language?: string,
  ) => Promise<PendingRegistrationResult | void>;
  registerWithEmail: (
    name: string,
    email: string,
    phone: string,
    password: string,
    pushSubscription?: PushSubscriptionJSON,
    language?: string,
  ) => Promise<PendingRegistrationResult | void>;
  registerWithPhone: (
    name: string,
    phone: string,
    password: string,
  ) => Promise<{ pendingApproval?: boolean; message?: string } | void>;
  logout: () => Promise<void>;
  clearError: () => void;
  refreshProfile: () => Promise<void>;
}

interface PendingRegistrationResult {
  pendingApproval?: boolean;
  message?: string;
  pushSubscriptionSaved?: boolean;
  pendingPushToken?: string | null;
  pendingPushTokenExpiresAt?: string | null;
}

interface GoogleAuthResponse {
  success?: boolean;
  profileRequired?: boolean;
  email?: string;
  suggestedName?: string;
  pendingApproval?: boolean;
  message?: string;
  pushSubscriptionSaved?: boolean;
  pendingPushToken?: string | null;
  pendingPushTokenExpiresAt?: string | null;
  error?: string;
  token?: string;
  profile?: UserProfile;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);
const SESSION_TOKEN_KEY = "church_session_token_v1";
const USER_PROFILE_KEY = "church_user_profile_v1";

export const AuthProvider: React.FC<{ children: ReactNode }> = ({
  children,
}) => {
  const [sessionToken, setSessionToken] = useState<string | null>(() =>
    sessionStorage.getItem(SESSION_TOKEN_KEY),
  );
  const [profile, setProfile] = useState<UserProfile | null>(() => {
    try {
      const stored = sessionStorage.getItem(USER_PROFILE_KEY);
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [isLocked, setIsLocked] = useState<boolean>(false);
  const [lockRemainingSeconds, setLockRemainingSeconds] = useState<number>(0);

  // Lock countdown timer
  useEffect(() => {
    if (lockRemainingSeconds <= 0) {
      if (isLocked) setIsLocked(false);
      return;
    }
    const timer = setInterval(() => {
      setLockRemainingSeconds((prev) => {
        if (prev <= 1) {
          setIsLocked(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [lockRemainingSeconds, isLocked]);

  // Load and validate session on startup
  useEffect(() => {
    const initializeAuth = async () => {
      const token = sessionStorage.getItem(SESSION_TOKEN_KEY);
      if (!token) {
        setProfile(null);
        setLoading(false);
        return;
      }

      try {
        const res = await fetch("/api/auth/me", {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });

        if (res.ok) {
          const data = await res.json();
          if (data.profile) {
            setProfile(data.profile);
            setSessionToken(token);
            sessionStorage.setItem(
              USER_PROFILE_KEY,
              JSON.stringify(data.profile),
            );
            resyncPushSubscriptionOnLogin(token).catch(() => {});
          } else {
            handleLogoutLocally();
          }
        } else {
          // Token expired or invalid
          const data = await res.json().catch(() => ({}));
          if (data.isExpired) {
            setError(
              "Your previous session expired due to inactivity. Please sign in again.",
            );
          }
          handleLogoutLocally();
        }
      } catch (err) {
        console.error("Error verifying auth session:", err);
      } finally {
        setLoading(false);
      }
    };

    initializeAuth();
  }, []);

  const handleLogoutLocally = () => {
    sessionStorage.removeItem(SESSION_TOKEN_KEY);
    sessionStorage.removeItem(USER_PROFILE_KEY);
    setSessionToken(null);
    setProfile(null);
  };

  const loginWithEmail = async (rawEmail: string, password: string) => {
    setError(null);
    const normalizedEmail = normalizeEmail(rawEmail);

    if (!normalizedEmail || !isValidEmail(normalizedEmail)) {
      setError("Please enter a valid email address");
      return;
    }

    if (!password) {
      setError("Please enter your password");
      return;
    }

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: normalizedEmail,
          password,
        }),
      });

      const data = await res.json();

      if (res.status === 423 || data.isLocked) {
        setIsLocked(true);
        setLockRemainingSeconds(data.remainingSeconds || 900);
        setError(
          data.message ||
            "Account locked for 15 minutes due to 5 consecutive failed login attempts.",
        );
        return;
      }

      if (!res.ok || !data.success) {
        if (data.attemptsRemaining !== undefined) {
          setError(
            data.error ||
              `Invalid email or password. ${data.attemptsRemaining} attempt(s) remaining before lock.`,
          );
        } else {
          setError(data.error || "Invalid email or password.");
        }
        return;
      }

      if (data.token && data.profile) {
        setSessionToken(data.token);
        setProfile(data.profile);
        sessionStorage.setItem(SESSION_TOKEN_KEY, data.token);
        sessionStorage.setItem(USER_PROFILE_KEY, JSON.stringify(data.profile));
        setError(null);
        resyncPushSubscriptionOnLogin(data.token).catch(() => {});
      }
    } catch (err: any) {
      console.error("Login error:", err);
      setError(err.message || "An unexpected error occurred during login");
    }
  };

  const loginWithPhone = async (phoneOrEmail: string, password: string) => {
    return loginWithEmail(phoneOrEmail, password);
  };

  const loginWithPasskey = useCallback(
    async (
      useBrowserAutofill = false,
      signal?: AbortSignal,
    ): Promise<
      { success: true } | { success: false; errorCode: string }
    > => {
      setError(null);
      const result = await authenticateWithPasskey(useBrowserAutofill, signal);
      if (result.success === false) return result;

      setSessionToken(result.token);
      setProfile(result.profile);
      sessionStorage.setItem(SESSION_TOKEN_KEY, result.token);
      sessionStorage.setItem(USER_PROFILE_KEY, JSON.stringify(result.profile));
      resyncPushSubscriptionOnLogin(result.token).catch(() => {});
      return { success: true };
    },
    [],
  );

  const loginWithGoogle = async (
    idToken: string,
    name?: string,
    phoneNumber?: string,
    pushSubscription?: PushSubscriptionJSON,
    language?: string,
  ) => {
    setError(null);
    try {
      const res = await fetch("/api/auth/google", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idToken,
          name,
          phoneNumber,
          pushSubscription,
          language,
        }),
      });
      const data: GoogleAuthResponse | null = await res
        .json()
        .catch(() => null);
      if (!data || typeof data !== "object" || Array.isArray(data)) {
        console.error("[Auth] Google auth API returned a non-JSON response.", {
          status: res.status,
          contentType: res.headers.get("content-type"),
        });
        return { errorCode: "unexpected_response" };
      }

      if (data.profileRequired) {
        return {
          profileRequired: true,
          email: data.email,
          suggestedName: data.suggestedName,
        };
      }

      if (!res.ok || !data.success) {
        setError(data.error || "Unable to sign in with Google.");
        return;
      }

      if (data.pendingApproval) {
        return {
          pendingApproval: true,
          message: data.message,
          pushSubscriptionSaved: data.pushSubscriptionSaved === true,
          pendingPushToken: data.pendingPushToken || null,
          pendingPushTokenExpiresAt: data.pendingPushTokenExpiresAt || null,
        };
      }

      if (data.token && data.profile) {
        setSessionToken(data.token);
        setProfile(data.profile);
        sessionStorage.setItem(SESSION_TOKEN_KEY, data.token);
        sessionStorage.setItem(USER_PROFILE_KEY, JSON.stringify(data.profile));
        resyncPushSubscriptionOnLogin(data.token).catch(() => {});
      }
    } catch (err: any) {
      console.error("Google sign-in error:", err);
      setError(err?.message || "Unable to sign in with Google.");
    }
  };

  const registerWithEmail = async (
    name: string,
    rawEmail: string,
    phone: string,
    password: string,
    pushSubscription?: PushSubscriptionJSON,
    language?: string,
  ) => {
    setError(null);
    const normalizedEmail = normalizeEmail(rawEmail);
    const normalizedPhone = normalizePhoneNumber(phone);

    if (!name.trim()) {
      setError("Please enter your full name");
      return;
    }

    if (!normalizedEmail || !isValidEmail(normalizedEmail)) {
      setError("Please enter a valid email address");
      return;
    }

    if (!normalizedPhone || normalizedPhone.length < 8) {
      setError("Please enter a valid phone number");
      return;
    }

    if (password.length < 6) {
      setError("Password must be at least 6 characters");
      return;
    }

    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          email: normalizedEmail,
          phoneNumber: normalizedPhone,
          password,
          pushSubscription,
          language,
        }),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        setError(data.error || "Failed to register account.");
        return;
      }

      if (data.pendingApproval) {
        setError(null);
        return {
          pendingApproval: true,
          pushSubscriptionSaved: data.pushSubscriptionSaved === true,
          pendingPushToken: data.pendingPushToken || null,
          pendingPushTokenExpiresAt: data.pendingPushTokenExpiresAt || null,
          message:
            data.message ||
            "Your account is awaiting admin approval before you can log in.",
        };
      }

      if (data.token && data.profile) {
        setSessionToken(data.token);
        setProfile(data.profile);
        sessionStorage.setItem(SESSION_TOKEN_KEY, data.token);
        sessionStorage.setItem(USER_PROFILE_KEY, JSON.stringify(data.profile));
        setError(null);
        resyncPushSubscriptionOnLogin(data.token).catch(() => {});
        return {
          pendingApproval: false,
          message: "Registration successful",
        };
      }
    } catch (err: any) {
      console.error("Registration error:", err);
      setError(err?.message || "Failed to register account.");
    }
  };

  const registerWithPhone = async (
    name: string,
    phone: string,
    password: string,
  ) => {
    return registerWithEmail(name, "", phone, password);
  };

  const logout = async () => {
    try {
      const token = sessionToken || sessionStorage.getItem(SESSION_TOKEN_KEY);
      // Unsubscribe device from push notifications on logout
      await unsubscribeFromPush(token).catch(() => {});
      if (token) {
        await fetch("/api/auth/logout", {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        }).catch(() => {});
      }
      handleLogoutLocally();
    } catch (err: any) {
      console.error("Logout error:", err);
      handleLogoutLocally();
    }
  };

  const clearError = () => setError(null);

  const refreshProfile = async () => {
    const token = sessionToken || sessionStorage.getItem(SESSION_TOKEN_KEY);
    if (!token) return;

    try {
      const res = await fetch("/api/auth/me", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        if (data.profile) {
          setProfile(data.profile);
          sessionStorage.setItem(
            USER_PROFILE_KEY,
            JSON.stringify(data.profile),
          );
        }
      }
    } catch (err) {
      console.error("Failed to refresh profile:", err);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user: profile,
        profile,
        sessionToken,
        isAuthenticated: Boolean(profile && sessionToken),
        firebaseUser: profile
          ? {
              uid: profile.id,
              email: profile.email || profile.phoneNumber,
              displayName: profile.name,
            }
          : null,
        loading,
        error,
        isLocked,
        lockRemainingSeconds,
        login: loginWithEmail,
        loginWithEmail,
        loginWithPasskey,
        loginWithGoogle,
        loginWithPhone,
        register: registerWithEmail,
        registerWithEmail,
        registerWithPhone,
        logout,
        clearError,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};
