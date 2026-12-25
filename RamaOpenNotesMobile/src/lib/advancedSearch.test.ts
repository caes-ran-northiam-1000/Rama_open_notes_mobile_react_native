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
