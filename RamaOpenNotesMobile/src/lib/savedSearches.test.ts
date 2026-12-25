import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeSavedSearches } from "./savedSearches.ts";

test("saved searches preserve valid text and filter-only searches", () => {
  const result = normalizeSavedSearches([
    { id: "one", name: "Urgent", query: " urgent ", folder: null, tag: null, archived: false },
    { id: "two", name: "Work folder", query: "", folder: "Work", tag: null, archived: false },
    { id: "three", name: "Client tag", query: "", folder: null, tag: "Client", archived: true },
  ]);
  assert.deepEqual(result, [
    { id: "one", name: "Urgent", query: "urgent", folder: null, tag: null, archived: false },
    { id: "two", name: "Work folder", query: "", folder: "Work", tag: null, archived: false },
    { id: "three", name: "Client tag", query: "", folder: null, tag: "Client", archived: true },
  ]);
});

test("malformed, empty and duplicate saved searches are rejected", () => {
  const result = normalizeSavedSearches([
    { id: "same", name: "Search", query: "alpha", folder: null, tag: null, archived: false },
    { id: "same", name: "Different ID", query: "beta", folder: null, tag: null, archived: false },
    { id: "other", name: "Duplicate descriptor", query: "ALPHA", folder: null, tag: null, archived: false },
    { id: "empty", name: "Empty", query: "", folder: null, tag: null, archived: false },
    { id: "bad", name: "", query: "alpha", folder: null, tag: null, archived: false },
    null,
  ]);
  assert.deepEqual(result.map((item) => item.id), ["same"]);
});

test("saved-search count, text and filter sizes are bounded", () => {
  const tooMany = Array.from({ length: 40 }, (_, index) => ({
    id: "search-" + index, name: "Search " + index, query: "term-" + index,
    folder: null, tag: null, archived: false,
  }));
  assert.equal(normalizeSavedSearches(tooMany).length, 30);
  assert.deepEqual(normalizeSavedSearches([{ id: "large", name: "Large", query: "x".repeat(501), folder: null, tag: null, archived: false }]), []);
  assert.deepEqual(normalizeSavedSearches([{ id: "large-folder", name: "Large", query: "", folder: "x".repeat(301), tag: null, archived: false }]), []);
});
