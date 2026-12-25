import type { Note } from "./types.ts";

export const DAY_MS = 86_400_000;
export const DEFAULT_REVIEW_INTERVAL_DAYS = 7;
export const DEFAULT_REVIEW_MIN_WORDS = 50;
export const REVIEW_INTERVAL_OPTIONS = [1, 3, 7, 14, 30] as const;
export const REVIEW_MIN_WORD_OPTIONS = [25, 50, 100, 250, 500] as const;

export interface ReviewSettings {
  intervalDays: number;
  minWords: number;
}

type ReviewableNote = Pick<Note, "body" | "updatedAt" | "deletedAt" | "archivedAt" | "locked" | "incognito">;

export function countWords(body: string): number {
  const trimmed = body.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

export function normalizeReviewSettings(settings: ReviewSettings): ReviewSettings {
  return {
    intervalDays: Number.isFinite(settings.intervalDays)
      ? Math.min(365, Math.max(1, Math.floor(settings.intervalDays)))
      : DEFAULT_REVIEW_INTERVAL_DAYS,
    minWords: Number.isFinite(settings.minWords)
      ? Math.min(1_000_000, Math.max(1, Math.floor(settings.minWords)))
      : DEFAULT_REVIEW_MIN_WORDS,
  };
}

export function reviewCandidates<T extends ReviewableNote>(
  notes: readonly T[],
  settings: ReviewSettings,
  now: number,
): T[] {
  const { intervalDays, minWords } = normalizeReviewSettings(settings);
  const cutoff = now - intervalDays * DAY_MS;

  return notes
    .filter((note) =>
      note.deletedAt === null &&
      note.archivedAt === null &&
      !note.locked &&
      !note.incognito &&
      Number.isFinite(note.updatedAt) &&
      note.updatedAt <= cutoff &&
      countWords(note.body) >= minWords)
    .sort((a, b) => a.updatedAt - b.updatedAt);
}


export type ReviewDecisionKind = "snooze" | "dismiss";
export interface ReviewQueueDecision {
  noteId: string;
  kind: ReviewDecisionKind;
  until: number;
  updatedAt: number;
}
export type ReviewQueueState = Record<string, ReviewQueueDecision>;

const MAX_REVIEW_DECISIONS = 10_000;

export function normalizeReviewQueue(value: unknown): ReviewQueueState {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const entries = Object.entries(value as Record<string, unknown>).slice(-MAX_REVIEW_DECISIONS);
  const out: ReviewQueueState = {};
  for (const [key, raw] of entries) {
    if (!key || key.length > 256 || !raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const item = raw as Record<string, unknown>;
    if (item.noteId !== key || (item.kind !== "snooze" && item.kind !== "dismiss") ||
        typeof item.until !== "number" || !Number.isFinite(item.until) ||
        typeof item.updatedAt !== "number" || !Number.isFinite(item.updatedAt)) continue;
    out[key] = { noteId: key, kind: item.kind, until: item.until, updatedAt: item.updatedAt };
  }
  return out;
}

export function decideReviewNote(
  state: ReviewQueueState,
  noteId: string,
  kind: ReviewDecisionKind,
  now: number,
  days: number = kind === "snooze" ? 1 : 90,
): ReviewQueueState {
  if (!noteId || noteId.length > 256 || !Number.isFinite(now)) return state;
  const safeDays = Math.min(365, Math.max(1, Number.isFinite(days) ? Math.floor(days) : 1));
  return { ...state, [noteId]: { noteId, kind, until: now + safeDays * DAY_MS, updatedAt: now } };
}

export function availableReviewCandidates<T extends ReviewableNote & { id: string }>(
  candidates: readonly T[],
  state: ReviewQueueState,
  now: number,
): T[] {
  return candidates.filter((note) => !state[note.id] || state[note.id].until <= now);
}

export function pruneReviewQueue(
  state: ReviewQueueState,
  existingNoteIds: ReadonlySet<string>,
  now: number,
): ReviewQueueState {
  const out: ReviewQueueState = {};
  for (const [id, decision] of Object.entries(state)) {
    if (!existingNoteIds.has(id) || decision.until <= now) continue;
    out[id] = decision;
  }
  return out;
}
