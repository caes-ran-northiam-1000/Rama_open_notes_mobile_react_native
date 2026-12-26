import React, { useMemo } from "react";
import { View, Text, Pressable, StyleSheet } from "react-native";
import { PillFlatList as FlatList } from "../components/PillScroll";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useStore } from "../lib/useStore";
import { useTheme, useHeaderInset } from "../lib/hooks";
import { STRINGS } from "../lib/strings";
import { extractTasks, toggleTaskCompletion } from "../lib/tasks";

interface TaskItem { text: string; noteId: string; noteTitle: string; done: boolean; taskIndex: number }

/** Aggregates every markdown checkbox across all notes. */
export default function TasksScreen() {
  const store = useStore();
  const t = useTheme();
  const headerInset = useHeaderInset();
  const { open, done } = useMemo(() => {
    const o: TaskItem[] = [], d: TaskItem[] = [];
    for (const n of store.activeNotes()) {
      if (n.locked || n.fileName || n.incognito) continue;
      const title = n.title || "Untitled";
      extractTasks(n).forEach((task, taskIndex) => {
        (task.completed ? d : o).push({ text: task.text, noteId: n.id, noteTitle: title, done: task.completed, taskIndex });
      });
    }
    return { open: o, done: d };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.rev]);

  const renderItem = ({ item }: { item: TaskItem }) => (
    <View style={[styles.row, { backgroundColor: t.card, borderColor: t.border }]}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={(item.done ? "Mark incomplete: " : "Mark complete: ") + item.text}
        accessibilityHint="Updates the checkbox in the source note"
        accessibilityState={{ checked: item.done }}
        onPress={() => {
          const note = store.note(item.noteId);
          if (!note) return;
          const next = toggleTaskCompletion(note, item.taskIndex);
          if (next.body !== note.body) store.updateNote(note.id, { body: next.body });
        }}
        hitSlop={8}
        style={{ minWidth: 32, minHeight: 32, alignItems: "center", justifyContent: "center" }}
      >
        <Ionicons name={item.done ? "checkbox" : "square-outline"} size={20} color={item.done ? t.accent : t.sub} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={"Open task: " + item.text + ". From " + item.noteTitle}
        accessibilityHint="Opens the note containing this task"
        onPress={() => router.push("/note/" + item.noteId)}
        style={{ flex: 1 }}
      >
        <Text style={{ color: item.done ? t.sub : t.text, fontSize: 14, textDecorationLine: item.done ? "line-through" : "none" }}>{item.text}</Text>
        <Text style={{ color: t.sub, fontSize: 11, marginTop: 2 }}>{item.noteTitle}</Text>
      </Pressable>
      <Ionicons name="chevron-forward" size={14} color={t.sub} />
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: headerInset }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingBottom: 5 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={() => router.back()} hitSlop={10} style={{ minWidth: 34, minHeight: 32, alignItems: "center", justifyContent: "center" }}><Ionicons name="chevron-back" size={22} color={t.text} /></Pressable>
        <Text accessibilityRole="header" style={{ color: t.text, fontSize: 18, fontWeight: "700", marginLeft: 8 }}>{STRINGS.tasksTitle}</Text>
        <Text style={{ color: t.sub, fontSize: 13, marginLeft: 8 }}>{open.length} open · {done.length} done</Text>
      </View>
      <FlatList
        data={[...open, ...done]}
        keyExtractor={(item) => item.noteId + ":" + item.taskIndex}
        renderItem={renderItem}
        contentContainerStyle={{ padding: 16, gap: 8 }}
        ListEmptyComponent={<Text style={{ color: t.sub, textAlign: "center", marginTop: 40 }}>{STRINGS.tasksEmpty}</Text>}
      />
    </View>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth } });
