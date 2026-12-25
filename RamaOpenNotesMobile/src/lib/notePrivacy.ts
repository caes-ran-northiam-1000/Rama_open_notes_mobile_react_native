import type { Note } from "./types";

type PrivacyFields = Pick<Note, "locked" | "incognito">;

/** Treat both PIN-locked and incognito notes as private on secondary surfaces. */
export function isPrivateNote(note: PrivacyFields): boolean {
  return note.locked === true || note.incognito === true;
}

/** A title safe to show in public lists and media indexes. */
export function noteTitleForPublicSurface(note: Pick<Note, "locked" | "incognito" | "title">): string {
  if (isPrivateNote(note)) return "Private note";
  return note.title.trim() || "Untitled";
}

/** Never expose note content in a public surface while the note is private. */
export function notePreviewForPublicSurface(note: Pick<Note, "locked" | "incognito" | "body">): string {
  return isPrivateNote(note) ? "Restore this note to view its contents." : note.body;
}

/** Folder names may themselves reveal private information. */
export function noteFolderForPublicSurface(note: Pick<Note, "locked" | "incognito" | "folder">): string {
  return isPrivateNote(note) ? "" : note.folder;
}

/** Secondary aggregates must never reveal activity from private, archived, or trashed notes. */
export function isNoteVisibleInInsights(
  note: Pick<Note, "locked" | "incognito" | "deletedAt" | "archivedAt">,
): boolean {
  return note.deletedAt == null && note.archivedAt == null && !isPrivateNote(note);
}

/** Audio indexes must not surface private or trashed note attachments. */
export function isNoteVisibleInAudioLibrary(note: Pick<Note, "locked" | "incognito" | "deletedAt" | "archivedAt">): boolean {
  return isNoteVisibleInInsights(note);
}


/** Preserve incognito visibility when a note is explicitly duplicated. */
export function duplicateNotePrivacy(
  note: Pick<Note, "incognito">,
): Pick<Note, "incognito"> {
  return { incognito: note.incognito === true };
}
