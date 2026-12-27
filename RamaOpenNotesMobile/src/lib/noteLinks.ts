import type { Note } from "./types.ts";
import { isNoteVisibleInInsights } from "./notePrivacy.ts";

function titleKey(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLocaleLowerCase();
}

function visibleNotes(notes: readonly Note[]): Note[] {
  return notes.filter((note) => isNoteVisibleInInsights(note));
}

function titleIndex(notes: readonly Note[]): Map<string, string> {
  const index = new Map<string, string>();
  const ordered = [...visibleNotes(notes)].sort((a, b) =>
    a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  for (const note of ordered) {
    const key = titleKey(note.title);
    if (key && !index.has(key)) index.set(key, note.id);
  }
  return index;
}

/** Extract note links from Markdown [[note name]] syntax. */
export function extractNoteLinks(text: string): string[] {
  if (typeof text !== "string" || !text) return [];
  const links: string[] = [];
  const linkRegex = /\[\[([^\]]+)\]\]/g;
  let match: RegExpExecArray | null;
  while ((match = linkRegex.exec(text)) !== null) {
    const link = match[1].trim();
    if (link) links.push(link);
  }
  return links;
}

/** Render only links to notes visible on public secondary surfaces. */
export function renderNoteLinks(text: string, notes: Note[]): string {
  const index = titleIndex(notes);
  return text.replace(/\[\[([^\]]+)\]\]/g, (match, rawTitle: string) => {
    const noteTitle = rawTitle.trim();
    const noteId = index.get(titleKey(noteTitle));
    if (!noteId) return match;
    const label = noteTitle.replace(/[\\[\]]/gu, "\\$&");
    return \`[\${label}](rama-notes://note/\${encodeURIComponent(noteId)})\`;
  });
}

/** Find backlinks without leaking titles or content from private/archive/trash notes. */
export function findBacklinks(noteId: string, notes: Note[]): Note[] {
  const visible = visibleNotes(notes);
  const target = visible.find((note) => note.id === noteId);
  if (!target) return [];
  const targetTitle = titleKey(target.title);
  if (!targetTitle) return [];
  return visible.filter((note) =>
    note.id !== noteId && extractNoteLinks(note.body).some((link) => titleKey(link) === targetTitle),
  );
}

/** Find notes related by outgoing/incoming links or shared tags in the active public library. */
export function findRelatedNotes(noteId: string, notes: Note[]): Note[] {
  const visible = visibleNotes(notes);
  const target = visible.find((note) => note.id === noteId);
  if (!target) return [];
  const targetTitle = titleKey(target.title);
  const targetLinks = new Set(extractNoteLinks(target.body).map(titleKey));
  const targetTags = new Set(target.tags.map(titleKey));
  return visible.filter((note) => {
    if (note.id === noteId) return false;
    const links = extractNoteLinks(note.body).map(titleKey);
    const relatedByLinks = links.includes(targetTitle) || links.some((link) => targetLinks.has(link));
    const relatedByTags = note.tags.some((tag) => targetTags.has(titleKey(tag)));
    return relatedByLinks || relatedByTags;
  });
}

export interface LinkNode {
  id: string;
  title: string;
  links: string[];
  backlinks: string[];
}

/** Build a deduplicated link graph from active, public notes only. */
export function buildLinkGraph(notes: Note[]): Map<string, LinkNode> {
  const visible = visibleNotes(notes);
  const index = titleIndex(visible);
  const graph = new Map<string, LinkNode>();
  for (const note of visible) graph.set(note.id, { id: note.id, title: note.title, links: [], backlinks: [] });

  for (const note of visible) {
    const node = graph.get(note.id);
    if (!node) continue;
    const uniqueLinks = new Set<string>();
    for (const linkTitle of extractNoteLinks(note.body)) {
      const linkedId = index.get(titleKey(linkTitle));
      if (!linkedId || linkedId === note.id || uniqueLinks.has(linkedId)) continue;
      const linkedNode = graph.get(linkedId);
      if (!linkedNode) continue;
      uniqueLinks.add(linkedId);
      node.links.push(linkedId);
      if (!linkedNode.backlinks.includes(note.id)) linkedNode.backlinks.push(note.id);
    }
  }
  return graph;
}

export function resolveNoteLink(linkTitle: string, notes: Note[]): string | null {
  return titleIndex(notes).get(titleKey(linkTitle)) ?? null;
}

export function countOrphanedNotes(notes: Note[]): number {
  let count = 0;
  for (const node of buildLinkGraph(notes).values()) {
    if (node.links.length === 0 && node.backlinks.length === 0) count += 1;
  }
  return count;
}
