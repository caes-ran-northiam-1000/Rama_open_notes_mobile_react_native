import type { Note } from "./types.ts";

export function isVisibleCalendarNote(note: Note): boolean {
  return note.deletedAt == null &&
    note.archivedAt == null &&
    note.locked !== true &&
    note.incognito !== true;
}

export function visibleCalendarNotes(notes: readonly Note[]): Note[] {
  return notes.filter(isVisibleCalendarNote);
}

export interface CalendarDay {
  date: Date;
  notes: Note[];
  hasNotes: boolean;
}

/**
 * Get notes for a specific date.
 */
export function getNotesForDate(notes: Note[], date: Date): Note[] {
  const startOfDay = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const endOfDay = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);

  return visibleCalendarNotes(notes).filter((n) => {
    const noteDate = new Date(n.updatedAt);
    return noteDate >= startOfDay && noteDate < endOfDay;
  });
}

/**
 * Get calendar data for a month.
 */
export function getMonthCalendar(notes: Note[], year: number, month: number): CalendarDay[] {
  const days: CalendarDay[] = [];
  const lastDay = new Date(year, month + 1, 0);

  for (let d = 1; d <= lastDay.getDate(); d++) {
    const date = new Date(year, month, d);
    const dayNotes = getNotesForDate(notes, date);
    days.push({
      date,
      notes: dayNotes,
      hasNotes: dayNotes.length > 0,
    });
  }

  return days;
}

/**
 * Get notes grouped by date for a week.
 */
export function getWeekCalendar(notes: Note[], startDate: Date): CalendarDay[] {
  const days: CalendarDay[] = [];

  for (let i = 0; i < 7; i++) {
    const date = new Date(startDate);
    date.setDate(startDate.getDate() + i);
    const dayNotes = getNotesForDate(notes, date);
    days.push({
      date,
      notes: dayNotes,
      hasNotes: dayNotes.length > 0,
    });
  }

  return days;
}

/**
 * Find dates with the most notes (most productive days).
 */
export function getMostProductiveDays(notes: Note[], limit: number = 5): CalendarDay[] {
  const dateMap = new Map<string, Note[]>();

  for (const note of visibleCalendarNotes(notes)) {
    const dateKey = new Date(note.updatedAt).toDateString();
    if (!dateMap.has(dateKey)) {
      dateMap.set(dateKey, []);
    }
    dateMap.get(dateKey)!.push(note);
  }

  const sorted = [...dateMap.entries()]
    .map(([dateStr, notes]) => ({
      date: new Date(dateStr),
      notes,
      hasNotes: true,
    }))
    .sort((a, b) => b.notes.length - a.notes.length)
    .slice(0, limit);

  return sorted;
}
