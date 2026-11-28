import React, { useCallback, useEffect, useRef, useState } from "react";
import { View, Text, Pressable, StyleSheet, AppState } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { usePathname } from "expo-router";
import { useTheme } from "../lib/hooks";
import { verifyPasscode, hashPasscode, newPinSalt } from "../lib/cryptoNotes";
import { createPinVerificationController, isPinVerificationAbort } from "../lib/pinVerification";
import {
  GLOBAL_PIN_BACKOFF_SCOPE,
  emptyPinBackoff,
  loadPinBackoff,
  normalizePinBackoff,
  recordPinBackoffFailure,
  remainingPinBackoffMs,
  savePinBackoff,
} from "../lib/pinBackoff";
import * as LocalAuthentication from "expo-local-authentication";
import { STRINGS } from "../lib/strings";

function scopeForPath(pathname: string): string {
  const id = /^\/note\/([^/]+)\/?$/.exec(pathname)?.[1];
  if (!id) return GLOBAL_PIN_BACKOFF_SCOPE;
  try { return `note:${decodeURIComponent(id)}`; } catch { return `note:${id}`; }
}

/** Numeric PIN pad lock screen with salted hash + persistent brute-force backoff. */
export function LockScreen({ expectedHash, salt = "", onUnlock, onRehash, lockScope }: {
  expectedHash: string; salt?: string; onUnlock: () => void;
  /** Called with a fresh pbkdf2 hash when a legacy hash verified — lets the
      caller migrate the stored hash. Do NOT use for note pinHash (it also
      seeds the note-content encryption key). */
  onRehash?: (newHash: string, newSalt: string) => void;
  /** Defaults to the current /note/:id scope, or global outside a note route. */
  lockScope?: string;
}) {
  const t = useTheme();
  const pathname = usePathname();
  const scope = lockScope ?? scopeForPath(pathname);
  const [pin, setPin] = useState("");
  const [error, setError] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [waitLeft, setWaitLeft] = useState(0);
  const [backoffReady, setBackoffReady] = useState(false);
  const [verification] = useState(() => createPinVerificationController(verifyPasscode));
  const backoff = useRef(emptyPinBackoff());
  const backoffReadyRef = useRef(false);
  const backoffTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const attemptFailed = useRef(false);
  const failedCandidate = useRef("");
  const pinRef = useRef("");
  const verifyingRef = useRef(false);
  const verificationGeneration = useRef(0);

  const syncBackoff = useCallback(function sync(state: typeof backoff.current) {
    const waitMs = remainingPinBackoffMs(state, Date.now());
    setWaitLeft(Math.ceil(waitMs / 1000));
    if (backoffTimer.current) clearTimeout(backoffTimer.current);
    backoffTimer.current = null;
    if (waitMs > 0) {
      backoffTimer.current = setTimeout(() => {
        backoffTimer.current = null;
        const refreshed = normalizePinBackoff(backoff.current, Date.now());
        backoff.current = refreshed;
        sync(refreshed);
      }, waitMs + 20);
    }
  }, []);

  const cancelVerification = useCallback(() => {
    verificationGeneration.current++;
    verification.cancel();
    verifyingRef.current = false;
  }, [verification]);

  useEffect(() => {
    let active = true;
    cancelVerification();
    setVerifying(false);
    backoffReadyRef.current = false;
    setBackoffReady(false);
    backoff.current = emptyPinBackoff();
    setWaitLeft(0); setError(false); setPin("");
    pinRef.current = ""; attemptFailed.current = false; failedCandidate.current = "";
    if (backoffTimer.current) clearTimeout(backoffTimer.current);
    backoffTimer.current = null;

    void loadPinBackoff(scope).then((state) => {
      if (!active) return;
      backoff.current = state;
      if (remainingPinBackoffMs(state, Date.now()) > 0) setError(true);
      syncBackoff(state);
      backoffReadyRef.current = true;
      setBackoffReady(true);
    });
    const appState = AppState.addEventListener("change", (state) => {
      if (state !== "active" || !active || !backoffReadyRef.current) return;
      const refreshed = normalizePinBackoff(backoff.current, Date.now());
      backoff.current = refreshed;
      syncBackoff(refreshed);
    });
    return () => {
      active = false;
      cancelVerification();
      backoffReadyRef.current = false;
      appState.remove();
      if (backoffTimer.current) clearTimeout(backoffTimer.current);
      backoffTimer.current = null;
    };
  }, [scope, syncBackoff, cancelVerification]);

  const resetBackoff = () => {
    const state = emptyPinBackoff();
    backoff.current = state;
    syncBackoff(state);
    void savePinBackoff(scope, state);
  };

  const registerFail = () => {
    const now = Date.now();
    const state = recordPinBackoffFailure(backoff.current, now);
    backoff.current = state;
    attemptFailed.current = false;
    failedCandidate.current = "";
    syncBackoff(state);
    setError(true); setPin(""); pinRef.current = "";
    void savePinBackoff(scope, state, now);
  };

  const press = (d: string) => {
    if (!backoffReadyRef.current || verifyingRef.current || pinRef.current.length >= 8) return;
    const now = Date.now();
    const current = normalizePinBackoff(backoff.current, now);
    backoff.current = current;
    if (remainingPinBackoffMs(current, now) > 0) {
      setError(true); syncBackoff(current); return;
    }
    const next = pinRef.current + d;
    pinRef.current = next; failedCandidate.current = ""; setPin(next); setError(false);
  };

  const submit = () => {
    const candidate = pinRef.current;
    if (!backoffReadyRef.current || verifyingRef.current || candidate.length < 4 ||
        candidate.length > 8 || failedCandidate.current === candidate) return;
    const now = Date.now();
    const current = normalizePinBackoff(backoff.current, now);
    backoff.current = current;
    if (remainingPinBackoffMs(current, now) > 0) {
      setError(true); syncBackoff(current); return;
    }

    const my = ++verificationGeneration.current;
    verifyingRef.current = true; setVerifying(true); setError(false);
    void (async () => {
      try {
        const res = await verification.submit(candidate, salt, expectedHash);
        if (my !== verificationGeneration.current || candidate !== pinRef.current) return;
        if (res.ok) {
          if (res.needsRehash) {
            const newSalt = newPinSalt();
            const newHash = await hashPasscode(candidate, newSalt);
            if (my !== verificationGeneration.current || candidate !== pinRef.current) return;
            onRehash?.(newHash, newSalt);
          }
          if (my !== verificationGeneration.current || candidate !== pinRef.current) return;
          resetBackoff();
          onUnlock();
          return;
        }

        // Preserve the existing failed-attempt/backoff transitions.
        attemptFailed.current = true;
        failedCandidate.current = candidate;
        setError(true);
        if (candidate.length === 8) registerFail();
      } catch (error) {
        if (my !== verificationGeneration.current || isPinVerificationAbort(error)) return;
        setError(true);
      } finally {
        if (my === verificationGeneration.current) {
          verifyingRef.current = false;
          setVerifying(false);
        }
      }
    })();
  };

  const back = () => {
    if (!backoffReadyRef.current || verifyingRef.current) return;
    const next = pinRef.current.slice(0, -1);
    pinRef.current = next; failedCandidate.current = ""; setPin(next); setError(false);
    // abandoning a failed attempt below 4 digits counts as a failed try
    if (attemptFailed.current && next.length < 4) registerFail();
  };

  const keys = ["1","2","3","4","5","6","7","8","9","submit","0","del"];
  return (
    <View accessibilityViewIsModal style={[styles.root, { backgroundColor: t.bg }]}>
      <Ionicons name="lock-closed" size={40} color={t.accent} />
      <Text accessibilityRole="header" style={{ color: t.text, fontSize: 18, fontWeight: "600", marginTop: 14 }}>{STRINGS.locked}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Unlock with biometrics"
        accessibilityHint="Authenticates using your device screen lock"
        onPress={async () => {
          try {
            const ok = await LocalAuthentication.authenticateAsync({ promptMessage: "Unlock Rama Notes" });
            if (ok.success) { cancelVerification(); resetBackoff(); onUnlock(); }
          } catch { /* biometric unavailable */ }
        }}
        hitSlop={8}
        style={{ marginTop: 10, alignItems: "center" }}
      >
        <Ionicons name="finger-print" size={30} color={t.accent} />
      </Pressable>
      <View
        accessible
        accessibilityLabel={`${pin.length} of 8 PIN digits entered${verifying ? ", verifying" : ""}`}
        style={styles.dots}
      >
        {[0,1,2,3,4,5,6,7].map((i) => (
          <View key={i} style={[styles.dot, {
            backgroundColor: i < pin.length ? (error ? t.danger : t.accent) : "transparent",
            borderColor: error ? t.danger : t.border,
          }]} />
        ))}
      </View>
      {error && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ color: t.danger, fontSize: 13, marginTop: 6 }}>
        {waitLeft > 0 ? STRINGS.tooManyAttempts(waitLeft) : STRINGS.wrongPasscode}
      </Text>}
      <View style={styles.pad}>
        {keys.map((k, i) => {
          const isSubmit = k === "submit";
          const disabled = !backoffReady || waitLeft > 0 || verifying || (isSubmit
            ? pin.length < 4 || failedCandidate.current === pin
            : k === "del" ? pin.length === 0 : pin.length >= 8);
          const label = isSubmit ? "Verify PIN" : k === "del" ? "Delete last PIN digit" : `PIN digit ${k}`;
          const hint = isSubmit ? "Submits the entered PIN for verification"
            : k === "del" ? "Removes the last digit entered" : "Adds a digit to the PIN";
          return (
            <Pressable
              key={i}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityHint={hint}
              accessibilityState={{ disabled, busy: isSubmit && verifying }}
              onPress={() => isSubmit ? submit() : k === "del" ? back() : press(k)}
              style={[styles.key, { backgroundColor: t.card, borderColor: t.border, opacity: disabled ? 0.4 : 1 }]}
            >
              {isSubmit
                ? <Ionicons name="checkmark-outline" size={26} color={t.text} />
                : k === "del"
                  ? <Ionicons name="backspace-outline" size={22} color={t.text} />
                  : <Text style={{ color: t.text, fontSize: 24 }}>{k}</Text>}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  dots: { flexDirection: "row", gap: 10, marginTop: 18 },
  dot: { width: 12, height: 12, borderRadius: 6, borderWidth: 1.5 },
  pad: { flexDirection: "row", flexWrap: "wrap", width: 280, marginTop: 30, justifyContent: "center", rowGap: 12 },
  key: { width: 78, height: 78, borderRadius: 39, alignItems: "center", justifyContent: "center", borderWidth: StyleSheet.hairlineWidth },
});
