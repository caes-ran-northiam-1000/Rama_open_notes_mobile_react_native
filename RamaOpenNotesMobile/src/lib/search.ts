import type { Note } from "./types.ts";

export type SearchMatchKind =
  | "title-exact"
  | "title-prefix"
  | "title-token"
  | "tag-exact"
  | "folder-exact"
  | "body-phrase"
  | "body-token";

export type SearchSort =
  | "relevance"
  | "updated"
  | "created"
  | "title"
  | "folder"
  | "manual";

export type TagMatchMode = "all" | "any";

/** Inclusive epoch-millisecond boundaries. Omit either side for an open range. */
export interface DateRange {
  from?: number;
  to?: number;
}

export interface SearchOptions {
  /** Archived notes remain hidden unless this is explicitly true. */
  includeArchived?: boolean;
  /** Exact folder match after case/punctuation normalization; "" means unfiled. */
  folder?: string;
  /** Exact tag matches. An empty array applies no tag filter. */
  tags?: readonly string[];
  tagMatch?: TagMatchMode;
  pinned?: boolean;
  locked?: boolean;
  /** Exact palette key; "" selects uncolored notes. */
  color?: string;
  createdAt?: DateRange;
  updatedAt?: DateRange;
  /** Defaults to relevance. */
  sortBy?: SearchSort;
  /** Defaults to true for title/folder and false otherwise. Relevance ignores this; manual preserves input order. */
  sortAsc?: boolean;
  /** Pinned notes precede all other notes, including higher-ranked matches. */
  pinnedFirst?: boolean;
}

export interface SearchResult {
  note: Note;
  /** Higher is better; 7 (exact title) through 1 (body token), or 0 for no query. */
  score: number;
  match: SearchMatchKind | null;
}

const MATCH_SCORES: Record<SearchMatchKind, number> = {
  "title-exact": 7,
  "title-prefix": 6,
  "title-token": 5,
  "tag-exact": 4,
  "folder-exact": 3,
  "body-phrase": 2,
  "body-token": 1,
};

interface PreparedQuery {
  phrase: string;
  paddedPhrase: string;
  tokens: string[];
}

interface PreparedFilters {
  folder?: string;
  tags: string[];
  tagMatch: TagMatchMode;
}

interface Candidate extends SearchResult {
  index: number;
  titleKey: string;
  folderKey: string;
}

interface SortConfig {
  by: SearchSort;
  ascending: boolean;
  pinnedFirst: boolean;
}

/**
 * Splits text into case-insensitive Unicode alphanumeric tokens. Punctuation and
 * whitespace are separators; repeated tokens are preserved in first-seen order.
 */
export function tokenize(value: string): string[] {
  if (typeof value !== "string" || value.length === 0) return [];
  const normalized = value.normalize("NFKC").toLowerCase();
  return normalized.match(/[\p{L}\p{N}]+/gu) ?? [];
}

function canonicalPhrase(value: string): string {
  return tokenize(value).join(" ");
}

function prepareQuery(query: string): PreparedQuery | null {
  const rawTokens = tokenize(query);
  if (rawTokens.length === 0) return null;
  const phrase = rawTokens.join(" ");
  return {
    phrase,
    paddedPhrase: ` ${phrase} `,
    tokens: [...new Set(rawTokens)],
  };
}

function prepareFilters(options: SearchOptions): PreparedFilters {
  const tags = [...new Set((options.tags ?? []).map(canonicalPhrase).filter(Boolean))];
  return {
    folder: options.folder === undefined ? undefined : canonicalPhrase(options.folder),
    tags,
    tagMatch: options.tagMatch === "any" ? "any" : "all",
  };
}

function inDateRange(value: number, range: DateRange | undefined): boolean {
  if (!range) return true;
  return (range.from === undefined || value >= range.from) &&
    (range.to === undefined || value <= range.to);
}

function matchesFilters(
  note: Note,
  options: SearchOptions,
  filters: PreparedFilters,
): boolean {
  // Trash and incognito are always private, even when archives are requested.
  if (note.deletedAt !== null && note.deletedAt !== undefined) return false;
  if (note.incognito) return false;
  if (!options.includeArchived && note.archivedAt !== null && note.archivedAt !== undefined) {
    return false;
  }
  if (filters.folder !== undefined && canonicalPhrase(note.folder) !== filters.folder) {
    return false;
  }
  if (filters.tags.length > 0) {
    const noteTags = new Set(note.tags.map(canonicalPhrase).filter(Boolean));
    const matches = filters.tagMatch === "any"
      ? filters.tags.some((tag) => noteTags.has(tag))
      : filters.tags.every((tag) => noteTags.has(tag));
    if (!matches) return false;
  }
  if (options.pinned !== undefined && note.pinned !== options.pinned) return false;
  if (options.locked !== undefined && note.locked !== options.locked) return false;
  if (options.color !== undefined && note.color !== options.color) return false;
  if (!inDateRange(note.createdAt, options.createdAt)) return false;
  if (!inDateRange(note.updatedAt, options.updatedAt)) return false;
  return true;
}

function matchNote(
  note: Note,
  query: PreparedQuery,
  titleKey: string,
  folderKey: string,
): SearchMatchKind | null {
  if (titleKey === query.phrase) return "title-exact";
  if (titleKey.startsWith(query.phrase)) return "title-prefix";

  const titleTokens = new Set(titleKey ? titleKey.split(" ") : []);
  // Locked notes expose only title matches, never body/tag/folder matches.
  if (note.locked) {
    return query.tokens.every((token) => titleTokens.has(token)) ? "title-token" : null;
  }

  const tagPhrases = note.tags.map(canonicalPhrase);
  const bodyTokens = tokenize(note.body);
  const bodyTokenSet = new Set(bodyTokens);
  const exactTag = tagPhrases.includes(query.phrase);
  const exactFolder = folderKey === query.phrase;

  // Metadata matches are exact phrases. Otherwise every distinct query term
  // must occur in the title or body; terms may be split across those fields.
  const covered = exactTag || exactFolder || query.tokens.every((token) =>
    titleTokens.has(token) || bodyTokenSet.has(token),
  );
  if (!covered) return null;

  if (query.tokens.some((token) => titleTokens.has(token))) return "title-token";
  if (exactTag) return "tag-exact";
  if (exactFolder) return "folder-exact";

  // Padding enforces token boundaries and keeps phrase checks linear in body size.
  const bodyPhrase = bodyTokens.length > 0 ? ` ${bodyTokens.join(" ")} ` : "";
  if (bodyPhrase.includes(query.paddedPhrase)) return "body-phrase";
  if (query.tokens.some((token) => bodyTokenSet.has(token))) return "body-token";
  return null;
}

function compareNumbers(a: number, b: number): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareCandidates(a: Candidate, b: Candidate, sort: SortConfig): number {
  if (sort.pinnedFirst && a.note.pinned !== b.note.pinned) {
    return a.note.pinned ? -1 : 1;
  }

  let primary: number;
  switch (sort.by) {
    case "relevance":
      primary = compareNumbers(a.score, b.score);
      break;
    case "created":
      primary = compareNumbers(a.note.createdAt, b.note.createdAt);
      break;
    case "title":
      primary = compareText(a.titleKey, b.titleKey);
      break;
    case "folder":
      primary = compareText(a.folderKey, b.folderKey);
      break;
    case "manual":
      return compareNumbers(a.index, b.index);
    default:
      primary = compareNumbers(a.note.updatedAt, b.note.updatedAt);
  }

  if (primary !== 0) {
    if (sort.by === "relevance") return -primary;
    return sort.ascending ? primary : -primary;
  }

  // Recency breaks relevance/explicit-sort ties; input order is the final,
  // deterministic tiebreaker rather than relying on engine sort stability.
  const recency = compareNumbers(b.note.updatedAt, a.note.updatedAt);
  return recency !== 0 ? recency : compareNumbers(a.index, b.index);
}

/**
 * Filters and ranks notes without mutating the input. Text matching ignores
 * case and punctuation and requires all distinct query terms. Results default
 * to relevance, then newest updatedAt, then original library order.
 */
export function searchNotes(
  notes: readonly Note[],
  query: string = "",
  options: SearchOptions = {},
): SearchResult[] {
  const preparedQuery = prepareQuery(query);
  const filters = prepareFilters(options);
  const sortBy = options.sortBy ?? "relevance";
  const sort: SortConfig = {
    by: sortBy,
    ascending: options.sortAsc ?? (sortBy === "title" || sortBy === "folder"),
    pinnedFirst: options.pinnedFirst === true,
  };
  const candidates: Candidate[] = [];

  for (let index = 0; index < notes.length; index += 1) {
    const note = notes[index];
    if (!matchesFilters(note, options, filters)) continue;

    const needsText = preparedQuery !== null;
    const titleKey = needsText || sortBy === "title" ? canonicalPhrase(note.title) : "";
    const folderKey = needsText || sortBy === "folder" ? canonicalPhrase(note.folder) : "";
    const match = preparedQuery
      ? matchNote(note, preparedQuery, titleKey, folderKey)
      : null;
    if (preparedQuery && match === null) continue;

    candidates.push({
      note,
      index,
      titleKey,
      folderKey,
      score: match === null ? 0 : MATCH_SCORES[match],
      match,
    });
  }

  candidates.sort((a, b) => compareCandidates(a, b, sort));
  return candidates.map(({ note, score, match }) => ({ note, score, match }));
}
