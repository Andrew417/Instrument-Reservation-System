import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useAuth } from "./AuthContext";

export type AppTheme = "light" | "dark";

const THEME_STORAGE_KEY = "stmark_theme_v1";
const USER_THEME_PREFIX = "stmark_theme_user_";

interface ThemeContextValue {
  theme: AppTheme;
  isDark: boolean;
  setTheme: (next: AppTheme) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

function isValidTheme(value: string | null): value is AppTheme {
  return value === "light" || value === "dark";
}

function readStoredTheme(userKey?: string | null): AppTheme {
  if (typeof window === "undefined") return "dark";
  try {
    if (userKey) {
      const userTheme = window.localStorage.getItem(
        `${USER_THEME_PREFIX}${userKey}`,
      );
      if (isValidTheme(userTheme)) {
        return userTheme;
      }
    }
    const fallbackTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (isValidTheme(fallbackTheme)) {
      return fallbackTheme;
    }
  } catch {
    // Ignore storage access errors in restricted webviews
  }
  return "dark";
}

function readUserOnlyTheme(userKey: string): AppTheme | null {
  if (typeof window === "undefined") return null;
  try {
    const userTheme = window.localStorage.getItem(
      `${USER_THEME_PREFIX}${userKey}`,
    );
    return isValidTheme(userTheme) ? userTheme : null;
  } catch {
    return null;
  }
}

function persistTheme(theme: AppTheme, userKey?: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (userKey) {
      window.localStorage.setItem(`${USER_THEME_PREFIX}${userKey}`, theme);
    }
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage write errors
  }
}

function applyThemeToDocument(theme: AppTheme): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const isDark = theme === "dark";
  root.classList.toggle("dark", isDark);
  root.dataset.theme = theme;
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute("content", isDark ? "#112238" : "#78350f");
  }
}

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { profile, firebaseUser } = useAuth();
  const userKey = profile?.id || firebaseUser?.uid || null;
  const lastUserKeyRef = useRef<string | null>(null);

  const [theme, setThemeState] = useState<AppTheme>(() => {
    const initial = readStoredTheme(userKey);
    applyThemeToDocument(initial);
    return initial;
  });

  // When a user logs in or switches accounts, restore their personal saved theme
  useEffect(() => {
    if (userKey === lastUserKeyRef.current) return;
    lastUserKeyRef.current = userKey;

    if (userKey) {
      const savedForUser = readUserOnlyTheme(userKey);
      if (savedForUser) {
        setThemeState(savedForUser);
        applyThemeToDocument(savedForUser);
      }
      return;
    }

    // Signed out: restore the last selected theme on this device
    const fallback = readStoredTheme(null);
    setThemeState(fallback);
    applyThemeToDocument(fallback);
  }, [userKey]);

  useLayoutEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  const setTheme = useCallback(
    (next: AppTheme) => {
      setThemeState(next);
      persistTheme(next, userKey);
    },
    [userKey],
  );

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next: AppTheme = prev === "dark" ? "light" : "dark";
      persistTheme(next, userKey);
      return next;
    });
  }, [userKey]);

  return (
    <ThemeContext.Provider
      value={{ theme, isDark: theme === "dark", setTheme, toggleTheme }}
    >
      {children}
    </ThemeContext.Provider>
  );
};

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useTheme must be used within a ThemeProvider");
  }
  return ctx;
}
