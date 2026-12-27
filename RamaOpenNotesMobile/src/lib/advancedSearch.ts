import type { Note } from "./types.ts";
import { tokenize } from "./search.ts";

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
  quotedPhrases?: string[];
}

interface SearchToken {
  value: string;
  quoted: boolean;
  exactPhrase: boolean;
}

/** Split on whitespace while keeping quoted phrases as one searchable term. */
function tokenizeSearch(value: string): SearchToken[] {
  const tokens: SearchToken[] = [];
  let current = "";
  let quoteOpen = false;
  let sawQuote = false;
  let outsideQuoteContent = false;
  const flush = () => {
    if (current) tokens.push({
      value: current,
      quoted: sawQuote,
      exactPhrase: sawQuote && !quoteOpen && !outsideQuoteContent,
    });
    current = "";
    quoteOpen = false;
    sawQuote = false;
    outsideQuoteContent = false;
  };

  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];
    if (quoteOpen && character === "\\" && index + 1 < value.length) {
      current += value[index + 1];
      index += 1;
    } else if (character === '"') {
      quoteOpen = !quoteOpen;
      sawQuote = true;
    } else if (!quoteOpen && /\s/u.test(character)) {
      flush();
    } else {
      current += character;
      if (!quoteOpen) outsideQuoteContent = true;
    }
  }
  // An unmatched quote is ordinary text, never an exact-phrase constraint.
  if (current) tokens.push({
    value: current,
    quoted: sawQuote || quoteOpen,
    exactPhrase: sawQuote && !quoteOpen && !outsideQuoteContent,
  });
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
  const quotedPhrases: string[] = [];

  for (const part of tokenizeSearch(raw)) {
    const token = part.value.toLocaleLowerCase();
    if (part.exactPhrase && tokenize(part.value).length > 0) quotedPhrases.push(part.value);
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
  if (quotedPhrases.length) result.quotedPhrases = quotedPhrases;
  return result;
}

function hasContiguousTokens(value: string, phrase: string): boolean {
  const haystack = tokenize(value);
  const needle = tokenize(phrase);
  if (!needle.length || needle.length > haystack.length) return false;
  outer: for (let start = 0; start <= haystack.length - needle.length; start += 1) {
    for (let offset = 0; offset < needle.length; offset += 1) {
      if (haystack[start + offset] !== needle[offset]) continue outer;
    }
    return true;
  }
  return false;
}

/** Every quoted phrase must occur contiguously in one searchable field. */
export function matchesQuotedPhrases(note: Note, phrases?: readonly string[]): boolean {
  if (!phrases?.length) return true;
  const fields = note.locked
    ? [note.title]
    : [note.title, note.body, note.folder, ...note.tags];
  return phrases.every((phrase) => fields.some((field) => hasContiguousTokens(field, phrase)));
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
