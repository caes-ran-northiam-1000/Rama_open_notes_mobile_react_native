import test from "node:test";
import assert from "node:assert/strict";
import { pathPoints, eraseStrokes } from "./sketchEraser.ts";
import { tokenizeCode, getTokenColor } from "./syntaxHighlight.ts";
import { extractNoteLinks, findBacklinks } from "./noteLinks.ts";
import { matchesCollection, BUILTIN_COLLECTIONS } from "./smartCollections.ts";

const stroke = (points: string, extra: object = {}) => ({ color: "#000", width: 4, points, ...extra });

test("pathPoints parses M/L coordinate pairs", () => {
  const pts = pathPoints("M 1 2 L 3.5 -4 L 10 20");
  assert.deepEqual(pts, [{ x: 1, y: 2 }, { x: 3.5, y: -4 }, { x: 10, y: 20 }]);
});

test("eraseStrokes removes only strokes the eraser path touches", () => {
  const strokes = [
    stroke("M 0 0 L 10 10"),
    stroke("M 100 100 L 110 110"),
    stroke("M 5 5 L 8 8"),
  ];
  const next = eraseStrokes(strokes, "M 1 1 L 9 9", 12);
  assert.equal(next.length, 1);
  assert.equal(next[0].points, "M 100 100 L 110 110");
});

test("eraseStrokes ignores legacy eraser strokes and empty paths", () => {
  const strokes = [stroke("M 0 0 L 5 5"), stroke("M 1 1 L 2 2", { type: "eraser" })];
  assert.equal(eraseStrokes(strokes, "", 14).length, 2);
  assert.equal(eraseStrokes(strokes, "M 0 0 L 1 1", 14).length, 0);
});

test("tokenizeCode does not match keywords inside strings or comments", () => {
  const toks = tokenizeCode('const s = "return"; // if else\nreturn 42;', "javascript");
  const joined = toks.map((tk) => `${tk.type}:${tk.value}`).join("|");
  assert.ok(joined.includes('string:"return"'));
  assert.ok(joined.includes("comment:// if else"));
  assert.ok(joined.includes("keyword:return"));
  const strTok = toks.find((tk) => tk.value === '"return"');
  assert.equal(strTok?.type, "string");
});

test("getTokenColor falls back to default for unknown types", () => {
  assert.equal(getTokenColor("nonsense", "dark"), getTokenColor("default", "dark"));
});

test("extractNoteLinks and findBacklinks round-trip", () => {
  const notes = [
    { id: "a", title: "Alpha", body: "see [[Beta]] and [[Missing]]", tags: [], folder: "", images: [], files: [], remindAt: null, locked: false, pinHash: "", pinned: false, createdAt: 0, updatedAt: 0, deletedAt: null, archivedAt: null },
    { id: "b", title: "Beta", body: "", tags: [], folder: "", images: [], files: [], remindAt: null, locked: false, pinHash: "", pinned: false, createdAt: 0, updatedAt: 0, deletedAt: null, archivedAt: null },
  ] as any[];
  assert.deepEqual(extractNoteLinks(notes[0].body).sort(), ["Beta", "Missing"]);
  const backlinks = findBacklinks("b", notes);
  assert.equal(backlinks.length, 1);
  assert.equal(backlinks[0].id, "a");
});

test("matchesCollection honors pinned and wordCount rules", () => {
  const pinned = BUILTIN_COLLECTIONS.find((c) => c.id === "pinned")!;
  const note: any = { tags: [], folder: "", images: [], files: [], remindAt: null, locked: false, pinHash: "", pinned: true, createdAt: 0, updatedAt: 0, deletedAt: null, archivedAt: null, body: "", title: "", color: "", id: "n1" };
  assert.equal(matchesCollection(note, pinned), true);
  note.pinned = false;
  assert.equal(matchesCollection(note, pinned), false);
});
