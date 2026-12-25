import { test } from "node:test";
import assert from "node:assert/strict";
import { PROMPTS, promptOfDay, journalEntryFor, writingStreak, onThisDay, digestNoteBody, JOURNAL_FOLDER, MOODS, moodTag, timeTemplate } from "./journal.ts";
import type { Note } from "./types.ts";

const mkNote = (over: Partial<Note>): Note => ({
  id: "n" + Math.random().toString(36).slice(2), title: "", body: "", folder: "",
  tags: [], color: "", images: [], files: [], remindAt: null, locked: false,
  pinHash: "", pinned: false, createdAt: Date.now(), updatedAt: Date.now(),
  deletedAt: null, ...over,
});

test("promptOfDay is deterministic and in range", () => {
  const p1 = promptOfDay(new Date(2026, 0, 1));
  const p2 = promptOfDay(new Date(2026, 0, 1));
  assert.equal(p1, p2);
  assert.ok(PROMPTS.includes(p1));
});

test("journalEntryFor finds today's journal note", () => {
  const today = mkNote({ folder: JOURNAL_FOLDER, createdAt: Date.now() });
  const old = mkNote({ folder: JOURNAL_FOLDER, createdAt: Date.now() - 86400_000 * 3 });
  assert.equal(journalEntryFor([old, today])?.id, today.id);
  assert.equal(journalEntryFor([old]), undefined);
});

test("writingStreak counts consecutive days ending today/yesterday", () => {
  const now = Date.now();
  const day = 86400_000;
  const notes = [
    mkNote({ updatedAt: now }),
    mkNote({ updatedAt: now - day }),
    mkNote({ updatedAt: now - day * 3 }), // gap
  ];
  const st = writingStreak(notes);
  assert.equal(st.current, 2);
  assert.equal(st.best, 2);
  assert.equal(st.totalDays, 3);
});

test("onThisDay matches month-day from prior years only", () => {
  const d = new Date();
  const lastYear = new Date(d.getFullYear() - 1, d.getMonth(), d.getDate()).getTime();
  const thisYear = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const notes = [
    mkNote({ createdAt: lastYear }),
    mkNote({ createdAt: thisYear }),
    mkNote({ createdAt: lastYear, deletedAt: now2() }),
  ];
  function now2() { return Date.now(); }
  const res = onThisDay(notes, d);
  assert.equal(res.length, 1);
});

test("digestNoteBody includes counts and mood", () => {
  const notes = [
    mkNote({ title: "A", body: "one two three", tags: [moodTag(MOODS[0])] }),
    mkNote({ title: "B", body: "four five", deletedAt: Date.now() }),
  ];
  const body = digestNoteBody(notes);
  assert.match(body, /Notes: 1/);
  assert.match(body, /Total words: 3/);
  assert.match(body, new RegExp(MOODS[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
});

test("timeTemplate returns a body with mood slot", () => {
  const tpl = timeTemplate();
  assert.ok(tpl.body.includes("**Mood:**"));
  assert.ok(["Morning pages", "Midday check-in", "Evening reflection"].includes(tpl.name));
});


test("digest excludes locked, incognito, archived and trashed notes from every statistic", () => {
  const notes = [
    mkNote({ id: "visible", title: "Visible entry", body: "one two", tags: [moodTag(MOODS[0])] }),
    mkNote({ id: "locked", title: "Secret locked entry", body: "secret longest content", locked: true, tags: [moodTag(MOODS[1])] }),
    mkNote({ id: "incognito", title: "Hidden entry", body: "hidden words", incognito: true }),
    mkNote({ id: "archived", title: "Archived entry", body: "archived words", archivedAt: Date.now() }),
    mkNote({ id: "trashed", title: "Trashed entry", body: "trashed words", deletedAt: Date.now() }),
  ];
  const body = digestNoteBody(notes);
  assert.match(body, /Notes: 1/);
  assert.match(body, /Total words: 2/);
  assert.match(body, /Visible entry/);
  assert.doesNotMatch(body, /Secret locked entry|Hidden entry|Archived entry|Trashed entry/);
  assert.doesNotMatch(body, new RegExp(MOODS[1]));
});


test("journalEntryFor never returns trashed, archived, locked or incognito entries", () => {
  const d = new Date(2026, 10, 19, 12);
  const createdAt = d.getTime();
  const eligible = mkNote({ id: "eligible", folder: JOURNAL_FOLDER, createdAt });
  const privateNotes = [
    mkNote({ id: "trash", folder: JOURNAL_FOLDER, createdAt, deletedAt: createdAt }),
    mkNote({ id: "archived", folder: JOURNAL_FOLDER, createdAt, archivedAt: createdAt }),
    mkNote({ id: "locked", folder: JOURNAL_FOLDER, createdAt, locked: true }),
    mkNote({ id: "incognito", folder: JOURNAL_FOLDER, createdAt, incognito: true }),
  ];
  assert.equal(journalEntryFor([...privateNotes, eligible], d)?.id, "eligible");
  assert.equal(journalEntryFor(privateNotes, d), undefined);
});

test("writing streak excludes private, archived and trashed notes", () => {
  const now = Date.now();
  const notes = [
    mkNote({ id: "active", updatedAt: now }),
    mkNote({ id: "locked", updatedAt: now, locked: true }),
    mkNote({ id: "incognito", updatedAt: now, incognito: true }),
    mkNote({ id: "archived", updatedAt: now, archivedAt: now }),
    mkNote({ id: "trashed", updatedAt: now, deletedAt: now }),
  ];
  const result = writingStreak(notes);
  assert.equal(result.totalDays, 1);
  assert.equal(result.current, 1);
  assert.equal(result.best, 1);
});
