/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import {
  formatCop,
  formatDate,
  formatFxRate,
  formatMoney,
  formatPct,
  formatShortAxisCop,
  formatUsd,
  type DateFormatPreference,
  type NumberFormatPreference,
} from "./money";
import type { Currency } from "./types";

export type ThemePreference = "dark" | "light" | "system";
export type LanguagePreference = "en" | "es";

const KEYS = {
  theme: "ft:theme",
  language: "ft:language",
  discreet: "ft:discreet",
  numberFormat: "ft:number_format",
  dateFormat: "ft:date_format",
  sidebarCollapsed: "ft:sidebar_collapsed",
} as const;

function readStorage(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

function getInitialTheme(): ThemePreference {
  const raw = readStorage(KEYS.theme);
  if (raw === "dark" || raw === "light" || raw === "system") return raw;
  return "dark";
}

function getInitialLanguage(): LanguagePreference {
  const raw = readStorage(KEYS.language);
  if (raw === "en" || raw === "es") return raw;
  return "en";
}

function getInitialDiscreet(): boolean {
  return readStorage(KEYS.discreet) === "true";
}

function getInitialNumberFormat(): NumberFormatPreference {
  const raw = readStorage(KEYS.numberFormat);
  if (raw === "comma" || raw === "dot") return raw;
  return "comma";
}

function getInitialDateFormat(): DateFormatPreference {
  const raw = readStorage(KEYS.dateFormat);
  if (raw === "YYYY-MM-DD" || raw === "DD/MM/YYYY") return raw;
  return "YYYY-MM-DD";
}

function getInitialSidebarCollapsed(): boolean {
  return readStorage(KEYS.sidebarCollapsed) === "true";
}

function resolveDark(theme: ThemePreference): boolean {
  if (theme === "dark") return true;
  if (theme === "light") return false;
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  }
  return true;
}

interface AppSettingsContextValue {
  theme: ThemePreference;
  resolvedTheme: "dark" | "light";
  setTheme: (theme: ThemePreference) => void;
  language: LanguagePreference;
  setLanguage: (language: LanguagePreference) => void;
  discreetMode: boolean;
  setDiscreetMode: (enabled: boolean) => void;
  toggleDiscreetMode: () => void;
  numberFormat: NumberFormatPreference;
  setNumberFormat: (fmt: NumberFormatPreference) => void;
  dateFormat: DateFormatPreference;
  setDateFormat: (fmt: DateFormatPreference) => void;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebarCollapsed: () => void;
}

const DEFAULT_CONTEXT: AppSettingsContextValue = {
  theme: "dark",
  resolvedTheme: "dark",
  setTheme: () => {},
  language: "en",
  setLanguage: () => {},
  discreetMode: false,
  setDiscreetMode: () => {},
  toggleDiscreetMode: () => {},
  numberFormat: "comma",
  setNumberFormat: () => {},
  dateFormat: "YYYY-MM-DD",
  setDateFormat: () => {},
  sidebarCollapsed: false,
  setSidebarCollapsed: () => {},
  toggleSidebarCollapsed: () => {},
};

const AppSettingsContext = createContext<AppSettingsContextValue>(DEFAULT_CONTEXT);

export function AppSettingsProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemePreference>(getInitialTheme);
  const [isDark, setIsDark] = useState<boolean>(() => resolveDark(getInitialTheme()));
  const [language, setLanguageState] = useState<LanguagePreference>(getInitialLanguage);
  const [discreetMode, setDiscreetState] = useState<boolean>(getInitialDiscreet);
  const [numberFormat, setNumberFormatState] =
    useState<NumberFormatPreference>(getInitialNumberFormat);
  const [dateFormat, setDateFormatState] = useState<DateFormatPreference>(getInitialDateFormat);
  const [sidebarCollapsed, setSidebarCollapsedState] = useState<boolean>(
    getInitialSidebarCollapsed,
  );

  useEffect(() => {
    const apply = (dark: boolean) => {
      setIsDark(dark);
      document.documentElement.classList.toggle("dark", dark);
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) {
        meta.setAttribute("content", dark ? "#0A0C0D" : "#F7F7F5");
      }
    };

    apply(resolveDark(theme));

    if (theme !== "system" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (e: MediaQueryListEvent) => apply(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const setTheme = useCallback((next: ThemePreference) => {
    setThemeState(next);
    writeStorage(KEYS.theme, next);
  }, []);

  const setLanguage = useCallback((next: LanguagePreference) => {
    setLanguageState(next);
    writeStorage(KEYS.language, next);
  }, []);

  const setDiscreetMode = useCallback((enabled: boolean) => {
    setDiscreetState(enabled);
    writeStorage(KEYS.discreet, String(enabled));
  }, []);

  const toggleDiscreetMode = useCallback(() => {
    setDiscreetState((prev) => {
      const next = !prev;
      writeStorage(KEYS.discreet, String(next));
      return next;
    });
  }, []);

  const setNumberFormat = useCallback((next: NumberFormatPreference) => {
    setNumberFormatState(next);
    writeStorage(KEYS.numberFormat, next);
  }, []);

  const setDateFormat = useCallback((next: DateFormatPreference) => {
    setDateFormatState(next);
    writeStorage(KEYS.dateFormat, next);
  }, []);

  const setSidebarCollapsed = useCallback((collapsed: boolean) => {
    setSidebarCollapsedState(collapsed);
    writeStorage(KEYS.sidebarCollapsed, String(collapsed));
  }, []);

  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsedState((prev) => {
      const next = !prev;
      writeStorage(KEYS.sidebarCollapsed, String(next));
      return next;
    });
  }, []);

  const value = useMemo<AppSettingsContextValue>(
    () => ({
      theme,
      resolvedTheme: isDark ? "dark" : "light",
      setTheme,
      language,
      setLanguage,
      discreetMode,
      setDiscreetMode,
      toggleDiscreetMode,
      numberFormat,
      setNumberFormat,
      dateFormat,
      setDateFormat,
      sidebarCollapsed,
      setSidebarCollapsed,
      toggleSidebarCollapsed,
    }),
    [
      theme,
      isDark,
      setTheme,
      language,
      setLanguage,
      discreetMode,
      setDiscreetMode,
      toggleDiscreetMode,
      numberFormat,
      setNumberFormat,
      dateFormat,
      setDateFormat,
      sidebarCollapsed,
      setSidebarCollapsed,
      toggleSidebarCollapsed,
    ],
  );

  return <AppSettingsContext.Provider value={value}>{children}</AppSettingsContext.Provider>;
}

export function useAppSettings(): AppSettingsContextValue {
  return useContext(AppSettingsContext);
}

export function useFormatters() {
  const { discreetMode, numberFormat, dateFormat } = useAppSettings();

  return useMemo(
    () => ({
      discreetMode,
      numberFormat,
      dateFormat,
      cop: (raw: string | null | undefined, options?: { decimals?: number }) =>
        formatCop(raw, { decimals: options?.decimals, numberFormat, masked: discreetMode }),
      usd: (raw: string | null | undefined, options?: { decimals?: number; prefix?: string }) =>
        formatUsd(raw, {
          decimals: options?.decimals,
          prefix: options?.prefix,
          numberFormat,
          masked: discreetMode,
        }),
      money: (
        raw: string | null | undefined,
        currency: Currency,
        options?: { compactCop?: boolean; usdPrefix?: string },
      ) =>
        formatMoney(raw, currency, {
          ...options,
          numberFormat,
          masked: discreetMode,
        }),
      pct: (raw: string | null | undefined, decimals = 2) =>
        formatPct(raw, decimals, { numberFormat }),
      fxRate: (raw: string | null | undefined) => formatFxRate(raw, { numberFormat }),
      date: (isoDate: string | null | undefined) => formatDate(isoDate, dateFormat),
      shortAxisCop: (value: number) => formatShortAxisCop(value, discreetMode),
    }),
    [discreetMode, numberFormat, dateFormat],
  );
}
