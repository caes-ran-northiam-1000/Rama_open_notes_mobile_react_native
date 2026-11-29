/**
 * Analytics & Insights - writing statistics dashboard.
 */
export interface WritingStats {
  totalNotes: number;
  totalWords: number;
  averageWordsPerNote: number;
  mostProductiveDay: string;
  streakDays: number;
  notesThisWeek: number;
  wordsThisWeek: number;
}

export function calculateWritingStats(notes: any[]): WritingStats {
  const totalNotes = notes.length;
  const totalWords = notes.reduce((sum, n) => sum + n.body.split(/\s+/).length, 0);
  const averageWordsPerNote = totalNotes > 0 ? Math.round(totalWords / totalNotes) : 0;

  // Calculate most productive day
  const dayCounts = new Map<string, number>();
  for (const note of notes) {
    const day = new Date(note.updatedAt).toDateString();
    dayCounts.set(day, (dayCounts.get(day) || 0) + 1);
  }
  const mostProductiveDay = [...dayCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "N/A";

  // Calculate streak (consecutive days with notes)
  const sortedDates = [...new Set(notes.map((n) => new Date(n.updatedAt).toDateString()))].sort();
  let streakDays = 0;
  let currentStreak = 0;
  let lastDate: Date | null = null;

  for (const dateStr of sortedDates) {
    const date = new Date(dateStr);
    if (lastDate) {
      const diffDays = Math.floor((date.getTime() - lastDate.getTime()) / (1000 * 60 * 60 * 24));
      if (diffDays === 1) {
        currentStreak++;
      } else {
        currentStreak = 1;
      }
    } else {
      currentStreak = 1;
    }
    streakDays = Math.max(streakDays, currentStreak);
    lastDate = date;
  }

  // Notes and words this week
  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const notesThisWeek = notes.filter((n) => n.updatedAt > weekAgo).length;
  const wordsThisWeek = notes
    .filter((n) => n.updatedAt > weekAgo)
    .reduce((sum, n) => sum + n.body.split(/\s+/).length, 0);

  return {
    totalNotes,
    totalWords,
    averageWordsPerNote,
    mostProductiveDay,
    streakDays,
    notesThisWeek,
    wordsThisWeek,
  };
}
