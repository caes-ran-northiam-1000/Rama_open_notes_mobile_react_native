import React, { useCallback, useEffect, useRef, useState } from "react";
import { AppState, View, Text, Pressable } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useTheme, useHeaderInset } from "../lib/hooks";
import { STRINGS } from "../lib/strings";
import { useStore } from "../lib/useStore";

const DURATIONS = [15, 25, 45, 60];

/** Pomodoro focus timer — sprint timer with optional word-goal tie-in. */
export default function FocusScreen() {
  const t = useTheme();
  const headerInset = useHeaderInset();
  const store = useStore();
  const [mins, setMins] = useState(25);
  const [secs, setSecs] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(false);
  const deadline = useRef<number | null>(null);
  const iv = useRef<ReturnType<typeof setInterval> | null>(null);

  const [wordsToday, setWordsToday] = useState(0);
  useEffect(() => {
    const now = Date.now();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- derived metric, one-shot per store change
    setWordsToday(store.notes.filter((n) => !n.deletedAt && now - n.updatedAt < 86400_000)
      .reduce((a, n) => a + (n.body.trim() ? n.body.trim().split(/\s+/).length : 0), 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.rev]);
  const goal = store.prefs.wordGoal ?? 0;

  const stopTicker = useCallback(() => {
    if (iv.current !== null) {
      clearInterval(iv.current);
      iv.current = null;
    }
  }, []);

  const syncRemaining = useCallback(() => {
    if (deadline.current === null) return false;
    const remaining = Math.min(mins * 60, Math.max(0, Math.ceil((deadline.current - Date.now()) / 1000)));
    setSecs(remaining);
    if (remaining === 0) {
      deadline.current = null;
      stopTicker();
      setRunning(false);
      setDone(true);
      return true;
    }
    return false;
  }, [mins, stopTicker]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") syncRemaining();
    });
    return () => {
      sub.remove();
      stopTicker();
    };
  }, [stopTicker, syncRemaining]);

  const start = () => {
    if (running) {
      if (!syncRemaining()) {
        deadline.current = null;
        stopTicker();
        setRunning(false);
      }
      return;
    }
    const total = mins * 60;
    const remaining = done || secs <= 0 ? total : secs;
    if (done || secs <= 0) setSecs(total);
    deadline.current = Date.now() + remaining * 1000;
    stopTicker();
    setDone(false);
    setRunning(true);
    syncRemaining();
    iv.current = setInterval(syncRemaining, 1000);
  };
  const reset = () => {
    deadline.current = null;
    stopTicker();
    setRunning(false);
    setDone(false);
    setSecs(mins * 60);
  };

  const mm = String(Math.floor(secs / 60)).padStart(2, "0");
  const ss = String(secs % 60).padStart(2, "0");
  const frac = Math.min(1, Math.max(0, 1 - secs / (mins * 60)));

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, alignItems: "center", justifyContent: "center", padding: 24 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Go back"
        onPress={() => router.back()}
        style={{ position: "absolute", top: headerInset + 8, left: 20 }}
        hitSlop={10}
      >
        <Ionicons name="chevron-back" size={26} color={t.text} />
      </Pressable>
      <Text accessibilityRole="header" style={{ color: t.sub, fontSize: 13, letterSpacing: 2, fontWeight: "700" }}>{STRINGS.focusTitle}</Text>
      <View style={{ width: 220, height: 220, borderRadius: 110, borderWidth: 6, borderColor: t.border, alignItems: "center", justifyContent: "center", marginVertical: 28, overflow: "hidden" }}>
        <View style={{ position: "absolute", bottom: 0, left: 0, right: 0, height: 220 * frac, backgroundColor: t.accent + "22" }} />
        <Text
          accessibilityRole="timer"
          accessibilityLabel={`${mm} minutes and ${ss} seconds remaining${done ? ", complete" : running ? ", running" : ", paused"}`}
          style={{ color: done ? t.accent : t.text, fontSize: 52, fontWeight: "800", fontVariant: ["tabular-nums"] }}
        >{mm}:{ss}</Text>
        <Text accessibilityLiveRegion={done ? "polite" : "none"} style={{ color: t.sub, fontSize: 12, marginTop: 4 }}>{done ? "Done — take a break" : running ? "Focusing…" : "Paused"}</Text>
      </View>
      <View accessibilityRole="radiogroup" accessibilityLabel="Timer duration" style={{ flexDirection: "row", gap: 8, marginBottom: 20 }}>
        {DURATIONS.map((d) => (
          <Pressable
            key={d}
            accessibilityRole="radio"
            accessibilityLabel={`${d} minute timer`}
            accessibilityHint="Changes the timer duration when paused"
            accessibilityState={{ checked: mins === d, disabled: running }}
            disabled={running}
            onPress={() => { if (!running) { setMins(d); setSecs(d * 60); setDone(false); } }}
            style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, borderWidth: 1, borderColor: mins === d ? t.accent : t.border, opacity: running ? 0.5 : 1 }}
          >
            <Text style={{ color: mins === d ? t.accent : t.sub, fontSize: 12, fontWeight: "600" }}>{d}m</Text>
          </Pressable>
        ))}
      </View>
      <View style={{ flexDirection: "row", gap: 14 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={running ? "Pause focus timer" : "Start or resume focus timer"}
          accessibilityState={{ selected: running }}
          onPress={start}
          style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: t.accent, alignItems: "center", justifyContent: "center" }}
        >
          <Ionicons name={running ? "pause" : "play"} size={26} color="#fff" />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Reset focus timer"
          accessibilityHint="Stops the timer and restores the selected duration"
          onPress={reset}
          style={{ width: 64, height: 64, borderRadius: 32, borderWidth: 1, borderColor: t.border, alignItems: "center", justifyContent: "center" }}
        >
          <Ionicons name="refresh" size={22} color={t.text} />
        </Pressable>
      </View>
      {goal > 0 && (
        <Text style={{ color: t.sub, fontSize: 12, marginTop: 24 }}>
          {wordsToday}/{goal} words today{wordsToday >= goal ? " ✓ goal reached" : ""}
        </Text>
      )}
    </View>
  );
}
