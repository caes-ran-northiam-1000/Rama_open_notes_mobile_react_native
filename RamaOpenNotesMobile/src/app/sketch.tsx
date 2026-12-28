import React, { useEffect, useRef, useState } from "react";
import { View, Text, Pressable , PanResponder, Alert, Platform } from "react-native";
import { PillScrollView as ScrollView } from "../components/PillScroll";
import { router, usePreventRemove } from "expo-router";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import Svg, { Path } from "react-native-svg";
import * as FileSystem from "expo-file-system/legacy";
import { store } from "../lib/store";
import { uid } from "../lib/id";
import { success, warn } from "../lib/haptics";
import { useTheme, useHeaderInset } from "../lib/hooks";
import { eraseStrokes, HISTORY_LIMIT } from "../lib/sketchEraser";

export interface Stroke { color: string; width: number; points: string; type?: "pen" | "eraser" }
const COLORS = ["#1E1E2E", "#EF4444", "#3B82F6", "#22C55E", "#F59E0B", "#8B5CF6", "#FFFFFF"];
const COLOR_LABELS: Record<string, string> = {
  "#1E1E2E": "Black", "#EF4444": "Red", "#3B82F6": "Blue", "#22C55E": "Green", "#F59E0B": "Orange", "#8B5CF6": "Purple", "#FFFFFF": "Eraser",
};

/** Convert stroke points "M x y L x y ..." — kept as SVG path string. */
export function SketchCanvas({ strokes, onStroke, color, width, tool }: {
  strokes: Stroke[]; onStroke?: (s: Stroke) => void; color: string; width: number; tool: "pen" | "eraser";
}) {
  const [current, setCurrent] = useState("");
  const latest = useRef({ onStroke, color, width, tool });
  useEffect(() => { latest.current = { onStroke, color, width, tool }; });
  // eslint-disable-next-line react-hooks/refs -- callbacks read refs only on gesture events, not render
  const [pan] = useState(() => PanResponder.create({
    onStartShouldSetPanResponder: () => !!latest.current.onStroke,
    onMoveShouldSetPanResponder: () => !!latest.current.onStroke,
    onPanResponderGrant: (e) => setCurrent(`M ${e.nativeEvent.locationX.toFixed(1)} ${e.nativeEvent.locationY.toFixed(1)}`),
    onPanResponderMove: (e) => setCurrent((c) => c + ` L ${e.nativeEvent.locationX.toFixed(1)} ${e.nativeEvent.locationY.toFixed(1)}`),
    onPanResponderRelease: () => {
      setCurrent((c) => {
        if (c && latest.current.onStroke) {
          latest.current.onStroke!({
            color: latest.current.tool === "eraser" ? "#3A3A4A" : latest.current.color,
            width: latest.current.width,
            points: c,
            type: latest.current.tool,
          });
        }
        return "";
      });
    },
    onPanResponderTerminate: () => setCurrent(""),
  }));
  return (
    <View
      {...pan.panHandlers}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Sketch canvas, ${strokes.length} ${strokes.length === 1 ? "stroke" : "strokes"}`}
      accessibilityHint="Draw with one finger, or use the Add dot action to place a dot near the top left corner"
      accessibilityActions={onStroke ? [{ name: "addDot", label: "Add a dot" }] : []}
      accessibilityState={{ disabled: !onStroke }}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === "addDot") {
          latest.current.onStroke?.({
            color: latest.current.color,
            width: latest.current.width,
            points: "M 24 24 L 24.1 24.1",
            type: latest.current.tool === "eraser" ? "pen" : latest.current.tool,
          });
        }
      }}
      style={{ flex: 1, backgroundColor: "#fff" }}
    >
      <Svg style={{ flex: 1 }}>
        {strokes.map((s, i) => (
          <Path
            key={i}
            d={s.points}
            stroke={s.color}
            strokeWidth={s.width}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={s.type === "eraser" ? 0.8 : 1}
          />
        ))}
        {!!current && (
          <Path
            d={current}
            stroke={tool === "eraser" ? "#94A3B8" : color}
            strokeWidth={tool === "eraser" ? width * 3 : width}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={tool === "eraser" ? 0.55 : 1}
          />
        )}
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
  const headerInset = useHeaderInset();
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [color, setColor] = useState(COLORS[2]);
  const [strokeW, setStrokeW] = useState(4);
  const [tool, setTool] = useState<"pen" | "eraser">("pen");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const saveLock = useRef(false);
  const saved = useRef(false);
  // history[historyIndex] always mirrors `strokes`; mutations truncate the
  // redo tail and append the new state.
  const [history, setHistory] = useState<Stroke[][]>([[]]);
  const [historyIndex, setHistoryIndex] = useState(0);

  const disablePrevention = usePreventRemove(dirty || saving, ({ repeat }) => {
    if (saveLock.current) {
      Alert.alert("Still saving", "Please wait for your sketch to finish saving.");
      return;
    }
    const discard = () => {
      saved.current = false;
      setStrokes([]);
      setDirty(false);
      repeat();
    };
    if (Platform.OS === "web") {
      if (window.confirm("Discard your unsaved sketch?")) discard();
      return;
    }
    Alert.alert("Discard sketch?", "You have unsaved changes.", [
      { text: "Keep editing", style: "cancel" },
      { text: "Discard", style: "destructive", onPress: discard },
    ]);
  });

  const save = async () => {
    if (saveLock.current || saved.current) return;
    if (!strokes.length) { warn(); return; }
    saveLock.current = true;
    setSaving(true);
    let path: string | null = null;
    try {
      const base = FileSystem.documentDirectory;
      if (!base) throw new Error("Document directory unavailable");
      const dir = `${base}files/`;
      const dirInfo = await FileSystem.getInfoAsync(dir);
      if (!dirInfo.exists) await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
      if (!dirInfo.isDirectory && dirInfo.exists) throw new Error("Attachment directory unavailable");
      const name = `sketch_${Date.now()}.sketch.json`;
      path = `${dir}${name}`;
      await FileSystem.writeAsStringAsync(path, JSON.stringify(strokes));
      const info = await FileSystem.getInfoAsync(path);
      if (!info.exists || info.isDirectory) throw new Error("Saved sketch unavailable");
      store.createNote({
        title: `Sketch — ${new Date().toLocaleDateString()}`,
        folder: store.prefs.defaultFolder,
        files: [{ id: uid(), name: "sketch.sketch.json", path, mime: "application/json", size: info.size }],
      });
    } catch {
      if (path) await FileSystem.deleteAsync(path, { idempotent: true }).catch(() => {});
      saveLock.current = false;
      setSaving(false);
      Alert.alert("Couldn't save sketch");
      return;
    }
    saved.current = true;
    saveLock.current = false;
    setStrokes([]);
    setDirty(false);
    setSaving(false);
    disablePrevention();
    success();
    router.back();
  };

  const undo = () => {
    if (historyIndex <= 0) return;
    const prev = history[historyIndex - 1];
    if (!prev) return;
    setStrokes(prev);
    setHistoryIndex(historyIndex - 1);
    saved.current = false;
    setDirty(true);
  };

  const redo = () => {
    if (historyIndex >= history.length - 1) return;
    const next = history[historyIndex + 1];
    if (!next) return;
    setStrokes(next);
    setHistoryIndex(historyIndex + 1);
    saved.current = false;
    setDirty(true);
  };

  const commit = (next: Stroke[]) => {
    saved.current = false;
    setStrokes(next);
    setDirty(true);
    setHistory((h) => {
      const base = h.slice(0, historyIndex + 1);
      base.push(next);
      return base.length > HISTORY_LIMIT ? base.slice(base.length - HISTORY_LIMIT) : base;
    });
    setHistoryIndex((i) => Math.min(i + 1, HISTORY_LIMIT - 1));
  };

  const clearCanvas = () => {
    if (saveLock.current || !strokes.length) return;
    commit([]);
  };

  const addStroke = (s: Stroke) => {
    if (saveLock.current) return;
    if (s.type === "eraser") {
      const next = eraseStrokes(strokes, s.points, Math.max(14, strokeW * 2 + 10));
      if (next.length !== strokes.length) commit(next);
      return;
    }
    commit([...strokes, s]);
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingTop: headerInset, paddingHorizontal: 14, paddingBottom: 8, gap: 10 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close sketch" onPress={() => router.back()} hitSlop={10}><Ionicons name="close" size={24} color={t.text} /></Pressable>
        <Text accessibilityRole="header" style={{ color: t.text, fontSize: 16, fontWeight: "700", flex: 1 }}>Sketch</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Clear sketch"
          accessibilityHint="Removes every stroke without saving"
          accessibilityState={{ disabled: saving || !strokes.length, busy: saving }}
          disabled={saving || !strokes.length}
          onPress={clearCanvas}
          hitSlop={8}
          style={{ opacity: saving || !strokes.length ? 0.4 : 1 }}
        ><Ionicons name="refresh" size={20} color={t.sub} /></Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={saving ? "Saving sketch" : "Save sketch as a new note"}
          accessibilityHint="Saves the sketch as an attachment in a new note"
          accessibilityState={{ disabled: saving || !strokes.length, busy: saving }}
          disabled={saving || !strokes.length}
          onPress={save}
          hitSlop={8}
          style={{ backgroundColor: t.accent, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 6, opacity: saving || !strokes.length ? 0.5 : 1 }}
        >
          <Text style={{ color: t.accentText, fontWeight: "700", fontSize: 13 }}>{saving ? "Saving…" : "Save"}</Text>
        </Pressable>
      </View>
      <SketchCanvas strokes={strokes} onStroke={saving ? undefined : addStroke} color={color} width={strokeW} tool={tool} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ backgroundColor: t.card }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, paddingVertical: 12, paddingHorizontal: 12 }}>
          <View accessibilityRole="radiogroup" accessibilityLabel="Drawing tool" style={{ flexDirection: "row", gap: 8 }}>
            <Pressable
              accessibilityRole="radio"
              accessibilityLabel="Pen tool"
              accessibilityState={{ checked: tool === "pen" }}
              onPress={() => setTool("pen")}
              hitSlop={6}
              style={{ padding: 8, borderRadius: 8, backgroundColor: tool === "pen" ? t.accent : t.bg }}
            >
              <Ionicons name="pencil" size={20} color={tool === "pen" ? t.accentText : t.text} />
            </Pressable>
            <Pressable
              accessibilityRole="radio"
              accessibilityLabel="Eraser tool"
              accessibilityState={{ checked: tool === "eraser" }}
              onPress={() => setTool("eraser")}
              hitSlop={6}
              style={{ padding: 8, borderRadius: 8, backgroundColor: tool === "eraser" ? t.accent : t.bg }}
            >
              <MaterialCommunityIcons name="eraser" size={20} color={tool === "eraser" ? t.accentText : t.text} />
            </Pressable>
          </View>
          <View style={{ width: 1, height: 22, backgroundColor: t.border, marginHorizontal: 4 }} />
          <View accessibilityRole="radiogroup" accessibilityLabel="Stroke color" style={{ flexDirection: "row", gap: 8 }}>
            {COLORS.slice(0, -1).map((c) => (
              <Pressable
                key={c}
                accessibilityRole="radio"
                accessibilityLabel={`${COLOR_LABELS[c]} stroke color`}
                accessibilityState={{ checked: color === c && tool === "pen" }}
                onPress={() => { setColor(c); setTool("pen"); }}
                hitSlop={6}
                style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: c, borderWidth: color === c && tool === "pen" ? 3 : 0, borderColor: t.text }}
              />
            ))}
          </View>
          <View style={{ width: 1, height: 22, backgroundColor: t.border, marginHorizontal: 4 }} />
          <View accessibilityRole="radiogroup" accessibilityLabel="Stroke width" style={{ flexDirection: "row", gap: 8 }}>
            {[2, 4, 8].map((w) => (
              <Pressable
                key={w}
                accessibilityRole="radio"
                accessibilityLabel={`${w} point stroke width`}
                accessibilityState={{ checked: strokeW === w }}
                onPress={() => setStrokeW(w)}
                hitSlop={6}
                style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, borderColor: strokeW === w ? t.accent : t.border, alignItems: "center", justifyContent: "center" }}
              >
                <View style={{ width: w * 2, height: w * 2, borderRadius: w, backgroundColor: strokeW === w ? t.accent : t.sub }} />
              </Pressable>
            ))}
          </View>
          <View style={{ width: 1, height: 22, backgroundColor: t.border, marginHorizontal: 4 }} />
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Undo"
              accessibilityState={{ disabled: historyIndex <= 0 }}
              onPress={undo}
              disabled={historyIndex <= 0 }
              hitSlop={6}
              style={{ padding: 8, borderRadius: 8, opacity: historyIndex <= 0 ? 0.4 : 1 }}
            >
              <Ionicons name="arrow-undo" size={20} color={t.text} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Redo"
              accessibilityState={{ disabled: historyIndex >= history.length - 1 }}
              onPress={redo}
              disabled={historyIndex >= history.length - 1}
              hitSlop={6}
              style={{ padding: 8, borderRadius: 8, opacity: historyIndex >= history.length - 1 ? 0.4 : 1 }}
            >
              <Ionicons name="arrow-redo" size={20} color={t.text} />
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}
