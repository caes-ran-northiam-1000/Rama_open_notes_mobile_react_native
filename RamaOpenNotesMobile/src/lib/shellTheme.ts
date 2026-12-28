// App-selected theme palettes; selection is independent of the device appearance.
export interface ShellColors {
  window: string; sidebar: string; card: string; border: string;
  text: string; muted: string; accent: string;
}
export interface ShellTheme { id: string; name: string; mode: "light" | "dark"; colors: ShellColors }

export const DEFAULT_THEME_ID = "plain-white";

export const SHELL_THEMES: ShellTheme[] = [
  {
    id: "plain-white",
    name: "Plain White",
    mode: "light",
    colors: {
      window: "#FFFFFF", sidebar: "#F3F4F6", card: "#FFFFFF", border: "#D1D5DB",
      text: "#111827", muted: "#6B7280", accent: "#2563EB",
    },
  },
  {
    id: "plain-dark",
    name: "Plain Dark",
    mode: "dark",
    colors: {
      window: "#211F29", sidebar: "#292733", card: "#34313D", border: "#4A4654",
      text: "#F4F1F7", muted: "#B5AFBD", accent: "#A9C4F5",
    },
  },
  {
    id: "purple-light",
    name: "Purple Light",
    mode: "light",
    colors: {
      window: "#F6F2FB", sidebar: "#EBE5F5", card: "#FFFCFF", border: "#D8CCE8",
      text: "#2C2238", muted: "#746880", accent: "#7952A8",
    },
  },
  {
    id: "purple-dark",
    name: "Purple Dark",
    mode: "dark",
    colors: {
      window: "#211B2B", sidebar: "#2A2236", card: "#342A40", border: "#4A3B5A",
      text: "#F4EDF9", muted: "#B7A9C4", accent: "#C7A5F4",
    },
  },
];

export const LIGHT_MODE_THEME = SHELL_THEMES[0];
export const GRAPHITE_MODE_THEME = SHELL_THEMES[1];

export function themeById(id: string, customThemes: readonly ShellTheme[] = []): ShellTheme {
  return SHELL_THEMES.find((theme) => theme.id === id)
    ?? customThemes.find((theme) => theme.id === id)
    ?? SHELL_THEMES[0];
}

export function normalizeThemeId(
  id: unknown,
  customThemes: readonly ShellTheme[] = [],
  fallbackId = DEFAULT_THEME_ID,
): string {
  const themes = [...SHELL_THEMES, ...customThemes];
  if (typeof id === "string" && themes.some((theme) => theme.id === id)) return id;
  return themes.some((theme) => theme.id === fallbackId) ? fallbackId : DEFAULT_THEME_ID;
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
