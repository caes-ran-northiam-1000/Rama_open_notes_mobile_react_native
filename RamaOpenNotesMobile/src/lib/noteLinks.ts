import type { Note } from "./types.ts";

/**
 * Extract note links from markdown text using [[note name]] syntax.
 */
export function extractNoteLinks(text: string): string[] {
  const linkRegex = /\[\[([^\]]+)\]\]/g;
  const links: string[] = [];
  let match;

  while ((match = linkRegex.exec(text)) !== null) {
    links.push(match[1]);
  }

  return links;
}

/**
 * Replace note links with rendered markdown links.
 */
export function renderNoteLinks(text: string, notes: Note[]): string {
  const noteMap = new Map(
    notes.map((n) => [n.title.toLowerCase(), n.id])
  );

  return text.replace(/\[\[([^\]]+)\]\]/g, (match, noteTitle) => {
    const noteId = noteMap.get(noteTitle.toLowerCase());
    if (noteId) {
      return `[${noteTitle}](rama-notes://note/${noteId})`;
    }
    return match; // Keep original if note not found
  });
}

/**
 * Find backlinks to a note (notes that reference this note).
 */
export function findBacklinks(noteId: string, notes: Note[]): Note[] {
  const targetNote = notes.find((n) => n.id === noteId);
  if (!targetNote) return [];

  const targetTitle = targetNote.title.toLowerCase();

  return notes.filter((n) => {
    if (n.id === noteId) return false; // Don't count self-links
    const links = extractNoteLinks(n.body);
    return links.some((link) => link.toLowerCase() === targetTitle);
  });
}

/**
 * Find related notes based on shared links or tags.
 */
export function findRelatedNotes(noteId: string, notes: Note[]): Note[] {
  const targetNote = notes.find((n) => n.id === noteId);
  if (!targetNote) return [];

  const targetLinks = new Set(extractNoteLinks(targetNote.body).map((l) => l.toLowerCase()));
  const targetTags = new Set(targetNote.tags.map((t) => t.toLowerCase()));

  return notes.filter((n) => {
    if (n.id === noteId) return false;

    const links = extractNoteLinks(n.body).map((l) => l.toLowerCase());
    const tags = n.tags.map((t) => t.toLowerCase());

    // Related if they share any links or tags
    const sharedLinks = links.some((l) => targetLinks.has(l));
    const sharedTags = tags.some((t) => targetTags.has(t));

    return sharedLinks || sharedTags;
  });
}

/**
 * Create a bidirectional link graph for visualization.
 */
export interface LinkNode {
  id: string;
  title: string;
  links: string[]; // IDs of linked notes
  backlinks: string[]; // IDs of notes linking to this
}

export function buildLinkGraph(notes: Note[]): Map<string, LinkNode> {
  const graph = new Map<string, LinkNode>();
  const titleToId = new Map(
    notes.map((n) => [n.title.toLowerCase(), n.id])
  );

  // Initialize nodes
  for (const note of notes) {
    graph.set(note.id, {
      id: note.id,
      title: note.title,
      links: [],
      backlinks: [],
    });
  }

  // Build links
  for (const note of notes) {
    const links = extractNoteLinks(note.body);
    const node = graph.get(note.id);

    if (node) {
      for (const linkTitle of links) {
        const linkedId = titleToId.get(linkTitle.toLowerCase());
        if (linkedId && linkedId !== note.id) {
          node.links.push(linkedId);

          // Add backlink
          const linkedNode = graph.get(linkedId);
          if (linkedNode) {
            linkedNode.backlinks.push(note.id);
          }
        }
      }
    }
  }

  return graph;
}

/**
 * Resolve a note link to a note ID.
 */
export function resolveNoteLink(linkTitle: string, notes: Note[]): string | null {
  const titleToId = new Map(
    notes.map((n) => [n.title.toLowerCase(), n.id])
  );
  return titleToId.get(linkTitle.toLowerCase()) ?? null;
}

/**
 * Count orphaned notes (notes with no links to or from them).
 */
export function countOrphanedNotes(notes: Note[]): number {
  const graph = buildLinkGraph(notes);
  let orphanCount = 0;

  for (const node of graph.values()) {
    if (node.links.length === 0 && node.backlinks.length === 0) {
      orphanCount++;
    }
  }

  return orphanCount;
}
