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
