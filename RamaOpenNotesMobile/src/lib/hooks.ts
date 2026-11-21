import { useColorScheme } from "react-native";
import { useStore } from "./useStore";
import { themeById, type ShellTheme } from "./shellTheme";

export interface Theme extends ShellTheme {
  dark: boolean;
  bg: string; card: string; sidebar: string; text: string; sub: string; border: string;
  accent: string; danger: string;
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
  return {
    ...base, dark,
    bg: c.window, card: c.card, sidebar: c.sidebar, text: c.text, sub: c.muted,
    border: c.border, accent: c.accent, danger: "#EF4444",
  };
}
