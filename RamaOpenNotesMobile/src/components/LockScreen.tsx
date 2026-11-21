import React, { useRef, useState } from "react";
import { View, Text, Pressable, StyleSheet } from "react-native";
import * as Crypto from "expo-crypto";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../lib/hooks";

export async function hashPasscode(pin: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, "rama:" + pin);
}

/** Numeric PIN pad lock screen. */
export function LockScreen({ expectedHash, onUnlock }: { expectedHash: string; onUnlock: () => void }) {
  const t = useTheme();
  const [pin, setPin] = useState("");
  const [error, setError] = useState(false);
  const busy = useRef(false);

  const press = async (d: string) => {
    if (busy.current || pin.length >= 8) return;
    const next = pin + d;
    setPin(next); setError(false);
    if (next.length >= 4) {
      busy.current = true;
      const h = await hashPasscode(next);
      if (h === expectedHash) { onUnlock(); return; }
      // keep collecting until 8 digits; wrong-prefix hashes just won't match
      if (next.length < 8) { busy.current = false; return; }
      setError(true); setPin("");
      busy.current = false;
    }
  };

  const back = () => { if (pin.length) { setPin(pin.slice(0, -1)); setError(false); } };

  const keys = ["1","2","3","4","5","6","7","8","9","","0","del"];
  return (
    <View style={[styles.root, { backgroundColor: t.bg }]}>
      <Ionicons name="lock-closed" size={40} color={t.accent} />
      <Text style={{ color: t.text, fontSize: 18, fontWeight: "600", marginTop: 14 }}>Rama Notes is locked</Text>
      <View style={styles.dots}>
        {[0,1,2,3,4,5,6,7].map((i) => (
          <View key={i} style={[styles.dot, {
            backgroundColor: i < pin.length ? (error ? t.danger : t.accent) : "transparent",
            borderColor: error ? t.danger : t.border,
          }]} />
        ))}
      </View>
      {error && <Text style={{ color: t.danger, fontSize: 13, marginTop: 6 }}>Wrong passcode</Text>}
      <View style={styles.pad}>
        {keys.map((k, i) => (
          <Pressable key={i} disabled={!k} onPress={() => k === "del" ? back() : press(k)}
            style={[styles.key, { backgroundColor: k ? t.card : "transparent", borderColor: t.border }]}>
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
