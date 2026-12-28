import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateLibraryStats, calculateWritingStats } from "./analytics.ts";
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
  const now = localDate(2026, 10, 19);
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
  const now = localDate(2026, 10, 19);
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
  const now = localDate(2026, 10, 19);
  const stats = calculateWritingStats([
    note({ id: "1", updatedAt: localDate(2026, 10, 1) }),
    note({ id: "2", updatedAt: localDate(2026, 10, 2) }),
    note({ id: "3", updatedAt: localDate(2026, 10, 3) }),
    note({ id: "4", updatedAt: localDate(2026, 10, 18) }),
  ], now);
  assert.equal(stats.currentStreakDays, 1);
  assert.equal(stats.streakDays, 1);
  assert.equal(stats.longestStreakDays, 3);
});

test("calendar-day streaks remain correct across DST boundaries", () => {
  const now = localDate(2026, 2, 9, 9);
  const stats = calculateWritingStats([
    note({ id: "yesterday", updatedAt: localDate(2026, 2, 8, 23) }),
    note({ id: "today", updatedAt: now }),
  ], now);
  assert.equal(stats.currentStreakDays, 2);
});

test("weekly activity always contains seven local calendar days in order", () => {
  const now = localDate(2026, 10, 19);
  const stats = calculateWritingStats([
    note({ id: "old", updatedAt: localDate(2026, 10, 10) }),
    note({ id: "week", updatedAt: localDate(2026, 10, 15) }),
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
  ], localDate(2026, 10, 19));
  assert.equal(stats.totalNotes, 0);
  assert.equal(stats.totalWords, 0);
  assert.equal(stats.currentStreakDays, 0);
  assert.equal(stats.longestStreakDays, 0);
  assert.equal(stats.mostProductiveDay, "N/A");
});


test("library summary separates public active, archive and trash counts", () => {
  const now = localDate(2026, 10, 19);
  const result = calculateLibraryStats([
    note({ id: "active", body: "one two", updatedAt: now }),
    note({ id: "archived", archivedAt: now, updatedAt: now }),
    note({ id: "trash", deletedAt: now, updatedAt: now }),
    note({ id: "locked", locked: true, updatedAt: now }),
    note({ id: "incognito", incognito: true, updatedAt: now }),
  ], now);
  assert.equal(result.activeNotes, 1);
  assert.equal(result.archivedNotes, 1);
  assert.equal(result.trashedNotes, 1);
  assert.equal(result.writing.totalWords, 2);
});

test("library breakdown counts organization, journal, reminders and attachment kinds", () => {
  const now = localDate(2026, 10, 19);
  const result = calculateLibraryStats([
    note({
      id: "one",
      folder: "Journal",
      body: "one two three",
      tags: ["work", "work", "mood:😊"],
      pinned: true,
      favorite: true,
      remindAt: now + 60_000,
      widgets: [{ id: "widget-a", type: "tasks", items: [{ id: "task-a", text: "Ship", done: false }] }],
      images: ["file:///image-a.jpg"],
      files: [
        { id: "audio", name: "memo.m4a", mime: "audio/mp4", size: 1200 },
        { id: "pdf", name: "brief.pdf", mime: "application/pdf", size: 800 },
      ],
      updatedAt: now,
      createdAt: now,
    }),
    note({ id: "two", folder: "Work", tags: ["work", "idea"], updatedAt: now, createdAt: now }),
  ], now, ["Journal", "Work", "Empty"]);
  assert.equal(result.activeNotes, 2);
  assert.equal(result.pinnedNotes, 1);
  assert.equal(result.favoriteNotes, 1);
  assert.equal(result.notesWithReminders, 1);
  assert.equal(result.notesWithTaskManager, 1);
  assert.equal(result.journalNotes, 1);
  assert.equal(result.journalWords, 3);
  assert.equal(result.imageAttachments, 1);
  assert.equal(result.fileAttachments, 2);
  assert.equal(result.audioAttachments, 1);
  assert.equal(result.documentAttachments, 1);
  assert.equal(result.knownFileAttachmentBytes, 2000);
  assert.equal(result.uniqueTags, 2);
  assert.deepEqual(result.tagBreakdown.map((tag) => [tag.name, tag.count]), [["work", 2], ["idea", 1]]);
  assert.equal(result.moodBreakdown[0].name, "😊");
  assert.equal(result.folderCount, 3);
});

test("mood summaries ignore old updates and private notes", () => {
  const now = localDate(2026, 10, 19);
  const result = calculateLibraryStats([
    note({ id: "recent", tags: ["mood:😌"], updatedAt: now }),
    note({ id: "old", tags: ["mood:😔"], updatedAt: now - 45 * 86_400_000 }),
    note({ id: "private", tags: ["mood:😤"], incognito: true, updatedAt: now }),
  ], now);
  assert.deepEqual(result.moodBreakdown.map((item) => item.name), ["😌"]);
});


test("twelve-week activity calendar is aligned to Sunday and contains 84 days", () => {
  const now = localDate(2026, 10, 19);
  const stats = calculateWritingStats([note({ updatedAt: now })], now);
  assert.equal(stats.activityCalendar.length, 84);
  const first = new Date(stats.activityCalendar[0].dateKey + "T12:00:00");
  assert.equal(first.getDay(), 0);
  const last = new Date(stats.activityCalendar.at(-1)!.dateKey + "T12:00:00");
  assert.equal(last.getDay(), 6);
});


test("video attachments are counted separately from audio files", () => {
  const now = localDate(2026, 10, 19);
  const result = calculateLibraryStats([
    note({
      id: "media",
      files: [
        { id: "video", name: "clip.mp4", mime: "video/mp4", size: 1000 },
        { id: "audio", name: "voice.m4a", mime: "audio/mp4", size: 500 },
      ],
      updatedAt: now,
    }),
  ], now);
  assert.equal(result.videoAttachments, 1);
  assert.equal(result.audioAttachments, 1);
  assert.equal(result.documentAttachments, 0);
  assert.equal(result.fileAttachments, 2);
});


test("library summary aggregates Markdown tasks and separates scheduled and overdue reminders", () => {
  const now = localDate(2026, 10, 19);
  const result = calculateLibraryStats([
    note({
      id: "tasks-reminders",
      body: "- [ ] Draft\n- [x] Review\n- [ ] Publish",
      remindAt: now + 60_000,
      createdAt: now - 2 * 86_400_000,
      updatedAt: now,
    }),
    note({
      id: "overdue",
      body: "- [x] Already done",
      remindAt: now - 60_000,
      createdAt: now - 12 * 86_400_000,
      updatedAt: now - 12 * 86_400_000,
    }),
    note({
      id: "no-reminder",
      body: "A note with no checklist.",
      remindAt: null,
      createdAt: now - 40 * 86_400_000,
      updatedAt: now - 40 * 86_400_000,
    }),
  ], now);

  assert.equal(result.tasksTotal, 4);
  assert.equal(result.tasksDone, 2);
  assert.equal(result.tasksOpen, 2);
  assert.equal(result.notesWithTasks, 2);
  assert.equal(result.notesWithReminders, 1);
  assert.equal(result.overdueReminders, 1);
});

test("library summary reports recent creation, updates and attachment-bearing notes", () => {
  const now = localDate(2026, 10, 19);
  const result = calculateLibraryStats([
    note({
      id: "recent",
      images: ["file:///image.jpg"],
      files: [{ id: "audio", name: "memo.m4a", path: "/memo.m4a", mime: "audio/mp4", size: 100 }],
      createdAt: now - 2 * 86_400_000,
      updatedAt: now,
    }),
    note({
      id: "older-created",
      fileName: "brief.pdf",
      filePath: "/brief.pdf",
      fileKind: "pdf",
      createdAt: now - 20 * 86_400_000,
      updatedAt: now - 2 * 86_400_000,
    }),
    note({
      id: "very-old",
      createdAt: now - 45 * 86_400_000,
      updatedAt: now - 45 * 86_400_000,
    }),
  ], now);

  assert.equal(result.notesCreatedLast7Days, 1);
  assert.equal(result.notesCreatedLast30Days, 2);
  assert.equal(result.notesUpdatedLast30Days, 2);
  assert.equal(result.notesWithAttachments, 2);
  assert.equal(result.notesWithImages, 1);
  assert.equal(result.notesWithAudio, 1);
});
