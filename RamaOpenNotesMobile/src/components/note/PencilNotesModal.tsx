import React, { useMemo, useState } from "react";
import {
  Alert,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { PillScrollView as ScrollView } from "../PillScroll";
import { SketchCanvas, type Stroke } from "../../app/sketch";
import { useHeaderInset, useTheme } from "../../lib/hooks";
import { store } from "../../lib/store";
import { useStore } from "../../lib/useStore";
import type { PencilNote } from "../../lib/types";
import { eraseStrokes, HISTORY_LIMIT } from "../../lib/sketchEraser";
import { success } from "../../lib/haptics";

type Mode = "library" | "preview" | "edit";
type Tool = "pen" | "eraser";

const COLORS = ["#1E1E2E", "#EF4444", "#3B82F6", "#22C55E", "#F59E0B", "#8B5CF6"];

export function PencilNotesModal({ visible, noteId, onClose }: {
  visible: boolean;
  noteId: string;
  onClose: () => void;
}) {
  const theme = useTheme();
  const headerInset = useHeaderInset();
  const revision = useStore((state) => state.rev);
  const pencilNotes = useMemo(
    () => [...(store.note(noteId)?.pencilNotes ?? [])].sort((a, b) => b.updatedAt - a.updatedAt),
    // Note arrays mutate in place; revision invalidates the derived list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [noteId, revision],
  );
  const [mode, setMode] = useState<Mode>("library");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [tool, setTool] = useState<Tool>("pen");
  const [color, setColor] = useState(COLORS[2]);
  const [strokeWidth, setStrokeWidth] = useState(4);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [history, setHistory] = useState<Stroke[][]>([[]]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const activePencil = pencilNotes.find((item) => item.id === activeId);

  const resetEditor = (nextStrokes: Stroke[]) => {
    setStrokes(nextStrokes);
    setHistory([nextStrokes]);
    setHistoryIndex(0);
    setDirty(false);
  };

  const openPencil = (pencil: PencilNote) => {
    setActiveId(pencil.id);
    setTitle(pencil.title);
    resetEditor(pencil.strokes);
    setMode("preview");
  };

  const createPencil = () => {
    setActiveId(null);
    setTitle(`Pencil note · ${new Date().toLocaleDateString()}`);
    resetEditor([]);
    setTool("pen");
    setColor(COLORS[2]);
    setStrokeWidth(4);
    setMode("edit");
  };

  const editPencil = () => {
    if (!activePencil) return;
    resetEditor(activePencil.strokes);
    setMode("edit");
  };

  const finishEdit = () => {
    if (!dirty) {
      setMode(activeId ? "preview" : "library");
      return;
    }
    Alert.alert("Discard Pencil changes?", "Your unsaved drawing changes will be lost.", [
      { text: "Keep editing", style: "cancel" },
      {
        text: "Discard",
        style: "destructive",
        onPress: () => {
          if (activePencil) {
            setTitle(activePencil.title);
            resetEditor(activePencil.strokes);
            setMode("preview");
          } else {
            resetEditor([]);
            setMode("library");
          }
        },
      },
    ]);
  };

  const requestClose = () => {
    if (mode === "edit") {
      finishEdit();
      return;
    }
    if (mode === "preview") {
      setMode("library");
      return;
    }
    onClose();
  };

  const commit = (next: Stroke[]) => {
    setStrokes(next);
    setDirty(true);
    setHistory((current) => {
      const nextHistory = current.slice(0, historyIndex + 1);
      nextHistory.push(next);
      return nextHistory.length > HISTORY_LIMIT ? nextHistory.slice(nextHistory.length - HISTORY_LIMIT) : nextHistory;
    });
    setHistoryIndex((current) => Math.min(current + 1, HISTORY_LIMIT - 1));
  };

  const addStroke = (stroke: Stroke) => {
    if (saving) return;
    if (stroke.type === "eraser") {
      const next = eraseStrokes(strokes, stroke.points, Math.max(14, strokeWidth * 2 + 10));
      if (next !== strokes) commit(next);
    } else {
      commit([...strokes, stroke]);
    }
  };

  const undo = () => {
    if (historyIndex <= 0) return;
    const nextIndex = historyIndex - 1;
    setStrokes(history[nextIndex] ?? []);
    setHistoryIndex(nextIndex);
    setDirty(true);
  };

  const redo = () => {
    if (historyIndex >= history.length - 1) return;
    const nextIndex = historyIndex + 1;
    setStrokes(history[nextIndex] ?? []);
    setHistoryIndex(nextIndex);
    setDirty(true);
  };

  const savePencil = () => {
    if ((!strokes.length && !activeId) || saving) return;
    setSaving(true);
    const cleanTitle = title.trim() || "Untitled Pencil note";
    const saved = activeId
      ? store.updatePencilNote(noteId, activeId, { title: cleanTitle, strokes })
      : store.createPencilNote(noteId, cleanTitle, strokes);
    setSaving(false);
    if (!saved) {
      Alert.alert("Couldn't save Pencil note", "The note may be unavailable or the drawing may exceed the supported size. Your drawing is still open.");
      return;
    }
    if (typeof saved !== "boolean") setActiveId(saved.id);
    setTitle(cleanTitle);
    setDirty(false);
    setMode("library");
    success();
  };

  const deletePencil = (pencil: PencilNote) => {
    Alert.alert("Delete Pencil note?", `"${pencil.title}" will be removed from this note.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          if (!store.deletePencilNote(noteId, pencil.id)) {
            Alert.alert("Couldn't delete Pencil note", "The drawing could not be removed.");
            return;
          }
          if (activeId === pencil.id) {
            setActiveId(null);
            setMode("library");
          }
          success();
        },
      },
    ]);
  };

  return (
    <Modal
      accessibilityViewIsModal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={requestClose}
    >
      <View style={[styles.root, { backgroundColor: theme.bg }]}>
        {mode === "library" ? (
          <>
            <View style={[styles.header, { paddingTop: headerInset, borderBottomColor: theme.border }]}>
              <Pressable accessibilityRole="button" accessibilityLabel="Close Pencil" onPress={onClose} style={styles.headerIcon}>
                <Ionicons name="chevron-back" size={21} color={theme.text} />
              </Pressable>
              <View style={styles.headerTitles}>
                <Text accessibilityRole="header" style={[styles.headerTitle, { color: theme.text }]}>Pencil</Text>
                <Text style={[styles.headerSubtitle, { color: theme.sub }]}>{pencilNotes.length} saved {pencilNotes.length === 1 ? "drawing" : "drawings"}</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Create a Pencil note"
                onPress={createPencil}
                style={[styles.headerAction, { backgroundColor: theme.accent }]}
              >
                <Ionicons name="add" size={20} color={theme.accentText} />
                <Text style={{ color: theme.accentText, fontSize: 12, fontWeight: "700" }}>New</Text>
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={styles.libraryContent}>
              {pencilNotes.length === 0 ? (
                <View style={[styles.emptyState, { backgroundColor: theme.card, borderColor: theme.border }]}>
                  <View style={[styles.emptyIcon, { backgroundColor: theme.accent + "18" }]}>
                    <Ionicons name="pencil-outline" size={25} color={theme.accent} />
                  </View>
                  <Text style={[styles.emptyTitle, { color: theme.text }]}>Start a Pencil note</Text>
                  <Text style={[styles.emptyDescription, { color: theme.sub }]}>
                    Sketch ideas and handwritten notes. They stay with this note, separate from attachments.
                  </Text>
                  <Pressable onPress={createPencil} style={[styles.primaryAction, { backgroundColor: theme.accent }]}>
                    <Ionicons name="pencil" size={16} color={theme.accentText} />
                    <Text style={{ color: theme.accentText, fontSize: 13, fontWeight: "700" }}>Create Pencil note</Text>
                  </Pressable>
                </View>
              ) : pencilNotes.map((pencil) => (
                <View key={pencil.id} style={[styles.pencilCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Preview ${pencil.title}`}
                    onPress={() => openPencil(pencil)}
                    style={styles.pencilCardMain}
                  >
                    <View style={[styles.pencilIcon, { backgroundColor: theme.accent + "18" }]}>
                      <Ionicons name="pencil-outline" size={20} color={theme.accent} />
                    </View>
                    <View style={styles.pencilInfo}>
                      <Text numberOfLines={1} style={[styles.pencilTitle, { color: theme.text }]}>{pencil.title}</Text>
                      <Text style={[styles.pencilMeta, { color: theme.sub }]}>
                        {pencil.strokes.length} {pencil.strokes.length === 1 ? "stroke" : "strokes"} · Updated {new Date(pencil.updatedAt).toLocaleDateString()}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={17} color={theme.sub} />
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Delete ${pencil.title}`}
                    onPress={() => deletePencil(pencil)}
                    hitSlop={6}
                    style={styles.deleteButton}
                  >
                    <Ionicons name="trash-outline" size={18} color={theme.sub} />
                  </Pressable>
                </View>
              ))}
            </ScrollView>
          </>
        ) : mode === "preview" ? (
          <>
            <View style={[styles.header, { paddingTop: headerInset, borderBottomColor: theme.border }]}>
              <Pressable accessibilityRole="button" accessibilityLabel="Back to Pencil library" onPress={() => setMode("library")} style={styles.headerIcon}>
                <Ionicons name="chevron-back" size={21} color={theme.text} />
              </Pressable>
              <View style={styles.headerTitles}>
                <Text numberOfLines={1} accessibilityRole="header" style={[styles.headerTitle, { color: theme.text }]}>{activePencil?.title ?? title}</Text>
                <Text style={[styles.headerSubtitle, { color: theme.sub }]}>Pencil note preview</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Delete Pencil note" onPress={() => activePencil && deletePencil(activePencil)} style={styles.headerIcon}>
                <Ionicons name="trash-outline" size={19} color={theme.sub} />
              </Pressable>
              <Pressable accessibilityRole="button" onPress={editPencil} style={[styles.headerAction, { backgroundColor: theme.accent }]}>
                <Ionicons name="pencil" size={15} color={theme.accentText} />
                <Text style={{ color: theme.accentText, fontSize: 12, fontWeight: "700" }}>Edit</Text>
              </Pressable>
            </View>
            <View style={[styles.canvas, { backgroundColor: "#fff" }]}>
              <SketchCanvas strokes={strokes} color={color} width={strokeWidth} tool="pen" />
            </View>
          </>
        ) : (
          <>
            <View style={[styles.header, { paddingTop: headerInset, borderBottomColor: theme.border }]}>
              <Pressable accessibilityRole="button" accessibilityLabel="Cancel Pencil editing" onPress={finishEdit} style={styles.headerIcon}>
                <Ionicons name="chevron-back" size={21} color={theme.text} />
              </Pressable>
              <TextInput
                accessibilityLabel="Pencil note title"
                value={title}
                onChangeText={(value) => { setTitle(value); setDirty(true); }}
                placeholder="Pencil note title"
                placeholderTextColor={theme.sub}
                maxLength={200}
                returnKeyType="done"
                style={[styles.titleInput, { color: theme.text, borderBottomColor: theme.border }]}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Undo drawing"
                accessibilityState={{ disabled: historyIndex <= 0 }}
                disabled={historyIndex <= 0 || saving}
                onPress={undo}
                style={[styles.headerIcon, { opacity: historyIndex <= 0 ? 0.4 : 1 }]}
              >
                <Ionicons name="arrow-undo" size={19} color={theme.text} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Save Pencil note"
                accessibilityState={{ disabled: (!strokes.length && !activeId) || saving, busy: saving }}
                disabled={(!strokes.length && !activeId) || saving}
                onPress={savePencil}
                style={[styles.saveButton, { backgroundColor: theme.accent, opacity: (!strokes.length && !activeId) || saving ? 0.5 : 1 }]}
              >
                <Text style={{ color: theme.accentText, fontSize: 12, fontWeight: "700" }}>{saving ? "Saving" : "Save"}</Text>
              </Pressable>
            </View>
            <View style={[styles.canvas, { backgroundColor: "#fff" }]}>
              <SketchCanvas strokes={strokes} onStroke={addStroke} color={color} width={strokeWidth} tool={tool} />
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={[styles.toolbar, { backgroundColor: theme.card, borderTopColor: theme.border }]}>
              <View style={styles.toolbarContent}>
                <Pressable
                  accessibilityRole="radio"
                  accessibilityLabel="Pen tool"
                  accessibilityState={{ checked: tool === "pen" }}
                  onPress={() => setTool("pen")}
                  style={[styles.toolButton, { backgroundColor: tool === "pen" ? theme.accent : theme.sidebar }]}
                >
                  <Ionicons name="pencil" size={18} color={tool === "pen" ? theme.accentText : theme.text} />
                </Pressable>
                <Pressable
                  accessibilityRole="radio"
                  accessibilityLabel="Eraser tool"
                  accessibilityState={{ checked: tool === "eraser" }}
                  onPress={() => setTool("eraser")}
                  style={[styles.toolButton, { backgroundColor: tool === "eraser" ? theme.accent : theme.sidebar }]}
                >
                  <MaterialCommunityIcons name="eraser" size={19} color={tool === "eraser" ? theme.accentText : theme.text} />
                </Pressable>
                <View style={[styles.divider, { backgroundColor: theme.border }]} />
                {COLORS.map((item) => (
                  <Pressable
                    key={item}
                    accessibilityRole="radio"
                    accessibilityLabel={`${item} Pencil color`}
                    accessibilityState={{ checked: color === item && tool === "pen" }}
                    onPress={() => { setColor(item); setTool("pen"); }}
                    style={[styles.colorButton, { backgroundColor: item, borderColor: color === item && tool === "pen" ? theme.accent : theme.border, borderWidth: color === item && tool === "pen" ? 3 : 1 }]}
                  />
                ))}
                <View style={[styles.divider, { backgroundColor: theme.border }]} />
                {[2, 4, 8].map((width) => (
                  <Pressable
                    key={width}
                    accessibilityRole="radio"
                    accessibilityLabel={`${width} point stroke`}
                    accessibilityState={{ checked: strokeWidth === width }}
                    onPress={() => setStrokeWidth(width)}
                    style={[styles.widthButton, { borderColor: strokeWidth === width ? theme.accent : theme.border }]}
                  >
                    <View style={{ width: width * 2, height: width * 2, borderRadius: width, backgroundColor: strokeWidth === width ? theme.accent : theme.sub }} />
                  </Pressable>
                ))}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Redo drawing"
                  accessibilityState={{ disabled: historyIndex >= history.length - 1 }}
                  disabled={historyIndex >= history.length - 1 || saving}
                  onPress={redo}
                  style={[styles.toolButton, { backgroundColor: theme.sidebar, opacity: historyIndex >= history.length - 1 ? 0.4 : 1 }]}
                >
                  <Ionicons name="arrow-redo" size={18} color={theme.text} />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Clear Pencil canvas"
                  disabled={!strokes.length || saving}
                  onPress={() => commit([])}
                  style={[styles.toolButton, { backgroundColor: theme.sidebar, opacity: !strokes.length || saving ? 0.4 : 1 }]}
                >
                  <Ionicons name="refresh" size={18} color={theme.text} />
                </Pressable>
              </View>
            </ScrollView>
          </>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { minHeight: 58, flexDirection: "row", alignItems: "center", gap: 9, paddingHorizontal: 13, paddingBottom: 9, borderBottomWidth: StyleSheet.hairlineWidth },
  headerIcon: { width: 38, height: 38, alignItems: "center", justifyContent: "center", borderRadius: 12 },
  headerTitles: { flex: 1, minWidth: 0, gap: 2 },
  headerTitle: { fontSize: 16, fontWeight: "800" },
  headerSubtitle: { fontSize: 10 },
  headerAction: { minHeight: 38, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, borderRadius: 12, paddingHorizontal: 12 },
  libraryContent: { flexGrow: 1, padding: 15, paddingBottom: 30, gap: 10 },
  emptyState: { minHeight: 280, alignItems: "center", justifyContent: "center", borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, paddingHorizontal: 24, paddingVertical: 28 },
  emptyIcon: { width: 54, height: 54, alignItems: "center", justifyContent: "center", borderRadius: 18, marginBottom: 13 },
  emptyTitle: { fontSize: 16, fontWeight: "800" },
  emptyDescription: { maxWidth: 290, marginTop: 7, fontSize: 12, lineHeight: 18, textAlign: "center" },
  primaryAction: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 13, paddingHorizontal: 14, marginTop: 18 },
  pencilCard: { minHeight: 72, flexDirection: "row", alignItems: "center", borderWidth: StyleSheet.hairlineWidth, borderRadius: 17, paddingLeft: 12, paddingRight: 7 },
  pencilCardMain: { flex: 1, minHeight: 70, flexDirection: "row", alignItems: "center", gap: 11 },
  pencilIcon: { width: 42, height: 42, alignItems: "center", justifyContent: "center", borderRadius: 14 },
  pencilInfo: { flex: 1, minWidth: 0, gap: 4 },
  pencilTitle: { fontSize: 13, fontWeight: "700" },
  pencilMeta: { fontSize: 10 },
  deleteButton: { width: 40, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 12 },
  canvas: { flex: 1 },
  titleInput: { flex: 1, minWidth: 50, height: 40, borderBottomWidth: StyleSheet.hairlineWidth, paddingHorizontal: 4, fontSize: 14, fontWeight: "600" },
  saveButton: { minHeight: 36, justifyContent: "center", alignItems: "center", borderRadius: 11, paddingHorizontal: 12 },
  toolbar: { maxHeight: 62, borderTopWidth: StyleSheet.hairlineWidth },
  toolbarContent: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 10 },
  toolButton: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: 11 },
  divider: { width: 1, height: 23, marginHorizontal: 2 },
  colorButton: { width: 24, height: 24, borderRadius: 12 },
  widthButton: { width: 28, height: 32, alignItems: "center", justifyContent: "center", borderWidth: 1.5, borderRadius: 10 },
});
