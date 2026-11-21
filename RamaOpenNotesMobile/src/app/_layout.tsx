import "../../widget/QuickNoteWidget";
import React, { useEffect } from "react";
import { Stack } from "expo-router";
import { View, useWindowDimensions } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { StatusBar } from "expo-status-bar";
import { store } from "../lib/store";
import { useStore } from "../lib/useStore";
import { useTheme } from "../lib/hooks";
import { SnackbarProvider } from "../components/Snackbar";
import { LockScreen } from "../components/LockScreen";
import { scheduleReminder } from "../lib/notifications";
import { useAppFonts, applyFontPatch } from "../lib/fonts";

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
    });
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
        {needsLock && <LockScreen expectedHash={store.prefs.passcodeHash} onUnlock={() => setUnlocked(true)} />}
      <Stack.Screen name="index" />
        {needsLock && <LockScreen expectedHash={store.prefs.passcodeHash} onUnlock={() => setUnlocked(true)} />}
      <Stack.Screen name="note/[id]" options={{ presentation: "modal" }} />
        {needsLock && <LockScreen expectedHash={store.prefs.passcodeHash} onUnlock={() => setUnlocked(true)} />}
      <Stack.Screen name="trash" />
        {needsLock && <LockScreen expectedHash={store.prefs.passcodeHash} onUnlock={() => setUnlocked(true)} />}
      <Stack.Screen name="settings" />
      </Stack>
      </SnackbarProvider>
      </View>
    </GestureHandlerRootView>
  );
}
