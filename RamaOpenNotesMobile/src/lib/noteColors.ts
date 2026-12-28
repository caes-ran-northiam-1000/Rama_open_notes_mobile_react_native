import type { ShellTheme } from "./shellTheme";

export const NOTE_COLORS: Record<string, string> = {
  "": "transparent",
  blue: "#E0F2FE", yellow: "#FEF9C3", green: "#DCFCE7",
  pink: "#FCE7F3", purple: "#EDE9FE", orange: "#FFEDD5",
  red: "#FEE2E2", gray: "#F1F5F9", dark: "#2A2A3A",
};

// Legacy blue value retained for note-color compatibility.
export const DEFAULT_NOTE_COLOR = "#E0F2FE";

// Blue is excluded from the color picker (only for default state)
export const NOTE_COLOR_KEYS = Object.keys(NOTE_COLORS).filter((k) => k !== "" && k !== "blue");

const NOTE_CARD_TINTS: Record<string, Record<string, string>> = {
  "plain-white": {
    yellow: "#FEF9C3", green: "#DCFCE7", pink: "#FCE7F3", purple: "#EDE9FE",
    orange: "#FFEDD5", red: "#FEE2E2", gray: "#F1F5F9", dark: "#2A2A3A",
  },
  "plain-dark": {
    yellow: "#51472F", green: "#30483A", pink: "#4A3543", purple: "#433A55",
    orange: "#554132", red: "#51383A", gray: "#3A3942", dark: "#292632",
  },
  "purple-light": {
    yellow: "#F4EBD5", green: "#E2EFE7", pink: "#F3E4EF", purple: "#ECE4F4",
    orange: "#F5E7D8", red: "#F2E0E2", gray: "#EAE6EE", dark: "#4A4053",
  },
  "purple-dark": {
    yellow: "#514637", green: "#35463E", pink: "#4B3948", purple: "#493B58",
    orange: "#534238", red: "#503B40", gray: "#3E3747", dark: "#2C2535",
  },
};

export interface NoteCardPalette {
  background: string;
  border: string;
  text: string;
  muted: string;
}

function isDarkColor(hex: string): boolean {
  const value = hex.replace("#", "");
  const red = parseInt(value.slice(0, 2), 16);
  const green = parseInt(value.slice(2, 4), 16);
  const blue = parseInt(value.slice(4, 6), 16);
  return (0.299 * red + 0.587 * green + 0.114 * blue) < 140;
}

type NoteCardTheme = ShellTheme & {
  card: string;
  border: string;
  text: string;
  sub: string;
};

export function noteCardPalette(color: string, theme: NoteCardTheme): NoteCardPalette {
  const isDefault = !color || color === "blue" || !NOTE_COLOR_KEYS.includes(color);
  const background = isDefault
    ? theme.card
    : NOTE_CARD_TINTS[theme.id]?.[color] ?? NOTE_COLORS[color] ?? theme.card;
  const darkSurface = isDarkColor(background);

  return {
    background,
    border: isDefault ? theme.border : background,
    text: darkSurface ? (theme.mode === "dark" ? theme.text : "#F8F5FC") : theme.text,
    muted: darkSurface ? (theme.mode === "dark" ? theme.sub : "#D5CFDC") : theme.sub,
  };
}
