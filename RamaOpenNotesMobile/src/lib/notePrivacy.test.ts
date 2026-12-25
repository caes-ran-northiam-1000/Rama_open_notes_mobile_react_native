import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isNoteVisibleInAudioLibrary,
  isNoteVisibleInInsights,
  isPrivateNote,
  noteFolderForPublicSurface,
  notePreviewForPublicSurface,
  noteTitleForPublicSurface,
} from "./notePrivacy.ts";

const note = (patch: Record<string, unknown> = {}) => ({
  locked: false, incognito: false, title: "Project notes",
  body: "Confidential body text", folder: "Private Projects",
  deletedAt: null, ...patch,
});

test("locked notes are masked on secondary surfaces", () => {
  const value = note({ locked: true });
  assert.equal(isPrivateNote(value), true);
  assert.equal(noteTitleForPublicSurface(value), "Private note");
  assert.equal(notePreviewForPublicSurface(value), "Restore this note to view its contents.");
  assert.equal(noteFolderForPublicSurface(value), "");
});

test("incognito notes are masked exactly like locked notes", () => {
  const value = note({ incognito: true });
  assert.equal(isPrivateNote(value), true);
  assert.equal(noteTitleForPublicSurface(value), "Private note");
  assert.equal(notePreviewForPublicSurface(value), "Restore this note to view its contents.");
  assert.equal(noteFolderForPublicSurface(value), "");
});

test("ordinary notes retain their title, body, and folder", () => {
  const value = note();
  assert.equal(isPrivateNote(value), false);
  assert.equal(noteTitleForPublicSurface(value), "Project notes");
  assert.equal(notePreviewForPublicSurface(value), "Confidential body text");
  assert.equal(noteFolderForPublicSurface(value), "Private Projects");
});

test("empty ordinary titles use a neutral fallback", () => {
  assert.equal(noteTitleForPublicSurface(note({ title: "  " })), "Untitled");
});

test("audio library excludes locked, incognito, and trashed notes", () => {
  assert.equal(isNoteVisibleInAudioLibrary(note()), true);
  assert.equal(isNoteVisibleInAudioLibrary(note({ locked: true })), false);
  assert.equal(isNoteVisibleInAudioLibrary(note({ incognito: true })), false);
  assert.equal(isNoteVisibleInAudioLibrary(note({ deletedAt: 123 })), false);
  assert.equal(isNoteVisibleInAudioLibrary(note({ archivedAt: 123 })), false);
});


test("duplicating an incognito note preserves its private visibility state", async () => {
  const { duplicateNotePrivacy } = await import("./notePrivacy.ts");
  assert.deepEqual(duplicateNotePrivacy({ incognito: true }), { incognito: true });
  assert.deepEqual(duplicateNotePrivacy({ incognito: false }), { incognito: false });
});

test("insight aggregates exclude private, archived, and trashed notes", () => {
  assert.equal(isNoteVisibleInInsights(note()), true);
  assert.equal(isNoteVisibleInInsights(note({ locked: true })), false);
  assert.equal(isNoteVisibleInInsights(note({ incognito: true })), false);
  assert.equal(isNoteVisibleInInsights(note({ archivedAt: 123 })), false);
  assert.equal(isNoteVisibleInInsights(note({ deletedAt: 123 })), false);
});
