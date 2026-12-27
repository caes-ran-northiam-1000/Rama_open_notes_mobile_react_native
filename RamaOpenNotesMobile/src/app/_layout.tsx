import React, { useEffect } from "react";
import { Stack, router } from "expo-router";
import { View, Text, Pressable, ActivityIndicator, useWindowDimensions, AppState, StyleSheet } from "react-native";
import * as Clipboard from "expo-clipboard";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { StatusBar } from "expo-status-bar";
import { store } from "../lib/store";
import { useStore } from "../lib/useStore";
import { useTheme } from "../lib/hooks";
import { SnackbarProvider } from "../components/Snackbar";
import { LockScreen } from "../components/LockScreen";
import { reconcileNoteReminders, scheduleReminder, scheduleJournalPrompt, onNotificationTap, consumeLastNotificationResponse, cancelReminder, setupReminderCategory, syncAmbientNotifications } from "../lib/notifications";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useAppFonts, applyFontPatch } from "../lib/fonts";
import { JOURNAL_FOLDER, JOURNAL_CARD_BODY, journalEntryFor, promptOfDay } from "../lib/journal";
import { requestAutoBackup, syncBackgroundBackupRegistration } from "../lib/backgroundTasks";
import { DiagnosticsBoundary } from "../components/DiagnosticsBoundary";

import { normalizeTextScale } from "../lib/textScale";
import { nowPlaying } from "../lib/nowPlaying";
import { isNoteVisibleInAudioLibrary } from "../lib/notePrivacy";
import { getRandomValues as expoGetRandomValues } from "expo-crypto";

// Install a platform cryptographic random source before any backup/key operation.
try {
  const runtime = globalThis as any;
  if (typeof runtime.crypto?.getRandomValues !== "function") {
    runtime.crypto = { ...(runtime.crypto ?? {}), getRandomValues: expoGetRandomValues };
  }
} catch {}

export default function RootLayout() {
  const t = useTheme();
  const textScale = useStore((s) => s.prefs.textScale);
  const passcodeHash = useStore((s) => s.prefs.passcodeHash);
  const pinSalt = useStore((s) => s.prefs.pinSalt);
  const persistenceError = useStore((s) => s.persistenceError);
  const storeRevision = useStore((s) => s.rev);
  const activeAudioNoteId = React.useSyncExternalStore(
    nowPlaying.subscribe,
    () => nowPlaying.get().track?.noteId ?? null,
    () => null,
  );
  const autoBackup = useStore((s) => s.prefs.autoBackup);
  const backupDirUri = useStore((s) => s.prefs.backupDirUri);
  const { width, height } = useWindowDimensions();
  const zoom = normalizeTextScale(textScale);
  const [unlocked, setUnlocked] = React.useState(false);
  const [ready, setReady] = React.useState(false);
  const [loadError, setLoadError] = React.useState(false);
  const [loadAttempt, setLoadAttempt] = React.useState(0);
  useAppFonts();
  useEffect(() => { applyFontPatch(); }, []);
  useEffect(() => {
    if (!activeAudioNoteId) return;
    const source = store.notes.find((note) => note.id === activeAudioNoteId);
    if (!source || !isNoteVisibleInAudioLibrary(source)) nowPlaying.stop();
  }, [storeRevision, activeAudioNoteId]);
  useEffect(() => {
    let active = true;
    void store.load().then(async () => {
      if (!active) return;
      setReady(true);
      void syncBackgroundBackupRegistration();
      void requestAutoBackup();
      await reconcileNoteReminders(store.notes);
      if (store.prefs.journalPrompt) await scheduleJournalPrompt(true);
      void setupReminderCategory(); void syncAmbientNotifications(store.prefs);
      if (store.prefs.dailyNoteAuto && !journalEntryFor(store.notes)) {
        store.createNote({
          folder: JOURNAL_FOLDER,
          title: new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }),
          body: `## ${promptOfDay()}\n\n${JOURNAL_CARD_BODY}`,
        });
      }
    }).catch(() => { if (active) setLoadError(true); });
    return () => { active = false; };
  }, [loadAttempt]);
  useEffect(() => {
    if (ready) void syncBackgroundBackupRegistration();
  }, [ready, autoBackup, backupDirUri]);
  useEffect(() => {
    // flush pending debounced writes when the app backgrounds; auto re-lock on resume
    let bgAt = 0;
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "background" || s === "inactive") { bgAt = Date.now(); void store.flushPersist().catch(() => {}); }
      if (s === "active") {
        void requestAutoBackup();
        const mins = store.prefs.appLockTimeout ?? 0;
        if (mins > 0 && bgAt && Date.now() - bgAt > mins * 60_000) { setUnlocked(false); Clipboard.setStringAsync("").catch(() => {}); }
      }
    });
    return () => sub.remove();
  }, []);
  useEffect(() => {
    // deep-link notification taps to the relevant note / journal entry
    const handleTap = async (data: Record<string, any>) => {
      await store.load();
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
        const match = store.notes.find((n) => { const d = new Date(n.createdAt); return !n.deletedAt && !n.archivedAt && !n.locked && !n.incognito && d.getMonth() === now.getMonth() && d.getDate() === now.getDate() && d.getFullYear() < now.getFullYear(); });
        if (match) router.push(`/note/${match.id}`);
        return;
      }
      if (data?.streakRisk) { router.push("/"); return; }
      if (data?.weeklyReport) { router.push("/stats"); return; }
      if (data?.review) { router.push("/review"); return; }
      if (data?.focusSession) { router.push("/focus"); return; }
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
    };
    const unsubTap = onNotificationTap((data) => { void handleTap(data).catch(() => {}); });
    void store.load().then(() => {
      const initial = consumeLastNotificationResponse();
      if (initial) void handleTap(initial).catch(() => {});
    }).catch(() => {});
    return () => unsubTap();
  }, []);
  const needsLock = ready && !!passcodeHash && !unlocked;
  return (
    <DiagnosticsBoundary componentCode="component.root">
    <SafeAreaProvider>
    <GestureHandlerRootView style={{ flex: 1, alignItems: "center", justifyContent: "center", overflow: "hidden", backgroundColor: t.bg }}>
      <View style={{ width: width / zoom, height: height / zoom, transform: [{ scale: zoom }] }}>
      <SnackbarProvider>
      <StatusBar style={t.dark ? "light" : "dark"} />
      {ready && !needsLock && persistenceError ? (
        <View
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={{ position: "absolute", left: 16, right: 16, bottom: 16, zIndex: 100, padding: 14, borderRadius: 12, backgroundColor: t.card, borderColor: t.border, borderWidth: StyleSheet.hairlineWidth, gap: 8 }}
        >
          <Text style={{ color: t.text, fontWeight: "600" }}>Recent changes could not be saved to device storage.</Text>
          <Text style={{ color: t.sub }}>Keep the app open and retry. Your latest changes are still in memory.</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Retry saving changes"
            onPress={() => { void store.flushPersist().catch(() => {}); }}
          >
            <Text style={{ color: t.accent, fontWeight: "700" }}>Retry</Text>
          </Pressable>
        </View>
      ) : null}
      {!ready ? (
        <View
          accessibilityRole={loadError ? "alert" : "progressbar"}
          accessibilityLabel={loadError ? "Notes could not be loaded" : "Loading notes"}
          accessibilityState={{ busy: !loadError }}
          style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 12 }}
        >
          {loadError ? <>
            <Text style={{ color: t.text }}>Could not open your notes.</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Try again"
              accessibilityHint="Retries loading your notes"
              onPress={() => { setLoadError(false); setLoadAttempt((v) => v + 1); }}
            >
              <Text style={{ color: t.accent }}>Try again</Text>
            </Pressable>
          </> : <ActivityIndicator accessibilityLabel="Loading notes" color={t.accent} />}
        </View>
      ) : needsLock ? (
        <LockScreen expectedHash={passcodeHash} salt={pinSalt} lockScope="global"
          onUnlock={() => setUnlocked(true)}
          onRehash={(h, salt) => { void store.changePasscode(h, salt); }} />
      ) : (
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: t.bg },
          }}
        >
        <Stack.Screen name="index" />
        <Stack.Screen name="note/[id]" options={{ presentation: "card" }} />
        <Stack.Screen name="new" />
        <Stack.Screen name="trash" />
        <Stack.Screen name="settings" />
        <Stack.Screen name="voice" options={{ presentation: "card" }} />
        <Stack.Screen name="folders" options={{ presentation: "card" }} />
        <Stack.Screen name="calendar" options={{ presentation: "card" }} />
        <Stack.Screen name="kanban" options={{ presentation: "card" }} />
        <Stack.Screen name="tasks" options={{ presentation: "card" }} />
        <Stack.Screen name="graph" options={{ presentation: "card" }} />
        <Stack.Screen name="dupes" options={{ presentation: "card" }} />
        <Stack.Screen name="focus" options={{ presentation: "card" }} />
        <Stack.Screen name="review" options={{ presentation: "card" }} />
        <Stack.Screen name="stats" options={{ presentation: "card" }} />
        <Stack.Screen name="insights" options={{ presentation: "card" }} />
        <Stack.Screen name="collections" options={{ presentation: "card" }} />
        <Stack.Screen name="tag-manager" options={{ presentation: "card" }} />
        </Stack>
      )}
      </SnackbarProvider>
      </View>
    </GestureHandlerRootView>
    </SafeAreaProvider>
    </DiagnosticsBoundary>
  );
}
