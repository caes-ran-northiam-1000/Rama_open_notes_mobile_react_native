import { useColorScheme } from "react-native";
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
  const s = useStore();
  const sys = useColorScheme();
  const pack = s.prefs.themeId.startsWith("pack:")
    ? s.prefs.customThemes.find((x) => x.id === s.prefs.themeId)
    : undefined;
  const base = pack
    ? { id: pack.id, name: pack.name, mode: pack.mode as any, colors: pack.colors as unknown as ShellTheme["colors"] } as ShellTheme
    : themeById(s.prefs.themeId);
  const dark = base.mode === "dark" || (s.prefs.themeId === "system" && sys === "dark");
  const c = base.colors;
  const tr = (s.prefs.translucency ?? 0) / 100;
  const surf = (col: string) => (tr > 0 ? hexA(col, 1 - tr * 0.65) : col);
  return {
    ...base, dark,
    bg: surf(c.window), card: surf(c.card), sidebar: surf(c.sidebar), text: c.text, sub: c.muted,
    border: c.border, accent: c.accent, danger: "#EF4444",
  };
}
