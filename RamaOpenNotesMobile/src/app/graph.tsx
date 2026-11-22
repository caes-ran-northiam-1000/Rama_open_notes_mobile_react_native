import React, { useMemo } from "react";
import { View, Text, Pressable, StyleSheet, ScrollView } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import Svg, { Circle, Line } from "react-native-svg";
import { useStore } from "../lib/useStore";
import { useTheme } from "../lib/hooks";
import { STRINGS } from "../lib/strings";

/** Local graph view — notes as nodes clustered by folder, edges for shared tags. */
export default function GraphScreen() {
  const store = useStore();
  const t = useTheme();
  const W = 360, H = 480;

  const { nodes, edges } = useMemo(() => {
    const notes = store.activeNotes().filter((n) => !n.locked && !n.fileName).slice(0, 60);
    if (!notes.length) return { nodes: [] as any[], edges: [] as any[] };
    const folders = [...new Set(notes.map((n) => n.folder || "—"))];
    // cluster centers: folders arranged in a ring
    const centers = new Map<string, { x: number; y: number }>();
    folders.forEach((f, i) => {
      const a = (i / folders.length) * Math.PI * 2 - Math.PI / 2;
      centers.set(f, { x: W / 2 + Math.cos(a) * 120, y: H / 2 + Math.sin(a) * 150 });
    });
    const nodes = notes.map((n, i) => {
      const c = centers.get(n.folder || "—")!;
      const a = (i * 2.399) % (Math.PI * 2); // golden-angle scatter
      const r = 18 + (i % 5) * 9;
      return { n, x: Math.min(W - 14, Math.max(14, c.x + Math.cos(a) * r)), y: Math.min(H - 14, Math.max(14, c.y + Math.sin(a) * r)) };
    });
    // edges: shared tags (cap 80)
    const edges: any[] = [];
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
  }, [store.rev]);

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingTop: 56, paddingHorizontal: 16, paddingBottom: 8 }}>
        <Pressable onPress={() => router.back()} hitSlop={10}><Ionicons name="chevron-back" size={24} color={t.text} /></Pressable>
        <Text style={{ color: t.text, fontSize: 18, fontWeight: "700", marginLeft: 8 }}>{STRINGS.graphTitle}</Text>
        <Text style={{ color: t.sub, fontSize: 12, marginLeft: 8 }}>{nodes.length} notes · lines = shared tags</Text>
      </View>
      <ScrollView contentContainerStyle={{ alignItems: "center" }}>
        <Svg width={W} height={H} style={{ backgroundColor: t.card, borderRadius: 16, margin: 12 }}>
          {edges.map((e, i) => <Line key={i} x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2} stroke={t.accent} strokeOpacity={0.15} strokeWidth={1} />)}
          {nodes.map(({ n, x, y }) => (
            <Circle key={n.id} cx={x} cy={y} r={n.pinned ? 7 : 5}
              fill={n.pinned ? t.accent : t.sub} fillOpacity={0.8}
              onPress={() => router.push(`/note/${n.id}`)} />
          ))}
        </Svg>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, padding: 12, justifyContent: "center" }}>
          {nodes.slice(0, 30).map(({ n }) => (
            <Pressable key={n.id} onPress={() => router.push(`/note/${n.id}`)}>
              <Text style={{ color: t.accent, fontSize: 11 }} numberOfLines={1}>{n.title || "Untitled"}</Text>
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}
