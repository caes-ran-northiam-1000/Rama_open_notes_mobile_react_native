// Fixed palettes selected from the device's light/dark appearance.
export interface ShellColors {
  window: string; sidebar: string; card: string; border: string;
  text: string; muted: string; accent: string;
}
export interface ShellTheme { id: string; name: string; mode: "light" | "dark"; colors: ShellColors }

export const DEFAULT_THEME_ID = "system";

export const LIGHT_MODE_THEME: ShellTheme = {
  id: "system-light",
  name: "Light",
  mode: "light",
  colors: {
    window: "#FFFFFF", sidebar: "#F3F4F6", card: "#FFFFFF", border: "#D1D5DB",
    text: "#111827", muted: "#6B7280", accent: "#2563EB",
  },
};

export const GRAPHITE_MODE_THEME: ShellTheme = {
  id: "system-graphite",
  name: "Graphite",
  mode: "dark",
  colors: {
    window: "#1E1E2E", sidebar: "#252535", card: "#2A2A3A", border: "#3A3A4A",
    text: "#FFFFFF", muted: "#9CA3AF", accent: "#3B82F6",
  },
};

export function themeForColorScheme(scheme: "light" | "dark" | null): ShellTheme {
  return scheme === "dark" ? GRAPHITE_MODE_THEME : LIGHT_MODE_THEME;
}

/** Legacy persisted theme IDs are ignored; appearance is controlled by the device. */
export function normalizeThemeId(_id: string): string {
  return DEFAULT_THEME_ID;
}


export type CustomShellTheme = ShellTheme;

export const MAX_CUSTOM_THEMES = 24;
const THEME_COLOR_KEYS: readonly (keyof ShellColors)[] = [
  "window", "sidebar", "card", "border", "text", "muted", "accent",
];
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Reject malformed or unsafe imported theme packs before they reach rendering. */
export function normalizeCustomTheme(value: unknown): CustomShellTheme | null {
  if (!isRecord(value) ||
      typeof value.id !== "string" || !/^pack:[a-z0-9_-]{1,120}$/i.test(value.id) ||
      typeof value.name !== "string" || !value.name.trim() || value.name.trim().length > 48 ||
      (value.mode !== "light" && value.mode !== "dark") ||
      !isRecord(value.colors)) return null;

  const colors = {} as ShellColors;
  for (const key of THEME_COLOR_KEYS) {
    const color = value.colors[key];
    if (typeof color !== "string" || !HEX_COLOR.test(color)) return null;
    colors[key] = color.toLowerCase();
  }
  return { id: value.id, name: value.name.trim(), mode: value.mode, colors };
}

/** Bound collection size and remove malformed or duplicate imported packs. */
export function normalizeCustomThemes(value: unknown): CustomShellTheme[] {
  if (!Array.isArray(value)) return [];
  const output: CustomShellTheme[] = [];
  const ids = new Set<string>();
  for (const raw of value.slice(0, MAX_CUSTOM_THEMES * 2)) {
    const theme = normalizeCustomTheme(raw);
    if (!theme || ids.has(theme.id)) continue;
    ids.add(theme.id);
    output.push(theme);
    if (output.length >= MAX_CUSTOM_THEMES) break;
  }
  return output;
}
