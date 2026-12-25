import { test } from "node:test";
import assert from "node:assert/strict";
import { getMonthCalendar, getNotesForDate, getMostProductiveDays, visibleCalendarNotes } from "./calendar.ts";
import type { Note } from "./types.ts";

function note(id: string, overrides: Partial<Note> = {}): Note {
  return {
    id, title: id, body: "", folder: "", tags: [], color: "", images: [], files: [],
    remindAt: null, locked: false, pinHash: "", pinned: false, createdAt: 1,
    updatedAt: new Date(2026, 10, 19, 12).getTime(), deletedAt: null, archivedAt: null,
    ...overrides,
  };
}

test("calendar views exclude locked, incognito, archived and trashed notes", () => {
  const notes = [
    note("active"),
    note("locked", { locked: true }),
    note("incognito", { incognito: true }),
    note("archived", { archivedAt: 2 }),
    note("trashed", { deletedAt: 2 }),
  ];
  assert.deepEqual(visibleCalendarNotes(notes).map((item) => item.id), ["active"]);
  const month = getMonthCalendar(notes, 2026, 10);
  assert.equal(month[18].notes.length, 1);
  assert.equal(month[18].notes[0].id, "active");
  assert.deepEqual(getNotesForDate(notes, new Date(2026, 10, 19)).map((item) => item.id), ["active"]);
  assert.equal(getMostProductiveDays(notes)[0].notes.length, 1);
});

test("calendar handles legacy optional archive/deletion fields as active", () => {
  const legacy = note("legacy", { archivedAt: undefined, deletedAt: undefined });
  assert.deepEqual(visibleCalendarNotes([legacy]).map((item) => item.id), ["legacy"]);
});
