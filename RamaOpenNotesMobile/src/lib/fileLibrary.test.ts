import { test } from "node:test";
import assert from "node:assert/strict";
import { visibleFileSources } from "./fileLibrary.ts";
import type { Note } from "./types.ts";

function note(overrides: Partial<Note> = {}): Note {
  return {
    id: "note", title: "Public", body: "", folder: "", tags: [],
    color: "", images: [], files: [], remindAt: null, locked: false,
    pinHash: "", pinned: false, createdAt: 1, updatedAt: 1,
    deletedAt: null, archivedAt: null, ...overrides,
  };
}

test("file index contains only active, unlocked, non-incognito notes", () => {
  const sources = visibleFileSources([
    note({ id: "active" }),
    note({ id: "locked", locked: true }),
    note({ id: "incognito", incognito: true }),
    note({ id: "archived", archivedAt: 2 }),
    note({ id: "deleted", deletedAt: 2 }),
  ]);
  assert.deepEqual(sources.map((item) => item.id), ["active"]);
});

test("legacy optional archive/deletion fields are treated as active", () => {
  const legacy = note({ archivedAt: undefined, deletedAt: undefined });
  assert.deepEqual(visibleFileSources([legacy]).map((item) => item.id), ["note"]);
});
