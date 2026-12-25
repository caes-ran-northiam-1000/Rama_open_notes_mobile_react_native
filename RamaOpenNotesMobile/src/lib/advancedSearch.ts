export interface AdvancedSearchFilters {
  query: string;
  hasSearchInput: boolean;
  folderProvided: boolean;
  folder?: string;
  tag?: string;
  hasImage?: boolean;
  hasFile?: boolean;
  isLocked?: boolean;
  isPinned?: boolean;
  beforeTs?: number;
  afterTs?: number;
}

/**
 * Parse token filters from a search string. Invalid/empty tokens remain in
 * normal text so a typo never silently broadens or empties the result set.
 */
export function parseAdvancedSearch(value: string): AdvancedSearchFilters {
  const raw = typeof value === "string" ? value.trim().toLocaleLowerCase() : "";
  const result: AdvancedSearchFilters = {
    query: "",
    hasSearchInput: raw.length > 0,
    folderProvided: false,
  };
  const rest: string[] = [];
  for (const token of raw ? raw.split(/\s+/u) : []) {
    if (token.startsWith("in:")) {
      result.folder = token.slice(3);
      result.folderProvided = true;
    } else if (token.startsWith("tag:") && token.length > 4) {
      result.tag = token.slice(4);
    } else if (token === "has:image") {
      result.hasImage = true;
    } else if (token === "has:file") {
      result.hasFile = true;
    } else if (token === "is:locked") {
      result.isLocked = true;
    } else if (token === "is:pinned") {
      result.isPinned = true;
    } else if (token.startsWith("before:")) {
      const timestamp = Date.parse(token.slice(7));
      if (Number.isFinite(timestamp)) result.beforeTs = timestamp;
      else rest.push(token);
    } else if (token.startsWith("after:")) {
      const timestamp = Date.parse(token.slice(6));
      if (Number.isFinite(timestamp)) result.afterTs = timestamp;
      else rest.push(token);
    } else {
      rest.push(token);
    }
  }
  result.query = rest.join(" ");
  return result;
}


/** Apply the search privacy boundary to text and token-only queries alike. */
export function filterSearchCandidates<T extends { incognito?: boolean }>(
  notes: readonly T[],
  filters: AdvancedSearchFilters,
): T[] {
  return filters.hasSearchInput
    ? notes.filter((note) => note.incognito !== true)
    : [...notes];
}
