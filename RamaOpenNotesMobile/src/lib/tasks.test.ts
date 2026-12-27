import { test } from "node:test";
import assert from "node:assert/strict";
import { extractTasks, toggleTaskCompletion } from "./tasks.ts";
import type { Note } from "./types.ts";

const base: Note = {
  id: "note-a", title: "Plan", body: "Intro\n- [ ] First\n* [x] Second\n+ [ ] Third\nEnd",
  folder: "", tags: [], color: "", images: [], files: [], remindAt: null,
  locked: false, pinHash: "", pinned: false, createdAt: 1, updatedAt: 1,
  deletedAt: null, archivedAt: null,
};

test("task extraction preserves stable per-note indexes and completion states", () => {
  assert.deepEqual(extractTasks(base).map((task) => [task.id, task.text, task.completed]), [
    ["note-a_0", "First", false], ["note-a_1", "Second", true], ["note-a_2", "Third", false],
  ]);
});

test("toggling updates only the selected markdown checkbox", () => {
  const updated = toggleTaskCompletion(base, 1);
  assert.equal(updated.body, "Intro\n- [ ] First\n* [ ] Second\n+ [ ] Third\nEnd");
  assert.equal(base.body.includes("* [x] Second"), true);
});

test("toggling safely ignores invalid indexes and preserves surrounding content", () => {
  assert.equal(toggleTaskCompletion(base, 99).body, base.body);
});


test("task extraction supports nested indentation and uppercase completion markers", () => {
  const nested = { ...base, body: "  - [X] Nested done\n    * [ ] Nested open\n+ [ ] Root" };
  assert.deepEqual(extractTasks(nested).map((task) => [task.text, task.completed]), [
    ["Nested done", true], ["Nested open", false], ["Root", false],
  ]);
});

test("task toggling preserves indentation and the original list marker", () => {
  const nested = { ...base, body: "  - [X] Nested done\n    * [ ] Nested open" };
  assert.equal(toggleTaskCompletion(nested, 0).body, "  - [ ] Nested done\n    * [ ] Nested open");
  assert.equal(toggleTaskCompletion(nested, 1).body, "  - [X] Nested done\n    * [x] Nested open");
});

test("cross-note task aggregation excludes private, archived, trashed, and file notes", async () => {
  const { getAllTasks } = await import("./tasks.ts");
  const hidden = [
    { ...base, id: "locked", locked: true },
    { ...base, id: "incognito", incognito: true },
    { ...base, id: "archived", archivedAt: 2 },
    { ...base, id: "trashed", deletedAt: 2 },
    { ...base, id: "file", fileName: "list.md" },
  ];
  assert.deepEqual(getAllTasks([base, ...hidden]).map((task) => task.noteId), ["note-a", "note-a", "note-a"]);
});
