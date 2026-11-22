import * as Notifications from "expo-notifications";
import { AndroidImportance } from "expo-notifications";
import { Note } from "./types";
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
  await Notifications.setNotificationChannelAsync(SILENT_CHANNEL_ID, {
    name: "Silent reminders", importance: AndroidImportance.LOW, enableVibrate: false, showBadge: false, sound: null,
  }).catch(() => {});
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: "Reminders",
    importance: AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 250, 250],
    sound: "default",
    enableVibrate: true,
    showBadge: true,
  }).catch(() => {});
}

export async function ensurePermission(): Promise<boolean> {
  const { status } = await Notifications.getPermissionsAsync();
  if (status === "granted") return true;
  const req = await Notifications.requestPermissionsAsync();
  return req.status === "granted";
}

export const REMINDER_CATEGORY = "note-reminder";

export async function setupReminderCategory(): Promise<void> {
  await Notifications.setNotificationCategoryAsync(REMINDER_CATEGORY, [
    { identifier: "done", buttonTitle: "Done", options: { opensAppToForeground: false } },
    { identifier: "snooze", buttonTitle: "Snooze +1h", options: { opensAppToForeground: false } },
  ]).catch(() => {});
}

export async function scheduleReminder(note: Note): Promise<void> {
  if (!note.remindAt) return;
  await ensureChannel();
  const id = `note-${note.id}`;
  await Notifications.cancelScheduledNotificationAsync(id).catch(() => {});
  if (note.remindAt <= Date.now()) return;
  const d = new Date(note.remindAt);
  const repeat = note.remindRepeat ?? null;
  await Notifications.scheduleNotificationAsync({
    identifier: id,
    content: { title: note.title || "Untitled", body: "Reminder", data: { noteId: note.id }, categoryIdentifier: REMINDER_CATEGORY },
    trigger: repeat
      ? { type: Notifications.SchedulableTriggerInputTypes.CALENDAR, repeats: true, hour: d.getHours(), minute: d.getMinutes(), ...(repeat === "weekly" ? { weekday: d.getDay() + 1 } : {}), channelId: note.remindSilent ? SILENT_CHANNEL_ID : CHANNEL_ID }
      : { type: Notifications.SchedulableTriggerInputTypes.DATE, date: d, channelId: note.remindSilent ? SILENT_CHANNEL_ID : CHANNEL_ID },
  });
}

/** Weekly "on this day" memories — Sunday 18:00 local. */
export async function scheduleOnThisDay(): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync("on-this-day").catch(() => {});
  await Notifications.scheduleNotificationAsync({
    identifier: "on-this-day",
    content: { title: "On this day", body: "You wrote notes on this date in past years — tap to revisit", data: { onThisDay: true } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.WEEKLY, weekday: 1, hour: 18, minute: 0, channelId: CHANNEL_ID },
  }).catch(() => {});
}

/** Daily 21:00 streak-at-risk nudge. */
export async function scheduleStreakRisk(): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync("streak-risk").catch(() => {});
  await Notifications.scheduleNotificationAsync({
    identifier: "streak-risk",
    content: { title: "Don't break your streak", body: "No note written yet today — a quick line keeps it alive", data: { streakRisk: true } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour: 21, minute: 0, channelId: CHANNEL_ID },
  }).catch(() => {});
}

export async function cancelReminder(noteId: string): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync(`note-${noteId}`).catch(() => {});
}

export async function scheduleJournalPrompt(enabled: boolean): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync("journal-prompt").catch(() => {});
  if (!enabled) return;
  const granted = await ensurePermission();
  if (!granted) return;
  await ensureChannel();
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
  await Notifications.scheduleNotificationAsync({
    identifier: "weekly-report",
    content: { title: "Weekly writing report", body: "See your words, streak and top folder in Settings", data: { weeklyReport: true } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.WEEKLY, weekday: 1, hour: 19, minute: 0, channelId: CHANNEL_ID },
  }).catch(() => {});
}

/** Daily 12:00 "surprise me" — resurfaces an older note. */
export async function scheduleReview(): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync("daily-review").catch(() => {});
  await Notifications.scheduleNotificationAsync({
    identifier: "daily-review",
    content: { title: "Worth revisiting?", body: "A note from your archive is waiting", data: { review: true } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour: 12, minute: 0, channelId: CHANNEL_ID },
  }).catch(() => {});
}

/** Subscribe to notification taps; returns an unsubscribe function. */
export function onNotificationTap(cb: (data: Record<string, any>) => void): () => void {
  const sub = Notifications.addNotificationResponseReceivedListener((res) => {
    const data = (res.notification.request.content.data ?? {}) as Record<string, any>;
    cb({ ...data, actionIdentifier: res.actionIdentifier });
  });
  return () => sub.remove();
}
