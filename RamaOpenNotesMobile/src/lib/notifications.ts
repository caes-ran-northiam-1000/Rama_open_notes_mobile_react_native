import * as Notifications from "expo-notifications";
import { AndroidImportance } from "expo-notifications";
import { Note } from "./types";
import { Platform } from "react-native";

const CHANNEL_ID = "rama-reminders";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true, shouldShowList: true,
    shouldPlaySound: false, shouldSetBadge: false,
  }),
});

async function ensureChannel(): Promise<void> {
  if (Platform.OS !== "android") return;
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

export async function scheduleReminder(note: Note): Promise<void> {
  if (!note.remindAt) return;
  await ensureChannel();
  const id = `note-${note.id}`;
  await Notifications.cancelScheduledNotificationAsync(id).catch(() => {});
  if (note.remindAt <= Date.now()) return;
  await Notifications.scheduleNotificationAsync({
    identifier: id,
    content: { title: note.title || "Untitled", body: "Reminder", data: { noteId: note.id } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(note.remindAt), channelId: CHANNEL_ID },
  });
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

/** Subscribe to notification taps; returns an unsubscribe function. */
export function onNotificationTap(cb: (data: Record<string, any>) => void): () => void {
  const sub = Notifications.addNotificationResponseReceivedListener((res) => {
    const data = (res.notification.request.content.data ?? {}) as Record<string, any>;
    cb(data);
  });
  return () => sub.remove();
}
