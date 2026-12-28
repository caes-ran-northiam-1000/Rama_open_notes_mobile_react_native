import React from "react";
import { View, StyleSheet } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useTheme } from "../lib/hooks";

const FADE = 28;
const TOP_FADE = 52;

/** Soft edge-fade strips rendered over scrollable content (theme-bg tinted). */
export function EdgeFadeOverlay({ edges = ["top", "bottom"] }: { edges?: ("top" | "bottom" | "left" | "right")[] }) {
  const t = useTheme();
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {edges.includes("top") && (
        <LinearGradient
          colors={[t.bg, t.bg, t.bg + "D9", t.bg + "66", "transparent"]}
          locations={[0, 0.2, 0.42, 0.72, 1]}
          style={{ position: "absolute", top: 0, left: 0, right: 0, height: TOP_FADE }}
        />
      )}
      {edges.includes("bottom") && (
        <LinearGradient colors={["transparent", t.bg]} style={{ position: "absolute", bottom: 0, left: 0, right: 0, height: FADE }} />
      )}
      {edges.includes("left") && (
        <LinearGradient colors={[t.bg, "transparent"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ position: "absolute", top: 0, bottom: 0, left: 0, width: FADE }} />
      )}
      {edges.includes("right") && (
        <LinearGradient colors={["transparent", t.bg]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ position: "absolute", top: 0, bottom: 0, right: 0, width: FADE }} />
      )}
    </View>
  );
}
