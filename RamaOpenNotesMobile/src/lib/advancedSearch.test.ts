import { test } from "node:test";
import assert from "node:assert/strict";
import { parseAdvancedSearch } from "./advancedSearch.ts";

test("parses compound filters while preserving the remaining text query", () => {
  const result = parseAdvancedSearch("plan in:Work tag:project/client has:image has:file is:locked is:pinned after:2026-10-01 before:2026-12-01");
  assert.equal(result.query, "plan");
  assert.equal(result.folderProvided, true);
  assert.equal(result.folder, "work");
  assert.equal(result.tag, "project/client");
  assert.equal(result.hasImage, true);
  assert.equal(result.hasFile, true);
  assert.equal(result.isLocked, true);
  assert.equal(result.isPinned, true);
  assert.equal(result.afterTs, Date.parse("2026-10-01"));
  assert.equal(result.beforeTs, Date.parse("2026-12-01"));
});

test("in: can explicitly target the unfiled folder", () => {
  const result = parseAdvancedSearch("in:");
  assert.equal(result.hasSearchInput, true);
  assert.equal(result.folderProvided, true);
  assert.equal(result.folder, "");
  assert.equal(result.query, "");
});

test("invalid or incomplete tokens remain searchable as ordinary text", () => {
  const result = parseAdvancedSearch("notes before:not-a-date after:?? tag: has:imagex");
  assert.equal(result.query, "notes before:not-a-date after:?? tag: has:imagex");
  assert.equal(result.beforeTs, undefined);
  assert.equal(result.afterTs, undefined);
  assert.equal(result.tag, undefined);
  assert.equal(result.hasImage, undefined);
});

test("token-only searches are still recognized as searches", () => {
  for (const query of ["has:image", "is:pinned", "in:Work", "tag:work"]) {
    const result = parseAdvancedSearch(query);
    assert.equal(result.hasSearchInput, true);
    assert.equal(result.query, "");
  }
});

test("empty search remains the normal unfiltered home feed", () => {
  assert.deepEqual(parseAdvancedSearch("   "), {
    query: "", hasSearchInput: false, folderProvided: false,
  });
});


test("incognito notes are excluded from text and token-only search candidates", async () => {
  const { filterSearchCandidates } = await import("./advancedSearch.ts");
  const notes = [
    { id: "public", incognito: false },
    { id: "private", incognito: true },
  ];
  assert.deepEqual(filterSearchCandidates(notes, parseAdvancedSearch("has:image")).map((note) => note.id), ["public"]);
  assert.deepEqual(filterSearchCandidates(notes, parseAdvancedSearch("is:pinned")).map((note) => note.id), ["public"]);
  assert.deepEqual(filterSearchCandidates(notes, parseAdvancedSearch("ordinary words")).map((note) => note.id), ["public"]);
  assert.deepEqual(filterSearchCandidates(notes, parseAdvancedSearch("")).map((note) => note.id), ["public", "private"]);
});


test("quoted phrases remain one searchable phrase and do not activate operators", () => {
  const result = parseAdvancedSearch('plan "project update" "has:image" has:audio');
  assert.equal(result.query, "plan project update has:image");
  assert.equal(result.hasImage, undefined);
  assert.equal(result.hasAudio, true);
});

test("media and attachment operators are parsed as token-only searches", () => {
  const result = parseAdvancedSearch("has:audio has:video has:attachment");
  assert.equal(result.query, "");
  assert.equal(result.hasAudio, true);
  assert.equal(result.hasVideo, true);
  assert.equal(result.hasAttachment, true);
  assert.equal(result.hasSearchInput, true);
});

test("an unclosed quote remains ordinary text rather than activating an operator", () => {
  const result = parseAdvancedSearch('"has:image and audio');
  assert.equal(result.hasImage, undefined);
  assert.equal(result.query, "has:image and audio");
});


test("quoted phrases require contiguous word sequences inside one field", async () => {
  const { matchesQuotedPhrases } = await import("./advancedSearch.ts");
  const { parseAdvancedSearch } = await import("./advancedSearch.ts");
  const makeNote = (body: string, patch: Record<string, unknown> = {}) => ({
    id: "n", title: "", body, folder: "", tags: [], color: "", images: [], files: [],
    remindAt: null, locked: false, pinHash: "", pinned: false, createdAt: 1, updatedAt: 1,
    deletedAt: null, archivedAt: null, ...patch,
  });
  const phrases = parseAdvancedSearch('"project update"').quotedPhrases;
  assert.deepEqual(phrases, ["project update"]);
  assert.equal(matchesQuotedPhrases(makeNote("The project update shipped"), phrases), true);
  assert.equal(matchesQuotedPhrases(makeNote("The project big update shipped"), phrases), false);
  assert.equal(matchesQuotedPhrases(makeNote("project here", { tags: ["update"] }), phrases), false);
  assert.equal(matchesQuotedPhrases(makeNote("", { title: "Project update" }), phrases), true);
  assert.equal(matchesQuotedPhrases(makeNote("Project update", { locked: true, title: "Secret" }), phrases), false);
});

test("unclosed quotes do not become exact phrase constraints", () => {
  const result = parseAdvancedSearch('"project update');
  assert.equal(result.quotedPhrases, undefined);
  assert.equal(result.query, "project update");
});

test("quoted search operators remain literal phrases", () => {
  const result = parseAdvancedSearch('"has:image"');
  assert.deepEqual(result.quotedPhrases, ["has:image"]);
  assert.equal(result.hasImage, undefined);
});
