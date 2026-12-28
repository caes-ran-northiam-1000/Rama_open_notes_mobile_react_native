import test from "node:test";
import assert from "node:assert/strict";
import { canonicalizeTag, normalizeTags } from "./tags.ts";
import { isSafeImageUrl, isSafeLinkUrl } from "./safeUrl.ts";

test("tags are canonicalized and deduplicated", () => {
  assert.equal(canonicalizeTag("  Deep Work  "), "deep-work");
  assert.deepEqual(normalizeTags([" Work ", "work", "Two  Words", "", "a", "b", "c", "d", "e", "f", "g", "h", "i", "j"]), ["work", "two-words", "a", "b", "c", "d", "e", "f", "g", "h"]);
});

test("image sources allow embedded and local assets without script schemes", () => {
  assert.equal(isSafeImageUrl("data:image/png;base64,AAAA"), true);
  assert.equal(isSafeImageUrl("file:///tmp/a.png"), true);
  assert.equal(isSafeImageUrl("https://example.com/a.png"), true);
  assert.equal(isSafeImageUrl("data:text/html;base64,AAAA"), false);
  assert.equal(isSafeImageUrl("javascript:alert(1)"), false);
});

test("only explicit web and contact link schemes are safe", () => {
  for (const url of ["https://example.com", "http://example.com", "mailto:a@example.com", "tel:+123"]) assert.equal(isSafeLinkUrl(url), true, url);
  for (const url of ["javascript:alert(1)", "data:text/html,x", "file:///tmp/a", "//example.com", "relative/path", ""]) assert.equal(isSafeLinkUrl(url), false, url);
});
