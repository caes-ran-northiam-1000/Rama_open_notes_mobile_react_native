import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateWritingStats } from "./analytics.ts";
import type { Note } from "./types.ts";

function note(overrides: Partial<Note> = {}): Note {
  return {
    id: "note-1", title: "Note", body: "one two three", folder: "", tags: [],
    color: "", images: [], files: [], remindAt: null, locked: false,
    pinHash: "", pinned: false, createdAt: 1, updatedAt: 1,
    deletedAt: null, archivedAt: null, ...overrides,
  };
}
function localDate(year: number, month: number, day: number, hour = 12): number {
  return new Date(year, month, day, hour).getTime();
}

test("writing stats count real words and empty bodies as zero", () => {
  const now = localDate(2026, 11, 19);
  const stats = calculateWritingStats([
    note({ id: "a", body: "  alpha   beta\n gamma ", updatedAt: now }),
    note({ id: "b", body: "   ", updatedAt: now }),
  ], now);
  assert.equal(stats.totalNotes, 2);
  assert.equal(stats.totalWords, 3);
  assert.equal(stats.averageWordsPerNote, 2);
  assert.equal(stats.wordsToday, 3);
});

test("locked, incognito, archived and trashed notes never enter metrics", () => {
  const now = localDate(2026, 11, 19);
  const stats = calculateWritingStats([
    note({ id: "active", body: "safe", updatedAt: now }),
    note({ id: "locked", locked: true, body: "secret one two", updatedAt: now }),
    note({ id: "incognito", incognito: true, body: "hidden words", updatedAt: now }),
    note({ id: "archived", archivedAt: now, body: "old words", updatedAt: now }),
    note({ id: "trash", deletedAt: now, body: "trash words", updatedAt: now }),
  ], now);
  assert.equal(stats.totalNotes, 1);
  assert.equal(stats.totalWords, 1);
  assert.equal(stats.notesToday, 1);
});

test("current streak is distinct from the longest historical streak", () => {
  const now = localDate(2026, 11, 19);
  const stats = calculateWritingStats([
    note({ id: "1", updatedAt: localDate(2026, 11, 1) }),
    note({ id: "2", updatedAt: localDate(2026, 11, 2) }),
    note({ id: "3", updatedAt: localDate(2026, 11, 3) }),
    note({ id: "4", updatedAt: localDate(2026, 11, 18) }),
  ], now);
  assert.equal(stats.currentStreakDays, 1);
  assert.equal(stats.streakDays, 1);
  assert.equal(stats.longestStreakDays, 3);
});

test("calendar-day streaks remain correct across DST boundaries", () => {
  const now = localDate(2026, 3, 9, 9);
  const stats = calculateWritingStats([
    note({ id: "yesterday", updatedAt: localDate(2026, 3, 8, 23) }),
    note({ id: "today", updatedAt: now }),
  ], now);
  assert.equal(stats.currentStreakDays, 2);
});

test("weekly activity always contains seven local calendar days in order", () => {
  const now = localDate(2026, 11, 19);
  const stats = calculateWritingStats([
    note({ id: "old", updatedAt: localDate(2026, 11, 10) }),
    note({ id: "week", updatedAt: localDate(2026, 11, 15) }),
    note({ id: "today", updatedAt: now }),
  ], now);
  assert.equal(stats.weeklyActivity.length, 7);
  assert.equal(stats.notesThisWeek, 2);
  assert.equal(stats.weeklyActivity.at(-1)?.notes, 1);
  assert.equal(stats.weeklyActivity[0].dateKey, "2026-11-13");
});

test("invalid timestamps and empty libraries produce safe zero metrics", () => {
  const stats = calculateWritingStats([
    note({ updatedAt: Number.NaN }),
    note({ updatedAt: Number.POSITIVE_INFINITY }),
  ], localDate(2026, 11, 19));
  assert.equal(stats.totalNotes, 0);
  assert.equal(stats.totalWords, 0);
  assert.equal(stats.currentStreakDays, 0);
  assert.equal(stats.longestStreakDays, 0);
  assert.equal(stats.mostProductiveDay, "N/A");
});
