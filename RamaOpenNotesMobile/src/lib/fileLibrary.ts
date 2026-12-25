import type { Note } from "./types.ts";

/**
 * Files is a secondary/shared media surface. Never reveal attachment names or
 * note titles for locked, incognito, archived, or deleted source notes.
 */
export function visibleFileSources(notes: readonly Note[]): Note[] {
  return notes.filter((note) =>
    note.deletedAt == null &&
    note.archivedAt == null &&
    note.locked !== true &&
    note.incognito !== true
  );
}
