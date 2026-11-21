import "../../widget/QuickNoteWidget";
import React, { useEffect } from "react";
import { Stack, router } from "expo-router";
import { View, useWindowDimensions, AppState } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { StatusBar } from "expo-status-bar";
import { store } from "../lib/store";
import { useStore } from "../lib/useStore";
import { useTheme } from "../lib/hooks";
import { SnackbarProvider } from "../components/Snackbar";
import { LockScreen } from "../components/LockScreen";
import { scheduleReminder, scheduleJournalPrompt, onNotificationTap } from "../lib/notifications";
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
    });
    // flush pending debounced writes when the app backgrounds
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "background" || s === "inactive") void store.flushPersist();
    });
    // deep-link notification taps to the relevant note / journal entry
    const unsubTap = onNotificationTap((data) => {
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
      {needsLock && <LockScreen expectedHash={store.prefs.passcodeHash} onUnlock={() => setUnlocked(true)} />}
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
