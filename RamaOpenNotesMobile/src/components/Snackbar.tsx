import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Text, Pressable, StyleSheet, Animated } from "react-native";
import { useTheme } from "../lib/hooks";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useReduceMotion } from "./Animated";

interface SnackbarCtx { show: (msg: string, actionLabel?: string, onAction?: () => void) => void }
const Ctx = createContext<SnackbarCtx>({ show: () => {} });
export const useSnackbar = () => useContext(Ctx);

export function SnackbarProvider({ children }: { children: React.ReactNode }) {
  const t = useTheme();
  const bottomInset = useSafeAreaInsets().bottom;
  const reduceMotion = useReduceMotion();
  const [msg, setMsg] = useState("");
  const [action, setAction] = useState<{ label: string; fn?: () => void } | null>(null);
  const [visible, setVisible] = useState(false);
  const [opacity] = useState(() => new Animated.Value(0));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hide = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    opacity.stopAnimation();
    opacity.setValue(0);
    setVisible(false);
  }, [opacity]);

  const animateOpacity = useCallback((toValue: number, duration: number, onFinished?: () => void) => {
    opacity.stopAnimation();
    if (reduceMotion) {
      opacity.setValue(toValue);
      onFinished?.();
      return;
    }
    Animated.timing(opacity, { toValue, duration, useNativeDriver: true }).start(({ finished }) => {
      if (finished) onFinished?.();
    });
  }, [opacity, reduceMotion]);

  useEffect(() => () => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    opacity.stopAnimation();
  }, [opacity]);

  const show = useCallback((m: string, label?: string, fn?: () => void) => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    setMsg(m); setAction(label && fn ? { label, fn } : null); setVisible(true);
    animateOpacity(1, 180);
    timer.current = setTimeout(() => {
      timer.current = null;
      animateOpacity(0, 200, () => setVisible(false));
    }, 3200);
  }, [animateOpacity]);

  return (
    <Ctx.Provider value={{ show }}>
      {children}
      {visible && (
        <Animated.View style={[styles.bar, { backgroundColor: t.dark ? t.card : "#2A2A3A", borderColor: t.dark ? t.border : "transparent", borderWidth: t.dark ? StyleSheet.hairlineWidth : 0, opacity, bottom: Math.max(bottomInset, 12) + 12 }]}>
          <Text
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
            style={{ color: t.dark ? t.text : "#FFFFFF", fontSize: 14, flex: 1 }}
          >
            {msg}
          </Text>
          {action && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={action.label}
              hitSlop={8}
              onPress={() => { hide(); action.fn?.(); }}
            >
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
    position: "absolute", left: 16, right: 16, borderRadius: 10, bottom: 24,
    paddingHorizontal: 16, paddingVertical: 13, flexDirection: "row", alignItems: "center", gap: 12,
    elevation: 6, shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 8, shadowOffset: { width: 0, height: 3 },
  },
});
