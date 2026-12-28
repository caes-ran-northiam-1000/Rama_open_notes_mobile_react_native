import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_THEME_ID, GRAPHITE_MODE_THEME, LIGHT_MODE_THEME, SHELL_THEMES,
  normalizeCustomTheme, normalizeCustomThemes, normalizeThemeId, themeById,
} from "./shellTheme.ts";

test("the built-in selector offers the four independent light and dark themes", () => {
  assert.equal(SHELL_THEMES.length, 4);
  assert.deepEqual(SHELL_THEMES.map(({ id, mode }) => [id, mode]), [
    ["plain-white", "light"],
    ["plain-dark", "dark"],
    ["purple-light", "light"],
    ["purple-dark", "dark"],
  ]);
  assert.equal(themeById("plain-white"), LIGHT_MODE_THEME);
  assert.equal(themeById("plain-dark"), GRAPHITE_MODE_THEME);
  assert.equal(themeById("purple-light").mode, "light");
  assert.equal(themeById("purple-dark").mode, "dark");
  assert.equal(LIGHT_MODE_THEME.colors.accent, "#2563EB");
  assert.equal(GRAPHITE_MODE_THEME.colors.window, "#211F29");
  assert.equal(GRAPHITE_MODE_THEME.colors.sidebar, "#292733");
  assert.equal(GRAPHITE_MODE_THEME.colors.card, "#34313D");
  assert.equal(GRAPHITE_MODE_THEME.colors.accent, "#A9C4F5");
  assert.equal(themeById("purple-light").colors.accent, "#7952A8");
  assert.equal(themeById("purple-dark").colors.accent, "#C7A5F4");
});

test("unknown theme IDs normalize to the default and custom themes remain resolvable", () => {
  assert.equal(DEFAULT_THEME_ID, "plain-white");
  assert.equal(normalizeThemeId("blossom"), DEFAULT_THEME_ID);
  assert.equal(normalizeThemeId("pack:legacy"), DEFAULT_THEME_ID);
  assert.equal(normalizeThemeId("unknown", [], "plain-dark"), "plain-dark");
  const ocean = normalizeCustomTheme({ ...valid, id: "pack:ocean" });
  assert.ok(ocean);
  assert.equal(normalizeThemeId("pack:ocean", [ocean]), "pack:ocean");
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
