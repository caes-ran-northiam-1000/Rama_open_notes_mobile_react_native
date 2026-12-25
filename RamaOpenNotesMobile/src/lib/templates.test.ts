import { test } from "node:test";
import assert from "node:assert/strict";
import { BUILTIN_TEMPLATES, getAllTemplateCategories, normalizeCustomTemplates, searchTemplateList } from "./templates.ts";

test("built-in templates have stable IDs and include the voice recorder template", () => {
  const ids = BUILTIN_TEMPLATES.map((template) => template.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(BUILTIN_TEMPLATES.length >= 14);
  assert.ok(BUILTIN_TEMPLATES.some((template) => template.id === "voice-memo"));
});

test("template search examines titles, descriptions, category and content", () => {
  assert.ok(searchTemplateList(BUILTIN_TEMPLATES, "milestones").some((template) => template.id === "project-planning"));
  assert.ok(searchTemplateList(BUILTIN_TEMPLATES, "Learning").length >= 2);
  assert.ok(searchTemplateList(BUILTIN_TEMPLATES, "", "Work").every((template) => template.category === "Work"));
});

test("custom templates are trimmed, bounded and deduplicated case-insensitively", () => {
  const normalized = normalizeCustomTemplates([
    { name: "  My template ", body: "Body" },
    { name: "my TEMPLATE", body: "Duplicate" },
    { name: "", body: "Invalid" },
    { name: "Too long", body: "x".repeat(30_001) },
    null,
  ]);
  assert.deepEqual(normalized, [{ name: "My template", body: "Body" }]);
  assert.deepEqual(normalizeCustomTemplates("invalid"), []);
});

test("custom category exists only when custom templates exist", () => {
  assert.ok(!getAllTemplateCategories().includes("Custom"));
  assert.ok(getAllTemplateCategories([{ name: "Saved", body: "Body" }]).includes("Custom"));
});
