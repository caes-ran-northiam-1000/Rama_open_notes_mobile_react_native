import type { Note } from "./types";

export const JOURNAL_FOLDER = "Journal";

export const PROMPTS = [
  "What made today meaningful?",
  "One thing you're grateful for right now:",
  "What would future-you thank you for doing today?",
  "Describe your mood in three words:",
  "What did you learn today?",
  "What's weighing on your mind?",
  "Write a letter to yourself a year from now:",
  "What are you avoiding, and why?",
  "Small win worth celebrating:",
  "What would make tomorrow better than today?",
  "Who influenced your day, and how?",
  "What energy are you carrying into tomorrow?",
];

export interface GuidedFlow { title: string; steps: string[] }
export const GUIDED_FLOWS: GuidedFlow[] = [
  { title: "Morning pages", steps: ["3 things I'm grateful for:", "What would make today great:", "One thing I'm avoiding:"] },
  { title: "Evening review", steps: ["What went well today:", "What didn't:", "Tomorrow I will…"] },
  { title: "Weekly reset", steps: ["Wins this week:", "Lessons learned:", "Focus for next week:"] },
];
export const HABIT_TEMPLATE = `# Habit Tracker\n\n| Habit | Mon | Tue | Wed | Thu | Fri | Sat | Sun |\n|---|---|---|---|---|---|---|---|\n| Exercise |  |  |  |  |  |  |  |\n| Read 20m |  |  |  |  |  |  |  |\n| Meditate |  |  |  |  |  |  |  |`;

export const JOURNAL_CARD_BODY = `**Mood:** 😊 😌 😐 😔

## Highlights
- 

## Grateful for
- 

## Challenges
- 

## Tomorrow
- 
`;

export const MOODS = ["😊", "😌", "😐", "😔", "😤", "🥳", "😴", "🤔"];
export const moodTag = (m: string) => `mood:${m}`;

export function promptOfDay(d = new Date()): string {
  const start = new Date(d.getFullYear(), 0, 0);
  const day = Math.floor((d.getTime() - start.getTime()) / 86400000);
  return PROMPTS[day % PROMPTS.length];
}

export function timeTemplate(): { name: string; icon: string; body: string } {
  const h = new Date().getHours();
  const date = new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
  if (h < 12) return { name: "Morning pages", icon: "sunny-outline", body: `# ${date}\n\n**Mood:** \n\n## Morning\n- \n\n## Focus today\n- \n\n## Grateful for\n- \n` };
  if (h < 18) return { name: "Midday check-in", icon: "partly-sunny-outline", body: `# ${date}\n\n**Mood:** \n\n## So far today\n- \n\n## Still to do\n- \n` };
  return { name: "Evening reflection", icon: "moon-outline", body: `# ${date}\n\n**Mood:** \n\n## Highlights\n- \n\n## Challenges\n- \n\n## Tomorrow\n- \n` };
}

export function journalEntryFor(notes: Note[], d = new Date()): Note | undefined {
  const ds = d.toDateString();
  const visible = notes.filter((note) =>
    note.deletedAt == null && note.archivedAt == null &&
    note.locked !== true && note.incognito !== true
  );
  return visible.find((note) => note.folder === JOURNAL_FOLDER && new Date(note.createdAt).toDateString() === ds)
    ?? visible.find((note) => new Date(note.createdAt).toDateString() === ds && (note.title || "").toLowerCase().includes("journal"));
}

export function writingStreak(notes: Note[], freeze = false): { current: number; best: number; totalDays: number } {
  const days = new Set<number>();
  for (const n of notes) {
    if (n.deletedAt != null || n.archivedAt != null || n.locked || n.incognito) continue;
    days.add(new Date(n.updatedAt).toDateString() as unknown as number);
  }
  const sorted = [...days].map((d) => new Date(d as unknown as string).getTime()).sort((a, b) => b - a);
  let current = 0, best = 0, run = 0, prev: number | null = null;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  for (const t of sorted) {
    const day = new Date(t); day.setHours(0, 0, 0, 0);
    if (prev == null || prev - day.getTime() === 86400000) run++;
    else { best = Math.max(best, run); run = 1; }
    prev = day.getTime();
  }
  best = Math.max(best, run);
  // current streak: consecutive days ending today or yesterday
  const daySet = new Set(sorted.map((t) => new Date(t).toDateString()));
  let cursor = new Date();
  if (!daySet.has(cursor.toDateString())) cursor.setDate(cursor.getDate() - 1);
  const frozen = new Set<number>();
  while (cursor >= new Date(0)) {
    const key = cursor.toDateString();
    if (daySet.has(key)) { current++; cursor.setDate(cursor.getDate() - 1); continue; }
    // streak freeze: allow single rest days, max one per 7 days
    if (freeze) {
      const prev = new Date(cursor); prev.setDate(prev.getDate() - 1);
      if (daySet.has(prev.toDateString()) && !frozen.has(prev.getTime())) {
        frozen.add(prev.getTime()); current++; cursor.setDate(cursor.getDate() - 2); continue;
      }
    }
    break;
  }
  return { current, best, totalDays: days.size };
}

export function onThisDay(notes: Note[], d = new Date()): Note[] {
  const md = `${d.getMonth() + 1}-${d.getDate()}`;
  return notes.filter((n) => {
    if (n.deletedAt || n.archivedAt || n.locked || n.incognito) return false;
    const c = new Date(n.createdAt);
    return c.getFullYear() < d.getFullYear() && `${c.getMonth() + 1}-${c.getDate()}` === md;
  });
}

export function digestNoteBody(notes: Note[]): string {
  const act = notes.filter((n) => n.deletedAt == null && n.archivedAt == null && !n.locked && !n.incognito);
  const words = act.reduce((a, n) => a + (n.body.trim() ? n.body.trim().split(/\s+/).length : 0), 0);
  const streak = writingStreak(act, true);
  const moods = new Map<string, number>();
  act.forEach((n) => n.tags.filter((t) => t.startsWith("mood:")).forEach((t) => moods.set(t, (moods.get(t) ?? 0) + 1)));
  const topMood = [...moods.entries()].sort((a, b) => b[1] - a[1])[0];
  const longest = act.reduce((a, n) => (n.body.length > (a?.body.length ?? 0) ? n : a), act[0]);
  return [
    `# Rama Digest — ${new Date().toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })}`,
    ``,
    `## Overview`,
    `- Notes: ${act.length}`,
    `- Total words: ${words.toLocaleString()}`,
    `- Writing streak: ${streak.current} day${streak.current === 1 ? "" : "s"} (best ${streak.best})`,
    topMood ? `- Most-used mood: ${topMood[0].slice(5)} ×${topMood[1]}` : `- No moods logged yet`,
    ``,
    `## Longest entry`,
    longest ? `- "${longest.title || "Untitled"}" — ${longest.body.length} chars` : `- none`,
    ``,
    `## Recent edits`,
    ...act.slice(0, 5).map((n) => `- ${n.title || "Untitled"} (${new Date(n.updatedAt).toLocaleDateString()})`),
  ].join("\n");
}
