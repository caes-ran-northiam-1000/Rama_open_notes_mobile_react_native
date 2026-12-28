import { test } from "node:test";
import assert from "node:assert/strict";
import { buildFolderTree, normalizeFolderName, validateFolderMove, validateFolderName } from "./folderModel.ts";
import type { Folder } from "./types.ts";

function folder(name: string, parent: string | null = null): Folder {
  return { name, parent, createdAt: 1, color: "", icon: "" };
}

test("folder names normalize whitespace and reject global case-insensitive collisions", () => {
  const folders = [folder("Work"), folder("Personal")];
  assert.equal(normalizeFolderName("  Project   Notes "), "Project Notes");
  assert.equal(validateFolderName(" work ", folders), "A folder with this name already exists.");
  assert.equal(validateFolderName("New Folder", folders), null);
});

test("folder validation rejects empty, oversized, unsafe, and missing-parent values", () => {
  const folders = [folder("Work")];
  assert.match(validateFolderName("   ", folders) ?? "", /Enter/);
  assert.match(validateFolderName("x".repeat(65), folders) ?? "", /64/);
  assert.match(validateFolderName("Bad/Name", folders) ?? "", /slashes/);
  assert.match(validateFolderName("Child", folders, "Missing") ?? "", /parent/);
});

test("folder rename permits its own existing name but prevents collisions", () => {
  const folders = [folder("Work"), folder("Personal")];
  assert.equal(validateFolderName("work", folders, null, "Work"), null);
  assert.match(validateFolderName("personal", folders, null, "Work") ?? "", /already exists/);
});

test("folder moves allow roots and ancestors but reject descendants", () => {
  const folders = [folder("Work"), folder("Projects", "Work"), folder("Drafts", "Projects"), folder("Personal")];
  assert.equal(validateFolderMove("Projects", "Work", folders), null);
  assert.equal(validateFolderMove("Projects", null, folders), null);
  assert.match(validateFolderMove("Work", "Drafts", folders) ?? "", /itself or one of its subfolders/);
  assert.match(validateFolderMove("Work", "Missing", folders) ?? "", /existing parent/);
});

test("folder tree safely represents cycles and broken parent references", () => {
  const folders = [folder("Root"), folder("Child", "Root"), folder("Cycle A", "Cycle B"), folder("Cycle B", "Cycle A"), folder("Orphan", "Missing")];
  const tree = buildFolderTree(folders);
  const collect = (nodes: typeof tree): string[] => nodes.flatMap((node) => [node.name, ...collect(node.children)]);
  assert.deepEqual(collect(tree).sort(), ["Child", "Cycle A", "Cycle B", "Orphan", "Root"].sort());
  assert.equal(tree.find((node) => node.name === "Root")?.children[0]?.name, "Child");
  assert.ok(tree.some((node) => node.name === "Orphan"));
  assert.ok(tree.some((node) => node.name === "Cycle A" || node.name === "Cycle B"));
});

test("duplicate legacy folders are represented only once", () => {
  const tree = buildFolderTree([folder("Work"), folder("work"), folder("Child", "Work")]);
  assert.equal(tree.length, 1);
  assert.equal(tree[0].children.length, 1);
});
