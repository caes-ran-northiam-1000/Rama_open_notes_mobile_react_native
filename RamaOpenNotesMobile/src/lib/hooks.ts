import { useColorScheme } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useStore } from "./useStore";
import { themeById, type ShellTheme } from "./shellTheme";

export interface Theme extends ShellTheme {
  dark: boolean;
  bg: string; card: string; sidebar: string; text: string; sub: string; border: string;
  accent: string; danger: string;
}

function hexA(hex: string, a: number): string {
  const h = hex.replace("#", "");
  if (h.length !== 6) return hex;
  return `#${h}${Math.round(Math.min(1, Math.max(0, a)) * 255).toString(16).padStart(2, "0")}`;
}

export function useTheme(): Theme {
  const themeId = useStore((s) => s.prefs.themeId);
  const customThemes = useStore((s) => s.prefs.customThemes);
  const translucency = useStore((s) => s.prefs.translucency);
  const highContrast = useStore((s) => s.prefs.highContrast);
  const sys = useColorScheme();
  const pack = themeId.startsWith("pack:")
    ? customThemes.find((x) => x.id === themeId)
    : undefined;
  const base = pack
    ? { id: pack.id, name: pack.name, mode: pack.mode as any, colors: pack.colors as unknown as ShellTheme["colors"] } as ShellTheme
    : themeById(themeId);
  const dark = base.mode === "dark" || (themeId === "system" && sys === "dark");
  const c = base.colors;
  const tr = (translucency ?? 0) / 100;
  const surf = (col: string) => (tr > 0 ? hexA(col, 1 - tr * 0.65) : col);
  return {
    ...base, dark,
    bg: surf(c.window), card: surf(c.card), sidebar: surf(c.sidebar),
    text: highContrast ? (dark ? "#FFFFFF" : "#000000") : c.text,
    sub: highContrast ? (dark ? "#E5E7EB" : "#374151") : c.muted,
    border: highContrast ? (dark ? "#9CA3AF" : "#4B5563") : c.border,
    accent: c.accent, danger: highContrast ? "#DC2626" : "#EF4444",
  };
}

/** Top safe-area inset + breathing room for custom screen headers. */
export function useHeaderInset(): number {
  return useSafeAreaInsets().top + 8;
}
