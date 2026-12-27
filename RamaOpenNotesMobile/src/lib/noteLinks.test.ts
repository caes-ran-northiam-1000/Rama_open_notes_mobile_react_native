import { test } from "node:test";
import assert from "node:assert/strict";
import { buildLinkGraph, findBacklinks, findRelatedNotes, renderNoteLinks, resolveNoteLink } from "./noteLinks.ts";
import type { Note } from "./types.ts";

function note(id: string, title: string, body = "", patch: Partial<Note> = {}): Note {
  return {
    id, title, body, folder: "", tags: [], color: "", images: [], files: [], remindAt: null,
    locked: false, pinHash: "", pinned: false, createdAt: 1, updatedAt: 1,
    deletedAt: null, archivedAt: null, ...patch,
  };
}

test("wikilink resolution normalizes Unicode, spacing, and duplicate titles deterministically", () => {
  const first = note("first", "Café Notes", "", { createdAt: 1 });
  const second = note("second", "Cafe\u0301   Notes", "", { createdAt: 2 });
  assert.equal(resolveNoteLink(" CAFÉ notes ", [second, first]), "first");
});

test("private, archived, and trashed notes do not leak through link graph surfaces", () => {
  const publicTarget = note("target", "Public");
  const source = note("source", "Source", "See [[Public]] and [[Secret]]");
  const locked = note("secret", "Secret", "", { locked: true });
  const incognito = note("incognito", "Incognito", "", { incognito: true });
  const archived = note("archived", "Archived", "", { archivedAt: 12 });
  const trashed = note("trashed", "Trashed", "", { deletedAt: 12 });
  const graph = buildLinkGraph([source, publicTarget, locked, incognito, archived, trashed]);
  assert.deepEqual([...graph.keys()].sort(), ["source", "target"]);
  assert.deepEqual(graph.get("source")?.links, ["target"]);
  assert.deepEqual(findBacklinks("secret", [source, locked]), []);
  assert.deepEqual(findBacklinks("target", [source, publicTarget, incognito]).map((item) => item.id), ["source"]);
});

test("graph edges are deduplicated and related-note lookup is privacy-safe", () => {
  const a = note("a", "Alpha", "[[Beta]] [[ beta ]]");
  const b = note("b", "Beta", "", { tags: ["shared"] });
  const hidden = note("hidden", "Gamma", "", { tags: ["shared"], incognito: true });
  const graph = buildLinkGraph([a, b, hidden]);
  assert.deepEqual(graph.get("a")?.links, ["b"]);
  assert.deepEqual(graph.get("b")?.backlinks, ["a"]);
  assert.deepEqual(findRelatedNotes("b", [a, b, hidden]).map((item) => item.id), ["a"]);
});

test("rendered link labels are escaped and note IDs are URI-encoded", () => {
  const target = note("note/id with space", "A [Guide");
  assert.equal(renderNoteLinks("Read [[A [Guide]]", [target]), "Read [A \\[Guide](rama-notes://note/note%2Fid%20with%20space)");
});
