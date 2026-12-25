import type { Note } from "./types.ts";

export interface DailyWritingStat {
  dateKey: string;
  label: string;
  notes: number;
  words: number;
}

export interface WritingStats {
  totalNotes: number;
  totalWords: number;
  averageWordsPerNote: number;
  mostProductiveDay: string;
  streakDays: number;
  currentStreakDays: number;
  longestStreakDays: number;
  notesToday: number;
  wordsToday: number;
  notesThisWeek: number;
  wordsThisWeek: number;
  weeklyActivity: DailyWritingStat[];
}

const DAY_MS = 86_400_000;

function wordsIn(body: string): number {
  const trimmed = body.trim();
  return trimmed ? trimmed.split(/\s+/u).length : 0;
}

function localDayNumber(date: Date): number {
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS);
}

function dateFromDayNumber(day: number): Date {
  const date = new Date(day * DAY_MS);
  return new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

function dateKey(date: Date): string {
  const year = date.getFullYear().toString().padStart(4, "0");
  const month = (date.getMonth() + 1).toString().padStart(2, "0");
  const day = date.getDate().toString().padStart(2, "0");
  return year + "-" + month + "-" + day;
}

/** Privacy-safe writing metrics; archived, trashed, locked and incognito notes are excluded. */
export function calculateWritingStats(notes: readonly Note[], now = Date.now()): WritingStats {
  const valid = notes.filter((note) =>
    note &&
    note.deletedAt == null &&
    note.archivedAt == null &&
    note.locked !== true &&
    note.incognito !== true &&
    typeof note.body === "string" &&
    Number.isFinite(note.updatedAt) &&
    note.updatedAt >= 0 &&
    note.updatedAt <= now
  );

  const days = new Map<number, { notes: number; words: number }>();
  let totalWords = 0;
  let notesToday = 0;
  let wordsToday = 0;
  const today = localDayNumber(new Date(now));
  const weekStart = today - 6;

  for (const note of valid) {
    const count = wordsIn(note.body);
    const day = localDayNumber(new Date(note.updatedAt));
    const current = days.get(day) ?? { notes: 0, words: 0 };
    current.notes += 1;
    current.words += count;
    days.set(day, current);
    totalWords += count;
    if (day === today) {
      notesToday += 1;
      wordsToday += count;
    }
  }

  const totalNotes = valid.length;
  const activeDays = [...days.keys()].sort((a, b) => a - b);
  let longestStreakDays = 0;
  let runningStreak = 0;
  let previousDay: number | null = null;

  for (const day of activeDays) {
    runningStreak = previousDay !== null && day === previousDay + 1 ? runningStreak + 1 : 1;
    longestStreakDays = Math.max(longestStreakDays, runningStreak);
    previousDay = day;
  }

  let currentStreakDays = 0;
  if (activeDays.length > 0 && activeDays[activeDays.length - 1] >= today - 1) {
    let expected = activeDays[activeDays.length - 1];
    for (let index = activeDays.length - 1; index >= 0; index -= 1) {
      if (activeDays[index] !== expected) break;
      currentStreakDays += 1;
      expected -= 1;
    }
  }

  let mostProductiveDay = "N/A";
  let bestDayCount = 0;
  let bestDay = Number.POSITIVE_INFINITY;
  for (const [day, value] of days) {
    if (value.notes > bestDayCount || (value.notes === bestDayCount && day < bestDay)) {
      bestDayCount = value.notes;
      bestDay = day;
    }
  }
  if (bestDayCount > 0) {
    mostProductiveDay = dateFromDayNumber(bestDay).toLocaleDateString(undefined, {
      weekday: "long", month: "short", day: "numeric",
    });
  }

  const weeklyActivity: DailyWritingStat[] = [];
  let notesThisWeek = 0;
  let wordsThisWeek = 0;
  for (let day = weekStart; day <= today; day += 1) {
    const value = days.get(day) ?? { notes: 0, words: 0 };
    const date = dateFromDayNumber(day);
    weeklyActivity.push({
      dateKey: dateKey(date),
      label: date.toLocaleDateString(undefined, { weekday: "short" }),
      notes: value.notes,
      words: value.words,
    });
    notesThisWeek += value.notes;
    wordsThisWeek += value.words;
  }

  return {
    totalNotes,
    totalWords,
    averageWordsPerNote: totalNotes > 0 ? Math.round(totalWords / totalNotes) : 0,
    mostProductiveDay,
    streakDays: currentStreakDays,
    currentStreakDays,
    longestStreakDays,
    notesToday,
    wordsToday,
    notesThisWeek,
    wordsThisWeek,
    weeklyActivity,
  };
}
