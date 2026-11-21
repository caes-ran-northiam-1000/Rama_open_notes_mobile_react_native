import React, { createContext, useCallback, useContext, useRef, useState } from "react";
import { Text, Pressable, StyleSheet, Animated } from "react-native";
import { useTheme } from "../lib/hooks";

interface SnackbarCtx { show: (msg: string, actionLabel?: string, onAction?: () => void) => void }
const Ctx = createContext<SnackbarCtx>({ show: () => {} });
export const useSnackbar = () => useContext(Ctx);

export function SnackbarProvider({ children }: { children: React.ReactNode }) {
  const t = useTheme();
  const [msg, setMsg] = useState("");
  const [action, setAction] = useState<{ label: string; fn?: () => void } | null>(null);
  const [visible, setVisible] = useState(false);
  const [opacity] = useState(() => new Animated.Value(0));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const show = useCallback((m: string, label?: string, fn?: () => void) => {
    setMsg(m); setAction(label && fn ? { label, fn } : null); setVisible(true);
    Animated.timing(opacity, { toValue: 1, duration: 180, useNativeDriver: true }).start();
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      Animated.timing(opacity, { toValue: 0, duration: 200, useNativeDriver: true }).start(() => setVisible(false));
    }, 3200);
  }, [opacity]);

  return (
    <Ctx.Provider value={{ show }}>
      {children}
      {visible && (
        <Animated.View style={[styles.bar, { backgroundColor: t.dark ? "#E2E8F0" : "#0F172A", opacity, bottom: 24 }]}>
          <Text style={{ color: t.dark ? "#0F172A" : "#F8FAFC", fontSize: 14, flex: 1 }}>{msg}</Text>
          {action && (
            <Pressable onPress={() => { action.fn?.(); setVisible(false); opacity.setValue(0); }}>
              <Text style={{ color: t.accent, fontWeight: "700", fontSize: 14 }}>{action.label}</Text>
            </Pressable>
          )}
        </Animated.View>
      )}
    </Ctx.Provider>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: "absolute", left: 16, right: 16, borderRadius: 10,
    paddingHorizontal: 16, paddingVertical: 13, flexDirection: "row", alignItems: "center", gap: 12,
    elevation: 6, shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 8, shadowOffset: { width: 0, height: 3 },
  },
});
