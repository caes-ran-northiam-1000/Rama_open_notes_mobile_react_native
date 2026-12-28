import { test } from "node:test";
import assert from "node:assert/strict";
import { noteCardPalette } from "./noteColors.ts";
import { SHELL_THEMES, themeById } from "./shellTheme.ts";

function cardTheme(id: string) {
  const theme = themeById(id);
  return {
    ...theme,
    card: theme.colors.card,
    border: theme.colors.border,
    text: theme.colors.text,
    sub: theme.colors.muted,
  };
}

test("neutral note cards inherit every selected theme's card surface", () => {
  for (const theme of SHELL_THEMES) {
    const palette = noteCardPalette("", cardTheme(theme.id));
    assert.equal(palette.background, theme.colors.card);
    assert.equal(palette.border, theme.colors.border);
  }
  assert.equal(noteCardPalette("blue", cardTheme("purple-dark")).background, "#342A40");
  assert.equal(noteCardPalette("unknown", cardTheme("purple-light")).background, "#FFFCFF");
});

test("colored note cards use theme-specific tints and contrast-aware text", () => {
  const backgrounds = SHELL_THEMES.map((theme) =>
    noteCardPalette("red", cardTheme(theme.id)).background,
  );
  assert.equal(new Set(backgrounds).size, SHELL_THEMES.length);
  assert.equal(noteCardPalette("red", cardTheme("plain-dark")).text, "#F4F1F7");
  assert.equal(noteCardPalette("dark", cardTheme("plain-white")).text, "#F8F5FC");
  assert.equal(noteCardPalette("red", cardTheme("purple-light")).text, "#2C2238");
});
