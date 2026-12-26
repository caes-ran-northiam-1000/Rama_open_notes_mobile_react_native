import React, { useMemo, useState } from "react";
import { View, Text, Pressable, useWindowDimensions } from "react-native";
import { PillScrollView as ScrollView } from "../components/PillScroll";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import Svg, { Circle, Line } from "react-native-svg";
import { useStore } from "../lib/useStore";
import { useTheme, useHeaderInset } from "../lib/hooks";
import { STRINGS } from "../lib/strings";
import type { Note } from "../lib/types";

/** Local graph view — notes as nodes clustered by folder, edges for shared tags. */
export default function GraphScreen() {
  const store = useStore();
  const t = useTheme();
  const headerInset = useHeaderInset();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const [plot, setPlot] = useState({ width: 0, height: 0 });
  const W = Math.max(240, Math.min(720, plot.width > 0 ? plot.width - 24 : windowWidth - 24));
  const H = Math.max(320, Math.min(640, plot.height > 0 ? plot.height - 24 : windowHeight * 0.58));

  const { nodes, edges } = useMemo(() => {
    const notes = store.activeNotes().filter((n) => !n.locked && !n.fileName && !n.incognito).slice(0, 60);
    if (!notes.length) return { nodes: [] as { n: Note; x: number; y: number }[], edges: [] as { x1: number; y1: number; x2: number; y2: number }[] };
    const folders = [...new Set(notes.map((n) => n.folder || "—"))];
    const ringX = Math.min(160, W * 0.32);
    const ringY = Math.min(180, H * 0.32);
    // cluster centers: folders arranged in a ring
    const centers = new Map<string, { x: number; y: number }>();
    folders.forEach((f, i) => {
      const a = (i / folders.length) * Math.PI * 2 - Math.PI / 2;
      centers.set(f, { x: W / 2 + Math.cos(a) * ringX, y: H / 2 + Math.sin(a) * ringY });
    });
    const nodes = notes.map((n, i) => {
      const c = centers.get(n.folder || "—")!;
      const a = (i * 2.399) % (Math.PI * 2); // golden-angle scatter
      const r = 18 + (i % 5) * 9;
      return { n, x: Math.min(W - 14, Math.max(14, c.x + Math.cos(a) * r)), y: Math.min(H - 14, Math.max(14, c.y + Math.sin(a) * r)) };
    });
    // edges: shared tags (cap 80)
    const edges: { x1: number; y1: number; x2: number; y2: number }[] = [];
    const byTag = new Map<string, number[]>();
    nodes.forEach((nd, i) => nd.n.tags.forEach((tg) => {
      const arr = byTag.get(tg) ?? []; arr.push(i); byTag.set(tg, arr);
    }));
    for (const idxs of byTag.values()) {
      for (let a = 0; a < idxs.length && edges.length < 80; a++)
        for (let b = a + 1; b < idxs.length && edges.length < 80; b++)
          edges.push({ x1: nodes[idxs[a]].x, y1: nodes[idxs[a]].y, x2: nodes[idxs[b]].x, y2: nodes[idxs[b]].y });
    }
    return { nodes, edges };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.rev, W, H]);

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <View style={{ paddingTop: headerInset, paddingHorizontal: 16, paddingBottom: 5 }}>
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={() => router.back()} hitSlop={10} style={{ minWidth: 34, minHeight: 32, alignItems: "center", justifyContent: "center" }}><Ionicons name="chevron-back" size={22} color={t.text} /></Pressable>
          <Text accessibilityRole="header" style={{ color: t.text, fontSize: 18, fontWeight: "700", marginLeft: 8, flex: 1 }} numberOfLines={1}>{STRINGS.graphTitle}</Text>
        </View>
        <Text style={{ color: t.sub, fontSize: 12, marginLeft: 32, marginTop: 2 }}>{nodes.length} notes · lines = shared tags</Text>
      </View>
      <View
        style={{ flex: 1 }}
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          setPlot((prev) => prev.width === width && prev.height === height ? prev : { width, height });
        }}
      >
        <ScrollView contentContainerStyle={{ alignItems: "center" }}>
          <Svg width={W} height={H} style={{ backgroundColor: t.card, borderRadius: 16, margin: 12 }}>
            {edges.map((e, i) => <Line key={i} x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2} stroke={t.accent} strokeOpacity={0.15} strokeWidth={1} />)}
            {nodes.map(({ n, x, y }) => (
              <Circle
                key={n.id}
                accessible
                accessibilityLabel={`Open ${n.title || "Untitled"}${n.pinned ? ", pinned note" : ""}`}
                cx={x}
                cy={y}
                r={n.pinned ? 7 : 5}
                fill={n.pinned ? t.accent : t.sub}
                fillOpacity={0.8}
                onPress={() => router.push(`/note/${n.id}`)}
              />
            ))}
          </Svg>
          <Text accessibilityRole="header" style={{ color: t.sub, fontSize: 12, fontWeight: "700", paddingHorizontal: 12, paddingTop: 4 }}>Notes</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, padding: 12, justifyContent: "center" }}>
            {nodes.map(({ n }) => (
              <Pressable
                key={n.id}
                accessibilityRole="button"
                accessibilityLabel={`Open ${n.title || "Untitled"}${n.pinned ? ", pinned note" : ""}`}
                onPress={() => router.push(`/note/${n.id}`)}
                hitSlop={6}
              >
                <Text style={{ color: t.accent, fontSize: 11 }} numberOfLines={1}>{n.title || "Untitled"}</Text>
              </Pressable>
            ))}
          </View>
        </ScrollView>
      </View>
    </View>
  );
}
