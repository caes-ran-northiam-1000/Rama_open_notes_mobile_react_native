import React, { useRef, useState } from "react";
import { View, Text, Pressable, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../lib/hooks";
import { hashPasscode, legacyHashPasscode } from "../lib/cryptoNotes";
import * as LocalAuthentication from "expo-local-authentication";
import { STRINGS } from "../lib/strings";

/** Numeric PIN pad lock screen with salted hash + brute-force backoff. */
export function LockScreen({ expectedHash, salt = "", onUnlock }: { expectedHash: string; salt?: string; onUnlock: () => void }) {
  const t = useTheme();
  const [pin, setPin] = useState("");
  const [error, setError] = useState(false);
  const [waitLeft, setWaitLeft] = useState(0);
  const busy = useRef(false);
  const fails = useRef(0);

  const press = async (d: string) => {
    if (busy.current || pin.length >= 8 || waitLeft > 0) return;
    const next = pin + d;
    setPin(next); setError(false);
    if (next.length >= 4) {
      busy.current = true;
      const h = await hashPasscode(next, salt);
      const legacy = salt ? await legacyHashPasscode(next) : "";
      if (h === expectedHash || legacy === expectedHash) {
        // successful legacy login → caller may rehash; nothing else needed
        onUnlock(); return;
      }
      if (next.length < 8) { busy.current = false; return; }
      fails.current += 1;
      // exponential backoff: 1s, 2s, 4s … capped at 30s
      const delay = Math.min(30000, 1000 * 2 ** (fails.current - 1));
      setWaitLeft(Math.ceil(delay / 1000));
      const iv = setInterval(() => {
        setWaitLeft((w) => {
          if (w <= 1) { clearInterval(iv); return 0; }
          return w - 1;
        });
      }, 1000);
      setError(true); setPin("");
      busy.current = false;
    }
  };

  const back = () => { if (pin.length) { setPin(pin.slice(0, -1)); setError(false); } };

  const keys = ["1","2","3","4","5","6","7","8","9","","0","del"];
  return (
    <View style={[styles.root, { backgroundColor: t.bg }]}>
      <Ionicons name="lock-closed" size={40} color={t.accent} />
      <Text style={{ color: t.text, fontSize: 18, fontWeight: "600", marginTop: 14 }}>{STRINGS.locked}</Text>
      <Pressable onPress={async () => {
        try {
          const ok = await LocalAuthentication.authenticateAsync({ promptMessage: "Unlock Rama Notes" });
          if (ok.success) onUnlock();
        } catch { /* biometric unavailable */ }
      }} style={{ marginTop: 10, alignItems: "center" }}>
        <Ionicons name="finger-print" size={30} color={t.accent} />
      </Pressable>
      <View style={styles.dots}>
        {[0,1,2,3,4,5,6,7].map((i) => (
          <View key={i} style={[styles.dot, {
            backgroundColor: i < pin.length ? (error ? t.danger : t.accent) : "transparent",
            borderColor: error ? t.danger : t.border,
          }]} />
        ))}
      </View>
      {error && <Text style={{ color: t.danger, fontSize: 13, marginTop: 6 }}>
        {waitLeft > 0 ? STRINGS.tooManyAttempts(waitLeft) : STRINGS.wrongPasscode}
      </Text>}
      <View style={styles.pad}>
        {keys.map((k, i) => (
          <Pressable key={i} disabled={!k || waitLeft > 0} onPress={() => k === "del" ? back() : press(k)}
            style={[styles.key, { backgroundColor: k ? t.card : "transparent", borderColor: t.border, opacity: !k || waitLeft > 0 ? 0.4 : 1 }]}>
            {k === "del"
              ? <Ionicons name="backspace-outline" size={22} color={t.text} />
              : <Text style={{ color: t.text, fontSize: 24 }}>{k}</Text>}
          </Pressable>
        ))}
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
