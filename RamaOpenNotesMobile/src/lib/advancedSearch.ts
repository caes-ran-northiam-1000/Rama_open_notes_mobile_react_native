export interface AdvancedSearchFilters {
  query: string;
  hasSearchInput: boolean;
  folderProvided: boolean;
  folder?: string;
  tag?: string;
  hasImage?: boolean;
  hasFile?: boolean;
  hasAudio?: boolean;
  hasVideo?: boolean;
  hasAttachment?: boolean;
  isLocked?: boolean;
  isPinned?: boolean;
  beforeTs?: number;
  afterTs?: number;
}

interface SearchToken {
  value: string;
  quoted: boolean;
}

/** Split on whitespace while keeping quoted phrases as one searchable term. */
function tokenizeSearch(value: string): SearchToken[] {
  const tokens: SearchToken[] = [];
  let current = "";
  let quoted = false;
  let quoteOpen = false;
  const flush = () => {
    if (current) tokens.push({ value: current, quoted });
    current = "";
    quoted = false;
  };

  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];
    if (quoteOpen && character === "\\" && index + 1 < value.length) {
      current += value[index + 1];
      index += 1;
    } else if (character === '"') {
      quoteOpen = !quoteOpen;
      quoted = true;
    } else if (!quoteOpen && /\s/u.test(character)) {
      flush();
    } else {
      current += character;
    }
  }
  // Unclosed quotes stay ordinary text and cannot accidentally activate filters.
  if (current) tokens.push({ value: current, quoted: quoted || quoteOpen });
  return tokens;
}

/** Parse filter operators; invalid tokens remain part of the text query. */
export function parseAdvancedSearch(value: string): AdvancedSearchFilters {
  const raw = typeof value === "string" ? value.trim() : "";
  const result: AdvancedSearchFilters = {
    query: "",
    hasSearchInput: raw.length > 0,
    folderProvided: false,
  };
  const rest: string[] = [];

  for (const part of tokenizeSearch(raw)) {
    const token = part.value.toLocaleLowerCase();
    if (!part.quoted && token.startsWith("in:")) {
      result.folder = token.slice(3);
      result.folderProvided = true;
    } else if (!part.quoted && token.startsWith("tag:") && token.length > 4) {
      result.tag = token.slice(4);
    } else if (!part.quoted && token === "has:image") {
      result.hasImage = true;
    } else if (!part.quoted && token === "has:file") {
      result.hasFile = true;
    } else if (!part.quoted && token === "has:audio") {
      result.hasAudio = true;
    } else if (!part.quoted && token === "has:video") {
      result.hasVideo = true;
    } else if (!part.quoted && token === "has:attachment") {
      result.hasAttachment = true;
    } else if (!part.quoted && token === "is:locked") {
      result.isLocked = true;
    } else if (!part.quoted && token === "is:pinned") {
      result.isPinned = true;
    } else if (!part.quoted && token.startsWith("before:")) {
      const timestamp = Date.parse(token.slice(7));
      if (Number.isFinite(timestamp)) result.beforeTs = timestamp;
      else rest.push(part.value);
    } else if (!part.quoted && token.startsWith("after:")) {
      const timestamp = Date.parse(token.slice(6));
      if (Number.isFinite(timestamp)) result.afterTs = timestamp;
      else rest.push(part.value);
    } else {
      rest.push(part.value);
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
