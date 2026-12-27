export const NOTE_COLORS: Record<string, string> = {
  "": "transparent",
  blue: "#E0F2FE", yellow: "#FEF9C3", green: "#DCFCE7",
  pink: "#FCE7F3", purple: "#EDE9FE", orange: "#FFEDD5",
  red: "#FEE2E2", gray: "#F1F5F9", dark: "#2A2A3A",
};

// Blue is the default color for notes with no color set
export const DEFAULT_NOTE_COLOR = "#E0F2FE";

// Blue is excluded from the color picker (only for default state)
export const NOTE_COLOR_KEYS = Object.keys(NOTE_COLORS).filter((k) => k !== "" && k !== "blue");
