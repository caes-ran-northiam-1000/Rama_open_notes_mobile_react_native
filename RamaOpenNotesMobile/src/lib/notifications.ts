import * as Notifications from "expo-notifications";
import { Note } from "./types";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true, shouldShowList: true,
    shouldPlaySound: false, shouldSetBadge: false,
  }),
});

export async function ensurePermission(): Promise<boolean> {
  const { status } = await Notifications.getPermissionsAsync();
  if (status === "granted") return true;
  const req = await Notifications.requestPermissionsAsync();
  return req.status === "granted";
}

export async function scheduleReminder(note: Note): Promise<void> {
  if (!note.remindAt) return;
  const id = `note-${note.id}`;
  await Notifications.cancelScheduledNotificationAsync(id).catch(() => {});
  if (note.remindAt <= Date.now()) return;
  await Notifications.scheduleNotificationAsync({
    identifier: id,
    content: { title: note.title || "Untitled", body: "Reminder", data: { noteId: note.id } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(note.remindAt) },
  });
}

export async function cancelReminder(noteId: string): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync(`note-${noteId}`).catch(() => {});
}
