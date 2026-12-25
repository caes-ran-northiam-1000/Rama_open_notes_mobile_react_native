import type { SavedSearch } from "./types.ts";

export const MAX_SAVED_SEARCHES = 30;
const MAX_ID_LENGTH = 128;
const MAX_NAME_LENGTH = 120;
const MAX_QUERY_LENGTH = 500;
const MAX_FILTER_LENGTH = 300;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Normalize imported and persisted saved searches without discarding valid filter-only views. */
export function normalizeSavedSearches(value: unknown): SavedSearch[] {
  if (!Array.isArray(value)) return [];
  const output: SavedSearch[] = [];
  const ids = new Set<string>();
  const descriptors = new Set<string>();

  for (const item of value.slice(0, MAX_SAVED_SEARCHES * 2)) {
    if (!isRecord(item)) continue;
    if (typeof item.id !== "string" || !item.id.trim() || item.id.length > MAX_ID_LENGTH ||
        /[\u0000-\u001f\u007f]/.test(item.id)) continue;
    if (typeof item.name !== "string" || typeof item.query !== "string") continue;

    const id = item.id.trim();
    const name = item.name.trim();
    const query = item.query.trim();
    if (!name || name.length > MAX_NAME_LENGTH || query.length > MAX_QUERY_LENGTH) continue;

    const folder = typeof item.folder === "string" && item.folder.trim()
      ? item.folder.trim()
      : null;
    const tag = typeof item.tag === "string" && item.tag.trim()
      ? item.tag.trim()
      : null;
    if ((folder !== null && folder.length > MAX_FILTER_LENGTH) ||
        (tag !== null && tag.length > MAX_FILTER_LENGTH)) continue;
    if (!query && folder === null && tag === null) continue;

    const archived = item.archived === true;
    const descriptor = JSON.stringify([
      query.toLocaleLowerCase(),
      folder?.toLocaleLowerCase() ?? null,
      tag?.toLocaleLowerCase() ?? null,
      archived,
    ]);
    if (ids.has(id) || descriptors.has(descriptor)) continue;
    ids.add(id);
    descriptors.add(descriptor);
    output.push({ id, name, query, folder, tag, archived });
    if (output.length >= MAX_SAVED_SEARCHES) break;
  }
  return output;
}
