import "../../widget/QuickNoteWidget";
import React, { useEffect } from "react";
import { Stack, router } from "expo-router";
import { View, useWindowDimensions, AppState } from "react-native";
import * as Clipboard from "expo-clipboard";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { StatusBar } from "expo-status-bar";
import { store } from "../lib/store";
import { useStore } from "../lib/useStore";
import { useTheme } from "../lib/hooks";
import { SnackbarProvider } from "../components/Snackbar";
import { LockScreen } from "../components/LockScreen";
import { scheduleReminder, scheduleJournalPrompt, onNotificationTap, cancelReminder, setupReminderCategory, scheduleOnThisDay, scheduleStreakRisk, scheduleWeeklyReport, scheduleReview } from "../lib/notifications";
import { useAppFonts, applyFontPatch } from "../lib/fonts";
import { JOURNAL_FOLDER, JOURNAL_CARD_BODY, journalEntryFor, promptOfDay } from "../lib/journal";

export default function RootLayout() {
  const t = useTheme();
  const liveStore = useStore();
  const { width, height } = useWindowDimensions();
  const zoom = Math.min(1.5, Math.max(0.75, liveStore.prefs.textScale || 1));
  const [unlocked, setUnlocked] = React.useState(false);
  const [ready, setReady] = React.useState(false);
  useAppFonts();
  useEffect(() => { applyFontPatch(); }, []);
  useEffect(() => {
    store.load().then(async () => {
      setReady(true);
      // re-arm any note reminders (OS keeps them, but cheap insurance after updates)
      for (const n of store.notes) {
        if (!n.deletedAt && n.remindAt && n.remindAt > Date.now()) await scheduleReminder(n);
      }
      if (store.prefs.journalPrompt) await scheduleJournalPrompt(true);
      void setupReminderCategory(); void scheduleOnThisDay(); void scheduleStreakRisk(); void scheduleWeeklyReport(); void scheduleReview();
      // auto-create today's journal entry once per day
      if (store.prefs.dailyNoteAuto && !journalEntryFor(store.notes)) {
        store.createNote({
          folder: JOURNAL_FOLDER,
          title: new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }),
          body: `## ${promptOfDay()}\n\n${JOURNAL_CARD_BODY}`,
        });
      }
    });
    // flush pending debounced writes when the app backgrounds; auto re-lock on resume
    let bgAt = 0;
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "background" || s === "inactive") { bgAt = Date.now(); void store.flushPersist(); }
      if (s === "active") {
        const mins = store.prefs.appLockTimeout ?? 0;
        if (mins > 0 && bgAt && Date.now() - bgAt > mins * 60_000) { setUnlocked(false); Clipboard.setStringAsync("").catch(() => {}); }
      }
    });
    // deep-link notification taps to the relevant note / journal entry
    const unsubTap = onNotificationTap(async (data) => {
      if (data?.actionIdentifier === "done" && data.noteId) {
        const n = store.note(data.noteId);
        if (n?.remindAt != null) { await cancelReminder(n.id); store.updateNote(n.id, { remindAt: null }); }
        return;
      }
      if (data?.actionIdentifier === "snooze" && data.noteId) {
        const n = store.note(data.noteId);
        if (n) {
          const at = Date.now() + 3600_000;
          await cancelReminder(n.id);
          await scheduleReminder({ ...n, remindAt: at, remindRepeat: null });
          store.updateNote(n.id, { remindAt: at, remindRepeat: null });
        }
        return;
      }
      if (data?.onThisDay) {
        const now = new Date();
        const match = store.notes.find((n) => { const d = new Date(n.createdAt); return !n.deletedAt && d.getMonth() === now.getMonth() && d.getDate() === now.getDate() && d.getFullYear() < now.getFullYear(); });
        if (match) router.push(`/note/${match.id}`);
        return;
      }
      if (data?.streakRisk) { router.push("/"); return; }
      if (data?.weeklyReport) { router.push("/settings"); return; }
      if (data?.review) {
        const old = store.notes.filter((n) => !n.deletedAt && !n.archivedAt && !n.incognito && Date.now() - n.updatedAt > 7 * 86400_000 && n.body.trim().length > 50);
        if (old.length) { const pick = old[Math.floor(Math.random() * old.length)]; router.push(`/note/${pick.id}`); return; }
        router.push("/"); return;
      }
      if (data?.noteId) { router.push(`/note/${data.noteId}`); return; }
      if (data?.journal) {
        const existing = journalEntryFor(store.notes);
        if (existing) { router.push(`/note/${existing.id}`); return; }
        const n = store.createNote({
          folder: JOURNAL_FOLDER,
          title: new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }),
          body: `## ${promptOfDay()}\n\n${JOURNAL_CARD_BODY}`,
        });
        router.push(`/note/${n.id}`);
      }
    });
    return () => { sub.remove(); unsubTap(); };
  }, []);
  const needsLock = ready && !!store.prefs.passcodeHash && !unlocked;
  return (
    <GestureHandlerRootView style={{ flex: 1, alignItems: "center", justifyContent: "center", overflow: "hidden", backgroundColor: t.bg }}>
      <View style={{ width: width / zoom, height: height / zoom, transform: [{ scale: zoom }] }}>
      <SnackbarProvider>
      <StatusBar style={t.dark ? "light" : "dark"} />
      {needsLock && <LockScreen expectedHash={store.prefs.passcodeHash} salt={store.prefs.pinSalt} onUnlock={() => setUnlocked(true)} />}
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: t.bg },
        }}
      >
      <Stack.Screen name="index" />
      <Stack.Screen name="note/[id]" options={{ presentation: "modal" }} />
      <Stack.Screen name="new" />
      <Stack.Screen name="trash" />
      <Stack.Screen name="settings" />
      </Stack>
      </SnackbarProvider>
      </View>
    </GestureHandlerRootView>
  );
}
