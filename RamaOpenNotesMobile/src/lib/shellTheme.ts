// React Native port of rama-shell core themes (18 built-ins) + colour filters.
export interface ShellColors {
  window: string; sidebar: string; card: string; border: string;
  text: string; muted: string; accent: string;
}
export interface ShellTheme { id: string; name: string; mode: "light" | "dark"; colors: ShellColors }

export const SHELL_THEMES: ShellTheme[] = [
  { id: "midnight", name: "Midnight", mode: "dark", colors: { window: "#0f1117", sidebar: "#0b0d12", card: "#171a22", border: "#262b36", text: "#e6e8ee", muted: "#8a92a6", accent: "#6c8cff" } },
  { id: "graphite", name: "Graphite", mode: "dark", colors: { window: "#1c1c1e", sidebar: "#151516", card: "#262629", border: "#3a3a3e", text: "#f2f2f3", muted: "#9a9aa0", accent: "#ff9f43" } },
  { id: "forest", name: "Forest", mode: "dark", colors: { window: "#0f1714", sidebar: "#0b110f", card: "#16211d", border: "#24352e", text: "#e4efe9", muted: "#86a094", accent: "#4cc38a" } },
  { id: "daylight", name: "Daylight", mode: "light", colors: { window: "#f7f8fa", sidebar: "#eceef2", card: "#ffffff", border: "#d9dce3", text: "#1b1f29", muted: "#6b7280", accent: "#3b5bdb" } },
  { id: "paper", name: "Paper", mode: "light", colors: { window: "#faf7f2", sidebar: "#f0ebe2", card: "#fffdf9", border: "#ded6c8", text: "#2b2620", muted: "#7a7164", accent: "#b4531f" } },
  { id: "sky", name: "Sky", mode: "light", colors: { window: "#f3f8fc", sidebar: "#e6eff7", card: "#ffffff", border: "#cfdeea", text: "#12263a", muted: "#5f7a92", accent: "#0b84d8" } },
  { id: "nord", name: "Nord", mode: "dark", colors: { window: "#2e3440", sidebar: "#272c36", card: "#3b4252", border: "#4c566a", text: "#eceff4", muted: "#a3adc0", accent: "#88c0d0" } },
  { id: "dracula", name: "Dracula", mode: "dark", colors: { window: "#282a36", sidebar: "#21222c", card: "#343746", border: "#44475a", text: "#f8f8f2", muted: "#9ea3c0", accent: "#bd93f9" } },
  { id: "tokyo", name: "Tokyo Night", mode: "dark", colors: { window: "#1a1b26", sidebar: "#16161e", card: "#1f2335", border: "#2f334d", text: "#c0caf5", muted: "#7982a9", accent: "#7aa2f7" } },
  { id: "rose", name: "Rosé", mode: "dark", colors: { window: "#191724", sidebar: "#13111d", card: "#1f1d2e", border: "#2a2740", text: "#e0def4", muted: "#908caa", accent: "#ebbcba" } },
  { id: "ember", name: "Ember", mode: "dark", colors: { window: "#1a1412", sidebar: "#130e0c", card: "#241a17", border: "#3a2a25", text: "#f3e9e4", muted: "#a39289", accent: "#ff6b4a" } },
  { id: "obsidian", name: "Obsidian", mode: "dark", colors: { window: "#000000", sidebar: "#0a0a0a", card: "#121212", border: "#262626", text: "#ededed", muted: "#8c8c8c", accent: "#a78bfa" } },
  { id: "latte", name: "Latte", mode: "light", colors: { window: "#eff1f5", sidebar: "#e6e9ef", card: "#ffffff", border: "#ccd0da", text: "#4c4f69", muted: "#7c7f93", accent: "#8839ef" } },
  { id: "solar", name: "Solar", mode: "light", colors: { window: "#fdf6e3", sidebar: "#eee8d5", card: "#fffbf0", border: "#d8d0b8", text: "#4a5d64", muted: "#7b8e91", accent: "#268bd2" } },
  { id: "mint", name: "Mint", mode: "light", colors: { window: "#f2f8f5", sidebar: "#e3efe9", card: "#ffffff", border: "#c9ddd3", text: "#15291f", muted: "#5f7a6c", accent: "#12a36a" } },
  { id: "blossom", name: "Blossom", mode: "light", colors: { window: "#fdf5f7", sidebar: "#f6e8ec", card: "#ffffff", border: "#ead3da", text: "#2e1f25", muted: "#86666f", accent: "#d6457a" } },
  { id: "lavender", name: "Lavender", mode: "light", colors: { window: "#f6f4fc", sidebar: "#ebe7f7", card: "#ffffff", border: "#d9d3ee", text: "#231e3a", muted: "#6f6a8f", accent: "#6d4aff" } },
  { id: "citrus", name: "Citrus", mode: "light", colors: { window: "#fffdf4", sidebar: "#f5f0d8", card: "#fffff9", border: "#e4dcb4", text: "#2a2610", muted: "#7a7344", accent: "#c26a00" } },
];


export function themeById(id: string): ShellTheme {
  return SHELL_THEMES.find((t) => t.id === id) ?? SHELL_THEMES[3]; // daylight
}


export interface CustomShellTheme extends ShellTheme {}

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
