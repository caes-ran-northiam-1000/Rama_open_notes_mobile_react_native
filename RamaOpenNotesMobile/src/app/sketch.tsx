import React, { useEffect, useRef, useState } from "react";
import { View, Text, Pressable , PanResponder, Alert } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import Svg, { Path } from "react-native-svg";
import * as FileSystem from "expo-file-system/legacy";
import { store } from "../lib/store";
import { uid } from "../lib/id";
import { success, warn } from "../lib/haptics";
import { useTheme } from "../lib/hooks";

export interface Stroke { color: string; width: number; points: string }
const COLORS = ["#0F172A", "#EF4444", "#3B82F6", "#22C55E", "#F59E0B", "#8B5CF6"];

/** Convert stroke points "M x y L x y ..." — kept as SVG path string. */
export function SketchCanvas({ strokes, onStroke, color, width }: {
  strokes: Stroke[]; onStroke?: (s: Stroke) => void; color: string; width: number;
}) {
  const [current, setCurrent] = useState("");
  const latest = useRef({ onStroke, color, width });
  useEffect(() => { latest.current = { onStroke, color, width }; });
  // eslint-disable-next-line react-hooks/refs -- callbacks read refs only on gesture events, not render
  const [pan] = useState(() => PanResponder.create({
    onStartShouldSetPanResponder: () => !!latest.current.onStroke,
    onMoveShouldSetPanResponder: () => !!latest.current.onStroke,
    onPanResponderGrant: (e) => setCurrent(`M ${e.nativeEvent.locationX.toFixed(1)} ${e.nativeEvent.locationY.toFixed(1)}`),
    onPanResponderMove: (e) => setCurrent((c) => c + ` L ${e.nativeEvent.locationX.toFixed(1)} ${e.nativeEvent.locationY.toFixed(1)}`),
    onPanResponderRelease: () => {
      setCurrent((c) => {
        if (c && latest.current.onStroke) latest.current.onStroke!({ color: latest.current.color, width: latest.current.width, points: c });
        return "";
      });
    },
    onPanResponderTerminate: () => setCurrent(""),
  }));
  return (
    <View {...pan.panHandlers} style={{ flex: 1, backgroundColor: "#fff" }}>
      <Svg style={{ flex: 1 }}>
        {strokes.map((s, i) => <Path key={i} d={s.points} stroke={s.color} strokeWidth={s.width} fill="none" strokeLinecap="round" strokeLinejoin="round" />)}
        {!!current && <Path d={current} stroke={color} strokeWidth={width} fill="none" strokeLinecap="round" strokeLinejoin="round" />}
      </Svg>
    </View>
  );
}

/** Read strokes from a .sketch.json file URI. */
export async function loadSketch(uri: string): Promise<Stroke[]> {
  try {
    const txt = await FileSystem.readAsStringAsync(uri);
    const arr = JSON.parse(txt);
    return Array.isArray(arr) ? arr : [];
  } catch { return []; }
}

export default function SketchScreen() {
  const t = useTheme();
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [color, setColor] = useState(COLORS[2]);
  const [strokeW, setStrokeW] = useState(4);
  const noteId = useRef<string | null>(null);

  const save = async () => {
    if (!strokes.length) { warn(); return; }
    try {
      const dir = `${FileSystem.documentDirectory}files/`;
      await FileSystem.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
      const name = `sketch_${Date.now()}.sketch.json`;
      const path = `${dir}${name}`;
      await FileSystem.writeAsStringAsync(path, JSON.stringify(strokes));
      if (!noteId.current) {
        const n = store.createNote({ title: `Sketch — ${new Date().toLocaleDateString()}`, folder: store.prefs.defaultFolder });
        noteId.current = n.id;
      }
      const n = store.note(noteId.current!)!;
      const nf = { id: uid(), name: "sketch.sketch.json", path, mime: "application/json", size: strokes.length };
      store.updateNote(noteId.current!, { files: [...(n.files ?? []), nf] });
      success();
      router.back();
    } catch { Alert.alert("Couldn't save sketch"); }
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingTop: 52, paddingHorizontal: 14, paddingBottom: 8, gap: 10 }}>
        <Pressable onPress={() => router.back()} hitSlop={10}><Ionicons name="close" size={24} color={t.text} /></Pressable>
        <Text style={{ color: t.text, fontSize: 16, fontWeight: "700", flex: 1 }}>Sketch</Text>
        <Pressable onPress={() => setStrokes([])} hitSlop={8}><Ionicons name="refresh" size={20} color={t.sub} /></Pressable>
        <Pressable onPress={save} hitSlop={8} style={{ backgroundColor: t.accent, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 6 }}>
          <Text style={{ color: "#fff", fontWeight: "700", fontSize: 13 }}>Save</Text>
        </Pressable>
      </View>
      <SketchCanvas strokes={strokes} onStroke={(s) => setStrokes((p) => [...p, s])} color={color} width={strokeW} />
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, paddingVertical: 12, backgroundColor: t.card }}>
        {COLORS.map((c) => (
          <Pressable key={c} onPress={() => setColor(c)} style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: c, borderWidth: color === c ? 3 : 0, borderColor: t.text }} />
        ))}
        <View style={{ width: 1, height: 22, backgroundColor: t.border, marginHorizontal: 6 }} />
        {[2, 4, 8].map((w) => (
          <Pressable key={w} onPress={() => setStrokeW(w)} style={{ width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, borderColor: strokeW === w ? t.accent : t.border, alignItems: "center", justifyContent: "center" }}>
            <View style={{ width: w * 2.4, height: w * 2.4, borderRadius: w * 1.2, backgroundColor: strokeW === w ? t.accent : t.sub }} />
          </Pressable>
        ))}
      </View>
    </View>
  );
}
