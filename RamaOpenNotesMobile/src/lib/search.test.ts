import { test } from "node:test";
import assert from "node:assert/strict";
import type { Note } from "./types.ts";
import { searchNotes, tokenize } from "./search.ts";

function makeNote(overrides: Partial<Note> = {}): Note {
  return {
    id: "note",
    title: "",
    body: "",
    folder: "",
    tags: [],
    color: "",
    images: [],
    files: [],
    remindAt: null,
    locked: false,
    pinHash: "",
    pinned: false,
    createdAt: 1_000,
    updatedAt: 1_000,
    deletedAt: null,
    archivedAt: null,
    ...overrides,
  };
}

function ids(notes: ReturnType<typeof searchNotes>): string[] {
  return notes.map(({ note }) => note.id);
}

test("tokenize handles Unicode, compatibility characters, case, and punctuation safely", () => {
  assert.deepEqual(tokenize("  CAFÉ—42's  "), ["café", "42", "s"]);
  assert.deepEqual(tokenize("Ｆｏｏ ①"), ["foo", "1"]);
  assert.deepEqual(tokenize("one...ONE/two"), ["one", "one", "two"]);
  assert.deepEqual(tokenize(" \n\t!!! "), []);
  assert.deepEqual(tokenize(".*[a-z]+$"), ["a", "z"]);
});

test("ranks all seven match tiers above recency and input order", () => {
  const tiers = [
    makeNote({ id: "exact", title: "Amber, dusk!", updatedAt: 1_000 }),
    makeNote({ id: "prefix", title: "Amber dusk stories", updatedAt: 2_000 }),
    makeNote({ id: "title-token", title: "Amber notes at dusk", updatedAt: 3_000 }),
    makeNote({ id: "tag", title: "Other", tags: ["AMBER, DUSK"], updatedAt: 4_000 }),
    makeNote({ id: "folder", title: "Other", folder: "Amber / dusk", updatedAt: 5_000 }),
    makeNote({ id: "body-phrase", title: "Other", body: "An amber, dusk scene.", updatedAt: 6_000 }),
    makeNote({ id: "body-token", title: "Other", body: "amber in the morning; dusk at night", updatedAt: 7_000 }),
  ];
  const results = searchNotes([...tiers].reverse(), "  AMBER... DUSK?! ");

  assert.deepEqual(ids(results), tiers.map(({ id }) => id));
  assert.deepEqual(results.map(({ score }) => score), [7, 6, 5, 4, 3, 2, 1]);
  assert.deepEqual(results.map(({ match }) => match), [
    "title-exact",
    "title-prefix",
    "title-token",
    "tag-exact",
    "folder-exact",
    "body-phrase",
    "body-token",
  ]);
});

test("requires every query term and does not treat substrings as tokens", () => {
  const notes = [
    makeNote({ id: "split", title: "red", body: "blue" }),
    makeNote({ id: "partial-tag", title: "Other", tags: ["red"], body: "blue" }),
    makeNote({ id: "missing", title: "red", body: "green" }),
    makeNote({ id: "substring", title: "bread", body: "bluetooth" }),
  ];

  assert.deepEqual(ids(searchNotes(notes, "RED blue")), ["split"]);
  assert.equal(searchNotes(notes, "red blue")[0].match, "title-token");
});

test("empty and punctuation-only queries return filtered notes by recency", () => {
  const notes = [
    makeNote({ id: "old", updatedAt: 100 }),
    makeNote({ id: "new", updatedAt: 300 }),
    makeNote({ id: "tie", updatedAt: 200 }),
    makeNote({ id: "deleted", updatedAt: 500, deletedAt: 50 }),
    makeNote({ id: "incognito", updatedAt: 500, incognito: true }),
    makeNote({ id: "archived", updatedAt: 400, archivedAt: 50 }),
  ];

  assert.deepEqual(ids(searchNotes(notes, "")), ["new", "tie", "old"]);
  assert.deepEqual(ids(searchNotes(notes, " ... !!! ")), ["new", "tie", "old"]);
  assert.deepEqual(ids(searchNotes([], "")), []);
});

test("hides trash and incognito, includes archives only explicitly, and keeps locked matches title-only", () => {
  const notes = [
    makeNote({ id: "active", title: "Secret", updatedAt: 100 }),
    makeNote({ id: "archived", title: "Secret", archivedAt: 50, updatedAt: 200 }),
    makeNote({ id: "trashed", title: "Secret", deletedAt: 50, updatedAt: 300 }),
    makeNote({ id: "incognito", title: "Secret", incognito: true, updatedAt: 400 }),
    makeNote({ id: "locked", title: "Locked secret", body: "hidden body", locked: true, updatedAt: 250 }),
  ];

  assert.deepEqual(ids(searchNotes(notes, "secret")), ["active", "locked"]);
  assert.deepEqual(ids(searchNotes(notes, "secret", { includeArchived: true })), [
    "archived",
    "active",
    "locked",
  ]);
  assert.deepEqual(ids(searchNotes(notes, "secret", { locked: false })), ["active"]);
  assert.deepEqual(ids(searchNotes(notes, "secret", { locked: true })), ["locked"]);
  assert.deepEqual(searchNotes([notes[4]], "hidden body"), []);
});

test("combines folder, all/any tags, pinned, locked, color, and date filters", () => {
  const base = {
    title: "Launch plan",
    folder: "Work / Projects",
    pinned: true,
    locked: false,
    color: "coral",
    createdAt: 1_000,
    updatedAt: 2_000,
  };
  const notes = [
    makeNote({ ...base, id: "match", tags: ["URGENT!", "Client"] }),
    makeNote({ ...base, id: "any-match", tags: ["Urgent"] }),
    makeNote({ ...base, id: "wrong-folder", folder: "Personal", tags: ["Urgent", "Client"] }),
    makeNote({ ...base, id: "wrong-tags", tags: ["Client"] }),
    makeNote({ ...base, id: "unpinned", pinned: false, tags: ["Urgent", "Client"] }),
    makeNote({ ...base, id: "locked", locked: true, tags: ["Urgent", "Client"] }),
    makeNote({ ...base, id: "wrong-color", color: "blue", tags: ["Urgent", "Client"] }),
    makeNote({ ...base, id: "too-old", createdAt: 999, tags: ["Urgent", "Client"] }),
    makeNote({ ...base, id: "too-new", updatedAt: 4_001, tags: ["Urgent", "Client"] }),
    makeNote({ ...base, id: "archived", archivedAt: 500, tags: ["Urgent", "Client"] }),
  ];
  const options = {
    folder: "work/projects",
    tags: ["urgent", "client"],
    pinned: true,
    locked: false,
    color: "coral",
    createdAt: { from: 1_000, to: 3_000 },
    updatedAt: { from: 2_000, to: 4_000 },
  };

  assert.deepEqual(ids(searchNotes(notes, "launch", options)), ["match"]);
  assert.deepEqual(ids(searchNotes(notes, "launch", {
    ...options,
    tags: ["urgent", "missing"],
    tagMatch: "any",
  })), ["match", "any-match"]);
  assert.deepEqual(ids(searchNotes(notes, "launch", { ...options, tags: [] })), [
    "match",
    "any-match",
    "wrong-tags",
  ]);
});

test("explicit empty folder and color filters select unfiled uncolored notes", () => {
  const notes = [
    makeNote({ id: "unfiled", folder: "", color: "" }),
    makeNote({ id: "filed", folder: "Work", color: "" }),
    makeNote({ id: "colored", folder: "", color: "coral" }),
  ];

  assert.deepEqual(ids(searchNotes(notes, "", { folder: "", color: "" })), ["unfiled"]);
});

test("date boundaries are inclusive and open-ended ranges work", () => {
  const notes = [
    makeNote({ id: "created-before", createdAt: 999, updatedAt: 1_500 }),
    makeNote({ id: "created-start", createdAt: 1_000, updatedAt: 1_999 }),
    makeNote({ id: "both-end", createdAt: 2_000, updatedAt: 2_000 }),
    makeNote({ id: "created-after", createdAt: 2_001, updatedAt: 2_001 }),
  ];

  assert.deepEqual(ids(searchNotes(notes, "", {
    createdAt: { from: 1_000, to: 2_000 },
  })), ["both-end", "created-start"]);
  assert.deepEqual(ids(searchNotes(notes, "", {
    updatedAt: { from: 2_000, to: 2_000 },
  })), ["both-end"]);
  assert.deepEqual(ids(searchNotes(notes, "", { updatedAt: { from: 2_001 } })), ["created-after"]);
  assert.deepEqual(ids(searchNotes(notes, "", { updatedAt: { to: 1_500 } })), ["created-before"]);
});

test("supports explicit sort directions, manual order, and pinned-first ordering", () => {
  const notes = [
    makeNote({ id: "a", title: "beta", folder: "Work", createdAt: 300, updatedAt: 100 }),
    makeNote({ id: "b", title: "Alpha", folder: "archive", createdAt: 100, updatedAt: 300 }),
    makeNote({ id: "c", title: "alpha!", folder: "Archive", createdAt: 200, updatedAt: 200 }),
    makeNote({ id: "d", title: "Beta", folder: "work", createdAt: 400, updatedAt: 400, pinned: true }),
  ];

  assert.deepEqual(ids(searchNotes(notes, "", { sortBy: "updated" })), ["d", "b", "c", "a"]);
  assert.deepEqual(ids(searchNotes(notes, "", { sortBy: "updated", sortAsc: true })), ["a", "c", "b", "d"]);
  assert.deepEqual(ids(searchNotes(notes, "", { sortBy: "created", sortAsc: true })), ["b", "c", "a", "d"]);
  assert.deepEqual(ids(searchNotes(notes, "", { sortBy: "title" })), ["b", "c", "d", "a"]);
  assert.deepEqual(ids(searchNotes(notes, "", { sortBy: "title", sortAsc: false })), ["d", "a", "b", "c"]);
  assert.deepEqual(ids(searchNotes(notes, "", { sortBy: "folder" })), ["b", "c", "d", "a"]);
  assert.deepEqual(ids(searchNotes(notes, "", { sortBy: "manual" })), ["a", "b", "c", "d"]);
  assert.deepEqual(ids(searchNotes(notes, "", { sortBy: "manual", sortAsc: true })), ["a", "b", "c", "d"]);
  assert.deepEqual(ids(searchNotes(notes, "", { sortBy: "title", pinnedFirst: true })), ["d", "b", "c", "a"]);
});

test("uses recency then original input order for deterministic stable ties", () => {
  const tied = [
    makeNote({ id: "z", title: "Needle", updatedAt: 100 }),
    makeNote({ id: "a", title: "Needle", updatedAt: 100 }),
    makeNote({ id: "m", title: "Needle", updatedAt: 100 }),
  ];
  assert.deepEqual(ids(searchNotes(tied, "needle")), ["z", "a", "m"]);
  assert.deepEqual(ids(searchNotes(tied, "", { sortBy: "title" })), ["z", "a", "m"]);

  const withNewer = [tied[0], makeNote({ id: "new", title: "Needle", updatedAt: 200 }), tied[1]];
  assert.deepEqual(ids(searchNotes(withNewer, "needle")), ["new", "z", "a"]);
});

test("handles a large library without mutating input order", () => {
  const notes = Object.freeze(Array.from({ length: 5_000 }, (_, index) => makeNote({
    id: `note-${index}`,
    title: `Entry ${index}`,
    body: "shared search terms",
    updatedAt: index,
  })));

  const results = searchNotes(notes, "shared terms", { sortBy: "manual" });
  assert.equal(results.length, 5_000);
  assert.equal(results[0].note.id, "note-0");
  assert.equal(results[4_999].note.id, "note-4999");
  assert.equal(notes[0].id, "note-0");
  assert.equal(notes[4_999].id, "note-4999");
});
