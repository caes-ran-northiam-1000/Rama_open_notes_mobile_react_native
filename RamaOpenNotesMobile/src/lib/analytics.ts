import type { Note } from "./types.ts";
import { extractTasks } from "./tasks.ts";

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
  activityCalendar: DailyWritingStat[];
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

  const activityCalendar: DailyWritingStat[] = [];
  const localToday = new Date(now);
  const alignedStart = today - (77 + localToday.getDay());
  for (let offset = 0; offset < 84; offset += 1) {
    const day = alignedStart + offset;
    const value = days.get(day) ?? { notes: 0, words: 0 };
    const date = dateFromDayNumber(day);
    activityCalendar.push({
      dateKey: dateKey(date),
      label: date.toLocaleDateString(undefined, { weekday: "short" }),
      notes: value.notes,
      words: value.words,
    });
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
    activityCalendar,
  };
}


export interface BreakdownRow {
  name: string;
  notes: number;
  words: number;
}

export interface LibraryStats {
  activeNotes: number;
  archivedNotes: number;
  trashedNotes: number;
  createdThisMonth: number;
  pinnedNotes: number;
  favoriteNotes: number;
  notesWithReminders: number;
  overdueReminders: number;
  notesWithTaskManager: number;
  notesCreatedLast7Days: number;
  notesCreatedLast30Days: number;
  notesUpdatedLast30Days: number;
  notesWithAttachments: number;
  notesWithImages: number;
  notesWithAudio: number;
  tasksTotal: number;
  tasksDone: number;
  tasksOpen: number;
  notesWithTasks: number;
  folderCount: number;
  unfiledNotes: number;
  uniqueTags: number;
  imageAttachments: number;
  fileAttachments: number;
  audioAttachments: number;
  videoAttachments: number;
  documentAttachments: number;
  knownFileAttachmentBytes: number;
  journalNotes: number;
  journalWords: number;
  folderBreakdown: BreakdownRow[];
  tagBreakdown: { name: string; count: number }[];
  moodBreakdown: { name: string; count: number }[];
  writing: WritingStats;
}

function attachmentKind(name: string, mime = ""): "image" | "audio" | "video" | "document" {
  const normalizedMime = mime.toLowerCase();
  if (normalizedMime.startsWith("image/")) return "image";
  if (normalizedMime.startsWith("audio/")) return "audio";
  if (normalizedMime.startsWith("video/")) return "video";
  const extension = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? "";
  if (["png", "jpg", "jpeg", "gif", "webp", "bmp", "heic"].includes(extension)) return "image";
  if (["mp3", "m4a", "wav", "aac", "ogg", "opus", "flac", "aiff", "caf", "wma", "midi"].includes(extension)) return "audio";
  if (["mp4", "mov", "m4v", "avi", "mkv", "webm"].includes(extension)) return "video";
  return "document";
}

/**
 * Summarize the active, non-private library. Archive and trash counts are
 * separate and only count non-private notes; no note content is returned.
 */
export function calculateLibraryStats(notes: readonly Note[], now = Date.now(), folderNames: readonly string[] = []): LibraryStats {
  const publicNotes = notes.filter((note) => note && note.locked !== true && note.incognito !== true);
  const active = publicNotes.filter((note) => note.deletedAt == null && note.archivedAt == null);
  const archivedNotes = publicNotes.filter((note) => note.deletedAt == null && note.archivedAt != null).length;
  const trashedNotes = publicNotes.filter((note) => note.deletedAt != null).length;
  const writing = calculateWritingStats(active, now);
  const folders = new Map<string, { notes: number; words: number }>();
  const tags = new Map<string, { name: string; count: number }>();
  const moods = new Map<string, number>();
  let pinnedNotes = 0;
  let favoriteNotes = 0;
  let notesWithReminders = 0;
  let overdueReminders = 0;
  let notesWithTaskManager = 0;
  let createdThisMonth = 0;
  let notesCreatedLast7Days = 0;
  let notesCreatedLast30Days = 0;
  let notesUpdatedLast30Days = 0;
  let notesWithAttachments = 0;
  let notesWithImages = 0;
  let notesWithAudio = 0;
  let tasksTotal = 0;
  let tasksDone = 0;
  let notesWithTasks = 0;
  let unfiledNotes = 0;
  let imageAttachments = 0;
  let fileAttachments = 0;
  let audioAttachments = 0;
  let videoAttachments = 0;
  let documentAttachments = 0;
  let knownFileAttachmentBytes = 0;
  let journalNotes = 0;
  let journalWords = 0;
  const monthStart = new Date(now);
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const moodCutoff = now - 30 * DAY_MS;
  const sevenDayCutoff = now - 7 * DAY_MS;
  const thirtyDayCutoff = moodCutoff;

  for (const note of active) {
    const words = wordsIn(note.body);
    const folderName = note.folder?.trim() || "Unfiled";
    const folderStats = folders.get(folderName) ?? { notes: 0, words: 0 };
    folderStats.notes += 1;
    folderStats.words += words;
    folders.set(folderName, folderStats);
    if (folderName === "Unfiled") unfiledNotes += 1;
    if (note.pinned) pinnedNotes += 1;
    if (note.favorite) favoriteNotes += 1;
    if (typeof note.remindAt === "number" && Number.isFinite(note.remindAt) && note.remindAt > 0) {
      if (note.remindAt > now) notesWithReminders += 1;
      else overdueReminders += 1;
    }
    if (note.widgets?.some((widget) => widget.type === "tasks") === true) notesWithTaskManager += 1;
    if (Number.isFinite(note.createdAt) && note.createdAt >= monthStart.getTime() && note.createdAt <= now) createdThisMonth += 1;
    if (Number.isFinite(note.createdAt) && note.createdAt >= sevenDayCutoff && note.createdAt <= now) notesCreatedLast7Days += 1;
    if (Number.isFinite(note.createdAt) && note.createdAt >= thirtyDayCutoff && note.createdAt <= now) notesCreatedLast30Days += 1;
    if (Number.isFinite(note.updatedAt) && note.updatedAt >= thirtyDayCutoff && note.updatedAt <= now) notesUpdatedLast30Days += 1;

    const tasks = extractTasks(note);
    if (tasks.length > 0) notesWithTasks += 1;
    tasksTotal += tasks.length;
    tasksDone += tasks.filter((task) => task.completed).length;
    if (folderName === "Journal") {
      journalNotes += 1;
      journalWords += words;
    }
    const noteHasImages = (note.images?.length ?? 0) > 0;
    let hasImageAttachment = noteHasImages;
    let hasAudioAttachment = false;
    const hasAnyAttachment = noteHasImages || (note.files?.length ?? 0) > 0 || !!note.fileName;
    imageAttachments += note.images?.length ?? 0;

    const seenTags = new Set<string>();
    for (const tag of note.tags ?? []) {
      const normalized = tag.trim();
      if (!normalized) continue;
      const key = normalized.toLocaleLowerCase();
      if (seenTags.has(key)) continue;
      seenTags.add(key);
      if (key.startsWith("mood:")) {
        if (Number.isFinite(note.updatedAt) && note.updatedAt >= moodCutoff && note.updatedAt <= now) {
          const name = normalized.slice(5);
          moods.set(name, (moods.get(name) ?? 0) + 1);
        }
      } else {
        const current = tags.get(key) ?? { name: normalized, count: 0 };
        current.count += 1;
        tags.set(key, current);
      }
    }

    const fileEntries = [
      ...(note.files ?? []).map((file) => ({ name: file.name, mime: file.mime, size: file.size })),
      ...(note.fileName ? [{ name: note.fileName, mime: note.fileKind ?? "", size: 0 }] : []),
    ];
    for (const file of fileEntries) {
      fileAttachments += 1;
      const kind = attachmentKind(file.name, file.mime);
      if (kind === "image") {
        imageAttachments += 1;
        hasImageAttachment = true;
      } else if (kind === "audio") {
        audioAttachments += 1;
        hasAudioAttachment = true;
      } else if (kind === "video") videoAttachments += 1;
      else documentAttachments += 1;
      if (Number.isFinite(file.size) && file.size > 0) knownFileAttachmentBytes += file.size;
    }

    if (hasAnyAttachment) notesWithAttachments += 1;
    if (hasImageAttachment) notesWithImages += 1;
    if (hasAudioAttachment) notesWithAudio += 1;
  }

  const folderBreakdown = [...folders.entries()]
    .map(([name, value]) => ({ name, notes: value.notes, words: value.words }))
    .sort((a, b) => b.notes - a.notes || a.name.localeCompare(b.name));
  const tagBreakdown = [...tags.values()]
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 12);
  const moodBreakdown = [...moods.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  return {
    activeNotes: active.length,
    archivedNotes,
    trashedNotes,
    createdThisMonth,
    pinnedNotes,
    favoriteNotes,
    notesWithReminders,
    overdueReminders,
    notesWithTaskManager,
    notesCreatedLast7Days,
    notesCreatedLast30Days,
    notesUpdatedLast30Days,
    notesWithAttachments,
    notesWithImages,
    notesWithAudio,
    tasksTotal,
    tasksDone,
    tasksOpen: tasksTotal - tasksDone,
    notesWithTasks,
    folderCount: new Set([...folderNames.map((name) => name.trim()).filter(Boolean), ...[...folders.keys()].filter((name) => name !== "Unfiled")]).size,
    unfiledNotes,
    uniqueTags: tags.size,
    imageAttachments,
    fileAttachments,
    audioAttachments,
    videoAttachments,
    documentAttachments,
    knownFileAttachmentBytes,
    journalNotes,
    journalWords,
    folderBreakdown,
    tagBreakdown,
    moodBreakdown,
    writing,
  };
}
