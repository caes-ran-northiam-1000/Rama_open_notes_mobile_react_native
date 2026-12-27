import assert from "node:assert/strict";
import test from "node:test";
import { extractInlineWidgets } from "./widgets.ts";

test("extracts legacy widget blocks without leaving their markers in note text", () => {
  const result = extractInlineWidgets(
    "Intro\n\n::date::\n\n::tasks::\n- [ ] Plan\n- [x] Done\n::end::\n\n::link::https://example.com\n\n::code::\nconst value = 1;\n::end::\n\nEnd",
    (() => { let id = 0; return () => `widget-${++id}`; })(),
  );

  assert.equal(result.body, "Intro\n\nEnd");
  assert.deepEqual(result.widgets, [
    { id: "widget-1", type: "date" },
    { id: "widget-4", type: "tasks", items: [
      { id: "widget-2", text: "Plan", done: false },
      { id: "widget-3", text: "Done", done: true },
    ] },
    { id: "widget-5", type: "link", url: "https://example.com" },
    { id: "widget-6", type: "code", lang: "", code: "const value = 1;" },
  ]);
});

test("preserves malformed or incomplete widget-like text", () => {
  const body = "Text\n::tasks::\nnot a task\n::code::\nunclosed code";
  assert.deepEqual(extractInlineWidgets(body, () => "unused"), { body, widgets: [] });
});
