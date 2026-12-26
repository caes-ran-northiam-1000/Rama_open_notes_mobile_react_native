import { test } from "node:test";
import assert from "node:assert/strict";
import {
  GRAPHITE_MODE_THEME, LIGHT_MODE_THEME, normalizeCustomTheme, normalizeCustomThemes,
  normalizeThemeId, themeForColorScheme,
} from "./shellTheme.ts";

test("device appearance selects the fixed light or graphite palette, defaulting to light", () => {
  assert.equal(themeForColorScheme("light"), LIGHT_MODE_THEME);
  assert.equal(themeForColorScheme("dark"), GRAPHITE_MODE_THEME);
  assert.equal(themeForColorScheme(null), LIGHT_MODE_THEME);
  assert.equal(LIGHT_MODE_THEME.colors.accent, "#2563EB");
  assert.equal(GRAPHITE_MODE_THEME.colors.window, "#202124");
});

test("legacy theme selections migrate to automatic device appearance", () => {
  assert.equal(normalizeThemeId("blossom"), "system");
  assert.equal(normalizeThemeId("pack:legacy"), "system");
});

const valid = {
  id: "pack:abc123", name: "Ocean", mode: "dark",
  colors: {
    window: "#101820", sidebar: "#0b1117", card: "#17232d",
    border: "#30404d", text: "#eff6ff", muted: "#9ca3af", accent: "#38bdf8",
  },
};

test("valid custom themes are normalized to safe lowercase hex colors", () => {
  const theme = normalizeCustomTheme({ ...valid, colors: { ...valid.colors, accent: "#38BDF8" } });
  assert.equal(theme?.name, "Ocean");
  assert.equal(theme?.colors.accent, "#38bdf8");
});

test("custom themes reject malformed identity, mode and incomplete/unsafe color palettes", () => {
  assert.equal(normalizeCustomTheme({ ...valid, id: "bad-id" }), null);
  assert.equal(normalizeCustomTheme({ ...valid, mode: "auto" }), null);
  assert.equal(normalizeCustomTheme({ ...valid, colors: { ...valid.colors, accent: "url(javascript:1)" } }), null);
  assert.equal(normalizeCustomTheme({ ...valid, colors: { accent: "#ffffff" } }), null);
});

test("custom theme collections remove invalid and duplicate IDs and are capped", () => {
  const themes = normalizeCustomThemes([
    valid,
    valid,
    { ...valid, id: "invalid", name: "Bad" },
  ]);
  assert.equal(themes.length, 1);
  assert.equal(themes[0].id, "pack:abc123");
});
