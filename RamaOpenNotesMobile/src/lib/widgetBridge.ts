import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FileSystem from "expo-file-system/legacy";
import { Note } from "./types";

const WIDGET_DATA_KEY = "@rama/widget/data";
const WIDGET_UPDATE_KEY = "@rama/widget/update";
/** Plain file the native RemoteViews widgets read (same app uid). */
export const WIDGET_FILE = "widget_data.json";

export interface WidgetData {
  recentNotes: { id: string; title: string; updatedAt: number }[];
  pinnedNotes: { id: string; title: string; updatedAt: number }[];
  lastUpdate: number;
}

/**
 * Sync note data to a format accessible by home screen widgets.
 * Widgets read from a shared preference/AsyncStorage key that both the app
 * and the widget extension can access.
 */
export async function syncWidgetData(notes: Note[]): Promise<void> {
  const now = Date.now();

  // Get recent notes (last 5 updated, excluding deleted/archived/locked/incognito)
  const visible = (n: Note) => !n.deletedAt && !n.archivedAt && !n.locked && !n.incognito;
  const recentNotes = notes
    .filter(visible)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 5)
    .map((n) => ({
      id: n.id,
      title: n.title || "Untitled",
      updatedAt: n.updatedAt,
    }));

  // Get pinned notes
  const pinnedNotes = notes
    .filter((n) => n.pinned && visible(n))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 5)
    .map((n) => ({
      id: n.id,
      title: n.title || "Untitled",
      updatedAt: n.updatedAt,
    }));

  const widgetData: WidgetData = {
    recentNotes,
    pinnedNotes,
    lastUpdate: now,
  };

  const payload = JSON.stringify(widgetData);
  await AsyncStorage.setItem(WIDGET_DATA_KEY, payload);
  await AsyncStorage.setItem(WIDGET_UPDATE_KEY, now.toString());
  // Mirror to a file readable by native widget providers.
  try {
    const dir = FileSystem.documentDirectory;
    if (dir) await FileSystem.writeAsStringAsync(`${dir}${WIDGET_FILE}`, payload);
  } catch { /* widgets fall back to last good data */ }
}

/**
 * Get the current widget data (for internal app use, not widgets themselves).
 */
export async function getWidgetData(): Promise<WidgetData | null> {
  try {
    const raw = await AsyncStorage.getItem(WIDGET_DATA_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as WidgetData;
  } catch {
    return null;
  }
}

/**
 * Check if widget data needs to be synced.
 */
export async function needsWidgetSync(): Promise<boolean> {
  try {
    const lastUpdateStr = await AsyncStorage.getItem(WIDGET_UPDATE_KEY);
    if (!lastUpdateStr) return true;
    const lastUpdate = parseInt(lastUpdateStr, 10);
    // Sync if data is older than 5 minutes
    return Date.now() - lastUpdate > 5 * 60 * 1000;
  } catch {
    return true;
  }
}
