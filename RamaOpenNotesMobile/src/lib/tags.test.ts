import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeTags, renameTagTree, removeTagTree } from "./tags.ts";

test("tag rename cascades through child paths and deduplicates destination collisions", () => {
  const result = renameTagTree(
    ["project", "project/client", "project/client/brief", "work/client", "other"],
    "project",
    "work",
  );
  assert.deepEqual(result, ["work", "work/client", "work/client/brief", "other"]);
});

test("tag rename canonicalizes the new name and leaves unrelated prefixes unchanged", () => {
  assert.deepEqual(renameTagTree(["art", "article", "art/design"], "art", "My Work"), [
    "my-work", "article", "my-work/design",
  ]);
});

test("tag delete removes the selected tag subtree but not similarly named tags", () => {
  assert.deepEqual(removeTagTree(
    ["project", "project/client", "projectile", "work/client", "other"],
    "project",
  ), ["projectile", "work/client", "other"]);
});

test("invalid or identical rename and empty delete are safe no-ops", () => {
  assert.deepEqual(renameTagTree(["work", "work/client"], "work", "work"), ["work", "work/client"]);
  assert.deepEqual(renameTagTree(["work"], "work", "   "), ["work"]);
  assert.deepEqual(removeTagTree(["work"], ""), ["work"]);
});
