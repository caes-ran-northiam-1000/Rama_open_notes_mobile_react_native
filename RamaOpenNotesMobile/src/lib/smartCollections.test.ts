import { test } from "node:test";
import assert from "node:assert/strict";
import { BUILTIN_COLLECTIONS, createSmartCollection, getNotesForCollection, matchesCollection, normalizeSmartCollections } from "./smartCollections.ts";
import type { Note } from "./types.ts";

function note(overrides: Partial<Note> = {}): Note {
  return { id: "n1", title: "Title", body: "one two three", folder: "Work", tags: ["project/alpha", "urgent"], color: "blue", images: [], files: [], remindAt: null, locked: false, pinHash: "", pinned: false, createdAt: 1, updatedAt: 1_000, deletedAt: null, archivedAt: null, ...overrides };
}

test("compound rules use AND semantics and case-insensitive matching", () => {
  const c = createSmartCollection("Project work", "albums-outline", [
    { type: "tag", operator: "contains", value: "PROJECT" },
    { type: "folder", operator: "equals", value: "work" },
    { type: "wordCount", operator: "greaterThan", value: 2 },
  ]);
  assert.equal(matchesCollection(note(), c, 2_000), true);
  assert.equal(matchesCollection(note({ folder: "Personal" }), c, 2_000), false);
});

test("negative tag rules check the entire tag set", () => {
  const noFinance = createSmartCollection("No finance", "albums-outline", [{ type: "tag", operator: "notContains", value: "finance" }]);
  const notUrgent = createSmartCollection("Not urgent", "albums-outline", [{ type: "tag", operator: "notEquals", value: "urgent" }]);
  assert.equal(matchesCollection(note(), noFinance), true);
  assert.equal(matchesCollection(note({ tags: ["urgent", "finance"] }), noFinance), false);
  assert.equal(matchesCollection(note({ tags: ["other", "urgent"] }), notUrgent), false);
  assert.equal(matchesCollection(note({ tags: ["other"] }), notUrgent), true);
});

test("boolean and attachment rules match their values", () => {
  const images = createSmartCollection("Images", "image", [{ type: "hasImages", operator: "equals", value: true }]);
  const notPinned = createSmartCollection("Not pinned", "pin", [{ type: "pinned", operator: "notEquals", value: true }]);
  assert.equal(matchesCollection(note({ images: ["file:///a.jpg"] }), images), true);
  assert.equal(matchesCollection(note(), images), false);
  assert.equal(matchesCollection(note(), notPinned), true);
});

test("rolling recent view is evaluated at query time", () => {
  const recent = BUILTIN_COLLECTIONS.find((item) => item.id === "recent-7d")!;
  const now = 10_000_000_000;
  assert.equal(matchesCollection(note({ updatedAt: now - 1_000 }), recent, now), true);
  assert.equal(matchesCollection(note({ updatedAt: 1 }), recent, now), false);
});

test("collection result excludes trashed, archived and incognito notes", () => {
  const c = createSmartCollection("Work", "albums-outline", [{ type: "folder", operator: "equals", value: "Work" }]);
  const result = getNotesForCollection([note(), note({ id: "trash", deletedAt: 2 }), note({ id: "archived", archivedAt: 2 }), note({ id: "hidden", incognito: true })], c);
  assert.deepEqual(result.map((item) => item.id), ["n1"]);
});

test("normalization rejects malformed collections and deduplicates identifiers", () => {
  const normalized = normalizeSmartCollections([
    { id: "same", name: "Good", icon: "albums", rules: [{ type: "tag", operator: "contains", value: "work" }] },
    { id: "same", name: "Duplicate", icon: "albums", rules: [{ type: "tag", operator: "contains", value: "work" }] },
    { id: "bad", name: "Bad", rules: [{ type: "unknown", operator: "equals", value: "x" }] },
  ]);
  assert.equal(normalized.length, 1);
  assert.equal(normalized[0].id, "same");
  assert.throws(() => createSmartCollection(" ", "x", [{ type: "tag", operator: "contains", value: "x" }]));
});
