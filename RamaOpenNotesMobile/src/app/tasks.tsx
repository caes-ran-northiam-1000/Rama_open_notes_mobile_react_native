import React, { useMemo } from "react";
import { View, Text, FlatList, Pressable, StyleSheet } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useStore } from "../lib/useStore";
import { useTheme, useHeaderInset } from "../lib/hooks";
import { STRINGS } from "../lib/strings";
import { extractTasks } from "../lib/tasks";

interface TaskItem { text: string; noteId: string; noteTitle: string; done: boolean }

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
      for (const task of extractTasks(n)) {
        (task.completed ? d : o).push({ text: task.text, noteId: n.id, noteTitle: title, done: task.completed });
      }
    }
    return { open: o, done: d };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.rev]);

  const renderItem = ({ item }: { item: TaskItem }) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${item.done ? "Completed" : "Open"} task: ${item.text}. From ${item.noteTitle}`}
      accessibilityHint="Opens the note to edit this task"
      onPress={() => router.push(`/note/${item.noteId}`)}
      style={[styles.row, { backgroundColor: t.card, borderColor: t.border }]}
    >
      <Ionicons name={item.done ? "checkbox" : "square-outline"} size={16} color={item.done ? t.accent : t.sub} />
      <View style={{ flex: 1 }}>
        <Text style={{ color: item.done ? t.sub : t.text, fontSize: 14, textDecorationLine: item.done ? "line-through" : "none" }}>{item.text}</Text>
        <Text style={{ color: t.sub, fontSize: 11, marginTop: 2 }}>{item.noteTitle}</Text>
      </View>
      <Ionicons name="chevron-forward" size={14} color={t.sub} />
    </Pressable>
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
        keyExtractor={(_, i) => String(i)}
        renderItem={renderItem}
        contentContainerStyle={{ padding: 16, gap: 8 }}
        ListEmptyComponent={<Text style={{ color: t.sub, textAlign: "center", marginTop: 40 }}>{STRINGS.tasksEmpty}</Text>}
      />
    </View>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth } });
