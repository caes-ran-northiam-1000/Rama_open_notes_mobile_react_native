import type { Folder } from "./types.ts";

export const MAX_FOLDER_NAME_LENGTH = 64;

export interface FolderTreeNode extends Folder {
  children: FolderTreeNode[];
}

export function normalizeFolderName(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/gu, " ");
}

function folderNameKey(value: string): string {
  return normalizeFolderName(value).toLocaleLowerCase();
}

/** User-facing validation shared by the create/rename forms and the store boundary. */
export function validateFolderName(
  value: unknown,
  folders: readonly Folder[],
  parent: string | null = null,
  currentName?: string,
): string | null {
  if (typeof value !== "string") return "Enter a folder name.";
  const clean = normalizeFolderName(value);
  if (!clean) return "Enter a folder name.";
  if (clean.length > MAX_FOLDER_NAME_LENGTH) {
    return `Folder names must be ${MAX_FOLDER_NAME_LENGTH} characters or fewer.`;
  }
  if (/[\u0000-\u001f\u007f]/u.test(clean) || /[\\/\\\\]/u.test(clean)) {
    return "Folder names cannot contain slashes or control characters.";
  }
  if (parent !== null && !folders.some((folder) => folder.name === parent && folder.name !== currentName)) {
    return "Choose an existing parent folder.";
  }
  const key = folderNameKey(clean);
  if (folders.some((folder) => folder.name !== currentName && folderNameKey(folder.name) === key)) {
    return "A folder with this name already exists.";
  }
  return null;
}

export function validateFolderMove(
  name: string,
  parent: string | null,
  folders: readonly Folder[],
): string | null {
  if (!folders.some((folder) => folder.name === name)) return "This folder no longer exists.";
  if (parent === null) return null;
  if (!folders.some((folder) => folder.name === parent)) return "Choose an existing parent folder.";

  const visited = new Set<string>();
  let current: string | null = parent;
  while (current !== null) {
    if (current === name) return "A folder cannot be moved inside itself or one of its subfolders.";
    if (visited.has(current)) return "This folder hierarchy contains a cycle.";
    visited.add(current);
    current = folders.find((folder) => folder.name === current)?.parent ?? null;
  }
  return null;
}

/** Build the tree iteratively; missing parents and cycles cannot recurse forever. */
export function buildFolderTree(folders: readonly Folder[]): FolderTreeNode[] {
  const unique: Folder[] = [];
  const keys = new Set<string>();
  for (const folder of folders) {
    if (!folder || typeof folder.name !== "string" || !folder.name.trim()) continue;
    const key = folderNameKey(folder.name);
    if (keys.has(key)) continue;
    keys.add(key);
    unique.push(folder);
  }

  const byName = new Map(unique.map((folder) => [folder.name, folder]));
  const children = new Map<string, Folder[]>();
  const roots: Folder[] = [];
  for (const folder of unique) {
    const parent = folder.parent;
    if (!parent || parent === folder.name || !byName.has(parent)) {
      roots.push(folder);
      continue;
    }
    const siblings = children.get(parent) ?? [];
    siblings.push(folder);
    children.set(parent, siblings);
  }

  const visited = new Set<string>();
  const result: FolderTreeNode[] = [];
  const appendTree = (root: Folder): void => {
    if (visited.has(root.name)) return;
    const rootNode: FolderTreeNode = { ...root, children: [] };
    visited.add(root.name);
    result.push(rootNode);
    const stack: { folder: Folder; node: FolderTreeNode }[] = [{ folder: root, node: rootNode }];
    while (stack.length) {
      const current = stack.pop()!;
      for (const child of children.get(current.folder.name) ?? []) {
        if (visited.has(child.name)) continue;
        visited.add(child.name);
        const childNode: FolderTreeNode = { ...child, children: [] };
        current.node.children.push(childNode);
        stack.push({ folder: child, node: childNode });
      }
    }
  };

  for (const root of roots) appendTree(root);
  // Any component still unseen is a cycle. Its first edge is safely severed.
  for (const folder of unique) appendTree(folder);
  return result;
}
