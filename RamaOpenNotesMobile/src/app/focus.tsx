import React, { useCallback, useEffect, useRef, useState } from "react";
import { AppState, View, Text, Pressable } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useTheme, useHeaderInset } from "../lib/hooks";
import { STRINGS } from "../lib/strings";
import { useStore } from "../lib/useStore";
import { cancelFocusCompletion, scheduleFocusCompletion } from "../lib/notifications";
import {
  completeFocusSession, createFocusSession, normalizeFocusSession,
  pauseFocusSession, remainingFocusSeconds, startFocusSession,
  type FocusSession,
} from "../lib/focusSession";

const DURATIONS = [15, 25, 45, 60];
const FOCUS_SESSION_KEY = "@rama/focus-session/v1";

function currentTimeMs(): number { return Date.now(); }

function storeFocusSession(session: FocusSession): void {
  void AsyncStorage.setItem(FOCUS_SESSION_KEY, JSON.stringify(session)).catch(() => {});
}

/** Pomodoro timer backed by an absolute deadline and a persisted session. */
export default function FocusScreen() {
  const t = useTheme();
  const headerInset = useHeaderInset();
  const store = useStore();
  const [mins, setMins] = useState(25);
  const [secs, setSecs] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const deadline = useRef<number | null>(null);
  const iv = useRef<ReturnType<typeof setInterval> | null>(null);

  const [wordsToday, setWordsToday] = useState(0);
  useEffect(() => {
    const now = Date.now();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- derived metric follows the external notes store
    setWordsToday(store.notes.filter((n) =>
      n.deletedAt == null && n.archivedAt == null && !n.locked && !n.incognito && n.updatedAt <= now && now - n.updatedAt < 86400_000)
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
    const now = Date.now();
    const remaining = Math.max(0, Math.ceil((deadline.current - now) / 1000));
    setSecs(remaining);
    if (remaining === 0) {
      const session = completeFocusSession({
        version: 1, durationSeconds: mins * 60, remainingSeconds: 0,
        status: "running", deadlineAt: deadline.current, updatedAt: now,
      }, now);
      deadline.current = null;
      stopTicker();
      setRunning(false);
      setDone(true);
      storeFocusSession(session);
      void cancelFocusCompletion();
      return true;
    }
    return false;
  }, [mins, stopTicker]);

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(FOCUS_SESSION_KEY).then((raw) => {
      if (!active || !raw) return;
      let parsed: unknown;
      try { parsed = JSON.parse(raw); } catch { return; }
      const session = normalizeFocusSession(parsed, Date.now());
      if (!session) return;
      setMins(Math.round(session.durationSeconds / 60));
      const remaining = remainingFocusSeconds(session, Date.now());
      setSecs(remaining);
      if (session.status === "running" && remaining > 0) {
        deadline.current = session.deadlineAt;
        setRunning(true);
        if (session.deadlineAt !== null) void scheduleFocusCompletion(session.deadlineAt);
      } else if (session.status === "running" || session.status === "completed") {
        setDone(true);
        void cancelFocusCompletion();
        storeFocusSession(completeFocusSession(session, Date.now()));
      }
    }).catch(() => {}).finally(() => {
      if (active) setHydrated(true);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!hydrated || !running) return;
    stopTicker();
    iv.current = setInterval(syncRemaining, 1000);
    return stopTicker;
  }, [hydrated, running, stopTicker, syncRemaining]);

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
    if (!hydrated) return;
    const now = Date.now();
    if (running) {
      const current: FocusSession = {
        version: 1, durationSeconds: mins * 60, remainingSeconds: secs,
        status: "running", deadlineAt: deadline.current, updatedAt: now,
      };
      const paused = pauseFocusSession(current, now);
      void cancelFocusCompletion();
      deadline.current = null;
      setSecs(paused.remainingSeconds);
      setRunning(false);
      setDone(paused.status === "completed");
      storeFocusSession(paused);
      return;
    }
    const initial = createFocusSession(mins * 60, now);
    const prepared = { ...initial, remainingSeconds: done || secs <= 0 ? mins * 60 : secs };
    const next = startFocusSession(prepared, now);
    deadline.current = next.deadlineAt;
    setSecs(next.remainingSeconds);
    setDone(false);
    setRunning(true);
    storeFocusSession(next);
    if (next.deadlineAt !== null) void scheduleFocusCompletion(next.deadlineAt);
  };

  const reset = () => {
    if (!hydrated) return;
    deadline.current = null;
    stopTicker();
    setRunning(false);
    setDone(false);
    setSecs(mins * 60);
    storeFocusSession(createFocusSession(mins * 60, Date.now()));
    void cancelFocusCompletion();
  };

  const selectDuration = (duration: number) => {
    if (running || !hydrated) return;
    setMins(duration);
    setSecs(duration * 60);
    setDone(false);
    storeFocusSession(createFocusSession(duration * 60, currentTimeMs()));
    void cancelFocusCompletion();
  };

  const mm = String(Math.floor(secs / 60)).padStart(2, "0");
  const ss = String(secs % 60).padStart(2, "0");
  const frac = Math.min(1, Math.max(0, 1 - secs / (mins * 60)));

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, alignItems: "center", justifyContent: "center", padding: 24 }}>
      <Pressable
        accessibilityRole="button" accessibilityLabel="Go back"
        onPress={() => router.back()}
        style={{ position: "absolute", top: headerInset + 8, left: 20 }} hitSlop={10}
      >
        <Ionicons name="chevron-back" size={22} color={t.text} />
      </Pressable>
      <Text accessibilityRole="header" style={{ color: t.sub, fontSize: 13, letterSpacing: 2, fontWeight: "700" }}>{STRINGS.focusTitle}</Text>
      <View style={{ width: 220, height: 220, borderRadius: 110, borderWidth: 6, borderColor: t.border, alignItems: "center", justifyContent: "center", marginVertical: 28, overflow: "hidden" }}>
        <View style={{ position: "absolute", bottom: 0, left: 0, right: 0, height: 220 * frac, backgroundColor: t.accent + "22" }} />
        <Text
          accessibilityRole="timer"
          accessibilityLabel={hydrated ? (mm + " minutes and " + ss + " seconds remaining" + (done ? ", complete" : running ? ", running" : ", paused")) : "Restoring focus session"}
          style={{ color: done ? t.accent : t.text, fontSize: 52, fontWeight: "800", fontVariant: ["tabular-nums"] }}
        >{hydrated ? (mm + ":" + ss) : "--:--"}</Text>
        <Text accessibilityLiveRegion={done ? "polite" : "none"} style={{ color: t.sub, fontSize: 12, marginTop: 4 }}>{done ? "Done — take a break" : running ? "Focusing…" : "Paused"}</Text>
      </View>
      <View accessibilityRole="radiogroup" accessibilityLabel="Timer duration" style={{ flexDirection: "row", gap: 8, marginBottom: 20 }}>
        {DURATIONS.map((d) => (
          <Pressable
            key={d} accessibilityRole="radio" accessibilityLabel={d + " minute timer"}
            accessibilityHint="Changes the timer duration when paused"
            accessibilityState={{ checked: mins === d, disabled: running || !hydrated }}
            disabled={running || !hydrated}
            onPress={() => selectDuration(d)}
            style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, borderWidth: 1, borderColor: mins === d ? t.accent : t.border, opacity: running || !hydrated ? 0.5 : 1 }}
          >
            <Text style={{ color: mins === d ? t.accent : t.sub, fontSize: 12, fontWeight: "600" }}>{d}m</Text>
          </Pressable>
        ))}
      </View>
      <View style={{ flexDirection: "row", gap: 14 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={running ? "Pause focus timer" : "Start or resume focus timer"}
          accessibilityState={{ selected: running, disabled: !hydrated }}
          disabled={!hydrated} onPress={start}
          style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: t.accent, alignItems: "center", justifyContent: "center", opacity: hydrated ? 1 : 0.5 }}
        >
          <Ionicons name={running ? "pause" : "play"} size={26} color={t.accentText} />
        </Pressable>
        <Pressable
          accessibilityRole="button" accessibilityLabel="Reset focus timer"
          accessibilityHint="Stops the timer and restores the selected duration"
          accessibilityState={{ disabled: !hydrated }}
          disabled={!hydrated} onPress={reset}
          style={{ width: 64, height: 64, borderRadius: 32, borderWidth: 1, borderColor: t.border, alignItems: "center", justifyContent: "center", opacity: hydrated ? 1 : 0.5 }}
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
