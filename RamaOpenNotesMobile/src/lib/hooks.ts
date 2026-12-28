import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useStore } from "./useStore";
import { themeById, type ShellTheme } from "./shellTheme";

export interface Theme extends ShellTheme {
  dark: boolean;
  bg: string; card: string; sidebar: string; text: string; sub: string; border: string;
  accent: string; accentText: string; danger: string;
}


export function useTheme(): Theme {
  const themeId = useStore((s) => s.prefs.themeId);
  const customThemes = useStore((s) => s.prefs.customThemes);
  const highContrast = useStore((s) => s.prefs.highContrast);
  const base = themeById(themeId, customThemes);
  const dark = base.mode === "dark";
  const c = base.colors;
  return {
    ...base, dark,
    bg: c.window, card: c.card, sidebar: c.sidebar,
    text: highContrast ? (dark ? "#FFFFFF" : "#000000") : c.text,
    sub: highContrast ? (dark ? "#E5E7EB" : "#374151") : c.muted,
    border: highContrast ? (dark ? "#9CA3AF" : "#4B5563") : c.border,
    accent: c.accent, accentText: dark ? "#17151F" : "#FFFFFF",
    danger: highContrast ? "#DC2626" : (dark ? "#FF7582" : "#EF4444"),
  };
}

/** Top safe-area inset + breathing room for custom screen headers. */
export function useHeaderInset(): number {
  const top = useSafeAreaInsets().top;
  return Math.round(top * 0.8) + 4;
}
