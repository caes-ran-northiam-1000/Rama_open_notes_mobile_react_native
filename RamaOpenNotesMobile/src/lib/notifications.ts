import * as Notifications from "expo-notifications";
import { AndroidImportance } from "expo-notifications";
import type { Note } from "./types";
import { Platform } from "react-native";

const CHANNEL_ID = "rama-reminders";
const SILENT_CHANNEL_ID = "rama-reminders-silent";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true, shouldShowList: true,
    shouldPlaySound: false, shouldSetBadge: false,
  }),
});

async function ensureChannel(): Promise<void> {
  if (Platform.OS !== "android") return;
  // Android 13+ only shows the permission prompt after a channel exists.
  // Create the audible channel first, and do not schedule if setup fails.
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: "Reminders",
    importance: AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 250, 250],
    enableVibrate: true,
    showBadge: true,
  });
  await Notifications.setNotificationChannelAsync(SILENT_CHANNEL_ID, {
    name: "Silent reminders", importance: AndroidImportance.LOW, enableVibrate: false, showBadge: false, sound: null,
  });
}

export async function ensurePermission(): Promise<boolean> {
  try {
    await ensureChannel();
    const { status } = await Notifications.getPermissionsAsync();
    if (status === "granted") return true;
    const req = await Notifications.requestPermissionsAsync();
    return req.status === "granted";
  } catch {
    return false;
  }
}

export const REMINDER_CATEGORY = "note-reminder";

export async function setupReminderCategory(): Promise<void> {
  await Notifications.setNotificationCategoryAsync(REMINDER_CATEGORY, [
    { identifier: "done", buttonTitle: "Done", options: { opensAppToForeground: false } },
    { identifier: "snooze", buttonTitle: "Snooze +1h", options: { opensAppToForeground: false } },
  ]).catch(() => {});
}

export async function scheduleReminder(note: Note): Promise<void> {
  const id = `note-${note.id}`;
  await Notifications.cancelScheduledNotificationAsync(id).catch(() => {});
  if (note.deletedAt != null || note.archivedAt != null || !note.remindAt || note.remindAt <= Date.now()) return;
  if (!(await ensurePermission())) return;
  const d = new Date(note.remindAt);
  const repeat = note.remindRepeat ?? null;
  const isPrivate = note.locked || note.incognito === true;
  await Notifications.scheduleNotificationAsync({
    identifier: id,
    content: {
      title: isPrivate ? "Note reminder" : note.title || "Untitled",
      body: isPrivate ? "Open Rama to view your note" : "Reminder",
      data: { noteId: note.id },
      categoryIdentifier: REMINDER_CATEGORY,
    },
    trigger: repeat
      ? { type: Notifications.SchedulableTriggerInputTypes.CALENDAR, repeats: true, hour: d.getHours(), minute: d.getMinutes(), ...(repeat === "weekly" ? { weekday: d.getDay() + 1 } : {}), channelId: note.remindSilent ? SILENT_CHANNEL_ID : CHANNEL_ID }
      : { type: Notifications.SchedulableTriggerInputTypes.DATE, date: d, channelId: note.remindSilent ? SILENT_CHANNEL_ID : CHANNEL_ID },
  });
}

/** Weekly "on this day" memories — Sunday 18:00 local. */
export async function scheduleOnThisDay(): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync("on-this-day").catch(() => {});
  if (!(await ensurePermission())) return;
  await Notifications.scheduleNotificationAsync({
    identifier: "on-this-day",
    content: { title: "On this day", body: "You wrote notes on this date in past years — tap to revisit", data: { onThisDay: true } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.WEEKLY, weekday: 1, hour: 18, minute: 0, channelId: CHANNEL_ID },
  }).catch(() => {});
}

/** Daily 21:00 streak-at-risk nudge. */
export async function scheduleStreakRisk(): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync("streak-risk").catch(() => {});
  if (!(await ensurePermission())) return;
  await Notifications.scheduleNotificationAsync({
    identifier: "streak-risk",
    content: { title: "Don't break your streak", body: "No note written yet today — a quick line keeps it alive", data: { streakRisk: true } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour: 21, minute: 0, channelId: CHANNEL_ID },
  }).catch(() => {});
}

/** Reconcile scheduled note reminders with the current persisted library. */
export async function reconcileNoteReminders(notes: readonly Note[], now = Date.now()): Promise<void> {
  const active = notes.filter((note) =>
    note.deletedAt == null && note.archivedAt == null && note.remindAt != null && note.remindAt > now
  );
  const keep = new Set(active.map((note) => "note-" + note.id));
  const scheduled = await Notifications.getAllScheduledNotificationsAsync().catch(() => []);
  for (const request of scheduled) {
    const id = request.identifier;
    if (typeof id === "string" && id.startsWith("note-") && !keep.has(id)) {
      await Notifications.cancelScheduledNotificationAsync(id).catch(() => {});
    }
  }
  for (const note of active) await scheduleReminder(note);
}

/** Schedule a generic local completion alert without prompting for permission. */
export async function scheduleFocusCompletion(deadlineAt: number): Promise<boolean> {
  await cancelFocusCompletion();
  if (!Number.isFinite(deadlineAt) || deadlineAt <= Date.now()) return false;
  try {
    await ensureChannel();
    const permission = await Notifications.getPermissionsAsync();
    if (permission.status !== "granted") return false;
    await Notifications.scheduleNotificationAsync({
      identifier: "focus-session",
      content: {
        title: "Focus session complete",
        body: "Your focus sprint is complete.",
        data: { focusSession: true },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: new Date(deadlineAt),
        channelId: SILENT_CHANNEL_ID,
      },
    });
    return true;
  } catch {
    return false;
  }
}

export async function cancelFocusCompletion(): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync("focus-session").catch(() => {});
}

export async function cancelReminder(noteId: string): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync(`note-${noteId}`).catch(() => {});
}

export async function scheduleJournalPrompt(enabled: boolean): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync("journal-prompt").catch(() => {});
  if (!enabled) return;
  const granted = await ensurePermission();
  if (!granted) return;
  const now = new Date();
  const next = new Date(now); next.setHours(9, 0, 0, 0);
  if (next <= now) next.setDate(next.getDate() + 1);
  await Notifications.scheduleNotificationAsync({
    identifier: "journal-prompt",
    // generic body — a repeating trigger can't vary content; the tap deep-links
    // to today's journal entry which renders the actual prompt for that day
    content: { title: "Journal prompt", body: "Tap to see today's prompt", data: { journal: true } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.CALENDAR, repeats: true, hour: 9, minute: 0, channelId: CHANNEL_ID },
  });
}

/** Sunday 19:00 weekly writing report (tap → settings stats). */
export async function scheduleWeeklyReport(): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync("weekly-report").catch(() => {});
  if (!(await ensurePermission())) return;
  await Notifications.scheduleNotificationAsync({
    identifier: "weekly-report",
    content: { title: "Weekly writing report", body: "See your words, streak and top folder in Settings", data: { weeklyReport: true } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.WEEKLY, weekday: 1, hour: 19, minute: 0, channelId: CHANNEL_ID },
  }).catch(() => {});
}

/** Daily 12:00 "surprise me" — resurfaces an older note. */
export async function scheduleReview(): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync("daily-review").catch(() => {});
  if (!(await ensurePermission())) return;
  await Notifications.scheduleNotificationAsync({
    identifier: "daily-review",
    content: { title: "Worth revisiting?", body: "A note from your archive is waiting", data: { review: true } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour: 12, minute: 0, channelId: CHANNEL_ID },
  }).catch(() => {});
}

/** Schedule or cancel each ambient notification based on prefs. */
export async function syncAmbientNotifications(p: {
  notifyOnThisDay?: boolean; notifyStreakRisk?: boolean;
  notifyWeeklyReport?: boolean; notifyReview?: boolean;
}): Promise<void> {
  const C = Notifications.cancelScheduledNotificationAsync;
  if (p.notifyOnThisDay) await scheduleOnThisDay(); else await C("on-this-day").catch(() => {});
  if (p.notifyStreakRisk) await scheduleStreakRisk(); else await C("streak-risk").catch(() => {});
  if (p.notifyWeeklyReport) await scheduleWeeklyReport(); else await C("weekly-report").catch(() => {});
  if (p.notifyReview) await scheduleReview(); else await C("daily-review").catch(() => {});
}

function responseData(res: Notifications.NotificationResponse): Record<string, any> {
  const data = res.notification.request.content.data;
  return {
    ...(data && typeof data === "object" && !Array.isArray(data) ? data as Record<string, any> : {}),
    actionIdentifier: res.actionIdentifier,
  };
}

/** Consume the response that launched the app so it is not handled twice. */
export function consumeLastNotificationResponse(): Record<string, any> | null {
  try {
    const response = Notifications.getLastNotificationResponse();
    if (!response) return null;
    const data = responseData(response);
    Notifications.clearLastNotificationResponse();
    return data;
  } catch {
    return null;
  }
}

/** Subscribe to notification taps; returns an unsubscribe function. */
export function onNotificationTap(cb: (data: Record<string, any>) => void): () => void {
  const sub = Notifications.addNotificationResponseReceivedListener((res) => cb(responseData(res)));
  return () => sub.remove();
}
