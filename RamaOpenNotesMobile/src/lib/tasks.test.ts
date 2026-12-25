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
