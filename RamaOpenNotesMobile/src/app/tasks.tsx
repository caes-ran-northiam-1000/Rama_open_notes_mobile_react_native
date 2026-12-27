import React, { useMemo, useState } from "react";
import { View, Text, TextInput, Pressable, StyleSheet } from "react-native";
import { PillFlatList as FlatList } from "../components/PillScroll";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useStore } from "../lib/useStore";
import { useTheme, useHeaderInset } from "../lib/hooks";
import { STRINGS } from "../lib/strings";
import { extractTasks, toggleTaskCompletion } from "../lib/tasks";

interface TaskItem {
  text: string;
  noteId: string;
  noteTitle: string;
  done: boolean;
  taskIndex: number;
}
type TaskFilter = "all" | "open" | "done";

/** Cross-note task workspace; completed items update their original Markdown source. */
export default function TasksScreen() {
  const store = useStore();
  const t = useTheme();
  const headerInset = useHeaderInset();
  const [filter, setFilter] = useState<TaskFilter>("all");
  const [search, setSearch] = useState("");

  const { open, done } = useMemo(() => {
    const pending: TaskItem[] = [];
    const completed: TaskItem[] = [];
    for (const note of store.activeNotes()) {
      if (note.locked || note.fileName || note.incognito) continue;
      const title = note.title || "Untitled";
      extractTasks(note).forEach((task, taskIndex) => {
        (task.completed ? completed : pending).push({
          text: task.text,
          noteId: note.id,
          noteTitle: title,
          done: task.completed,
          taskIndex,
        });
      });
    }
    return { open: pending, done: completed };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.rev]);

  const total = open.length + done.length;
  const completion = total > 0 ? done.length / total : 0;
  const visibleTasks = useMemo(() => {
    const base = filter === "open" ? open : filter === "done" ? done : [...open, ...done];
    const query = search.trim().toLowerCase();
    return query
      ? base.filter((item) => item.text.toLowerCase().includes(query) || item.noteTitle.toLowerCase().includes(query))
      : base;
  }, [open, done, filter, search]);

  const toggleTask = (item: TaskItem) => {
    const note = store.note(item.noteId);
    if (!note) return;
    const next = toggleTaskCompletion(note, item.taskIndex);
    if (next.body !== note.body) store.updateNote(note.id, { body: next.body });
  };

  const emptyTitle = total === 0
    ? "Your task list is clear"
    : search.trim()
      ? "No matching tasks"
      : filter === "open"
        ? "Nothing left to do"
        : filter === "done"
          ? "No completed tasks yet"
          : "No tasks to show";
  const emptyMessage = total === 0
    ? STRINGS.tasksEmpty
    : search.trim()
      ? "Try a different word or search for a source note."
      : filter === "open"
        ? "Everything is checked off. New tasks from your notes will appear here."
        : filter === "done"
          ? "Completed checklist items will collect here as you finish them."
          : "Try another filter to see your tasks.";

  return (
    <View style={[styles.root, { backgroundColor: t.bg, paddingTop: headerInset }]}>
      <View style={[styles.header, { borderBottomColor: t.border }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={() => router.back()} hitSlop={10} style={styles.backButton}>
          <Ionicons name="chevron-back" size={22} color={t.text} />
        </Pressable>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text accessibilityRole="header" style={[styles.headerTitle, { color: t.text }]}>{STRINGS.tasksTitle}</Text>
          <Text style={{ color: t.sub, fontSize: 12 }}>{open.length} open · {done.length} completed</Text>
        </View>
        <View style={[styles.headerIcon, { backgroundColor: t.accent + "14" }]}>
          <Ionicons name="checkbox-outline" size={19} color={t.accent} />
        </View>
      </View>

      <FlatList
        data={visibleTasks}
        keyExtractor={(item) => item.noteId + ":" + item.taskIndex}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        ListHeaderComponent={
          <View style={{ gap: 16, marginBottom: 18 }}>
            <View style={[styles.hero, { backgroundColor: t.card, borderColor: t.border }]}>
              <View style={styles.heroTop}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={[styles.eyebrow, { color: t.accent }]}>YOUR WORK IN MOTION</Text>
                  <Text style={{ color: t.text, fontSize: 19, fontWeight: "800", letterSpacing: -0.4 }}>Small steps, finished well.</Text>
                  <Text style={{ color: t.sub, fontSize: 12 }}>Tasks stay connected to the notes they came from.</Text>
                </View>
                <View style={[styles.progressBadge, { backgroundColor: t.accent + "14" }]}>
                  <Text style={{ color: t.accent, fontSize: 19, fontWeight: "800", fontVariant: ["tabular-nums"] }}>{Math.round(completion * 100)}%</Text>
                  <Text style={{ color: t.sub, fontSize: 8, fontWeight: "800", letterSpacing: 0.7 }}>DONE</Text>
                </View>
              </View>
              <View style={[styles.progressTrack, { backgroundColor: t.sidebar }]}>
                <View style={[styles.progressFill, { width: (completion * 100) + "%", backgroundColor: t.accent }]} />
              </View>
              <View style={styles.statRow}>
                <View style={[styles.stat, { backgroundColor: t.sidebar }]}>
                  <Text style={{ color: t.text, fontSize: 18, fontWeight: "800", fontVariant: ["tabular-nums"] }}>{open.length}</Text>
                  <Text style={{ color: t.sub, fontSize: 9, fontWeight: "800", letterSpacing: 0.8 }}>TO DO</Text>
                </View>
                <View style={[styles.stat, { backgroundColor: t.sidebar }]}>
                  <Text style={{ color: t.text, fontSize: 18, fontWeight: "800", fontVariant: ["tabular-nums"] }}>{done.length}</Text>
                  <Text style={{ color: t.sub, fontSize: 9, fontWeight: "800", letterSpacing: 0.8 }}>COMPLETED</Text>
                </View>
                <View style={[styles.stat, { backgroundColor: t.sidebar }]}>
                  <Text style={{ color: t.text, fontSize: 18, fontWeight: "800", fontVariant: ["tabular-nums"] }}>{total}</Text>
                  <Text style={{ color: t.sub, fontSize: 9, fontWeight: "800", letterSpacing: 0.8 }}>TOTAL</Text>
                </View>
              </View>
            </View>

            <View style={styles.filterRow}>
              {([
                ["all", "All", total],
                ["open", "To do", open.length],
                ["done", "Completed", done.length],
              ] as const).map(([value, label, count]) => {
                const selected = filter === value;
                return (
                  <Pressable
                    key={value}
                    accessibilityRole="button"
                    accessibilityLabel={label + " tasks, " + count}
                    accessibilityState={{ selected }}
                    onPress={() => setFilter(value)}
                    style={[styles.filterChip, {
                      backgroundColor: selected ? t.accent + "16" : t.card,
                      borderColor: selected ? t.accent + "66" : t.border,
                    }]}
                  >
                    <Text style={{ color: selected ? t.accent : t.sub, fontSize: 12, fontWeight: "700" }}>{label}</Text>
                    <Text style={{ color: selected ? t.accent : t.sub, fontSize: 11, fontWeight: "700", fontVariant: ["tabular-nums"] }}>{count}</Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={[styles.searchRow, { backgroundColor: t.card, borderColor: t.border }]}>
              <Ionicons name="search" size={17} color={t.sub} />
              <TextInput
                accessibilityLabel="Search tasks and source notes"
                value={search}
                onChangeText={setSearch}
                placeholder="Find a task or note…"
                placeholderTextColor={t.sub}
                returnKeyType="search"
                style={{ flex: 1, minHeight: 44, color: t.text, fontSize: 14, paddingVertical: 8 }}
              />
              {!!search && (
                <Pressable accessibilityRole="button" accessibilityLabel="Clear task search" onPress={() => setSearch("")} hitSlop={8} style={styles.clearSearch}>
                  <Ionicons name="close-circle" size={17} color={t.sub} />
                </Pressable>
              )}
            </View>
            <Text style={[styles.sectionLabel, { color: t.sub }]}>
              {search.trim() ? "SEARCH RESULTS" : filter === "open" ? "NEXT ACTIONS" : filter === "done" ? "COMPLETED TASKS" : "YOUR TASKS"}
              <Text style={{ color: t.sub, fontWeight: "500" }}> · {visibleTasks.length}</Text>
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <View style={[styles.taskCard, { backgroundColor: t.card, borderColor: t.border }]}>
            <Pressable
              accessibilityRole="checkbox"
              accessibilityLabel={(item.done ? "Mark incomplete: " : "Mark complete: ") + item.text}
              accessibilityHint="Updates the checkbox in the source note"
              accessibilityState={{ checked: item.done }}
              onPress={() => toggleTask(item)}
              hitSlop={6}
              style={[styles.checkButton, { backgroundColor: item.done ? t.accent + "16" : t.sidebar }]}
            >
              <Ionicons name={item.done ? "checkmark-circle" : "ellipse-outline"} size={23} color={item.done ? t.accent : t.sub} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={"Open task: " + item.text + ". From " + item.noteTitle}
              accessibilityHint="Opens the note containing this task"
              onPress={() => router.push("/note/" + item.noteId)}
              style={{ flex: 1, minWidth: 0, gap: 6 }}
            >
              <Text style={{
                color: item.done ? t.sub : t.text,
                fontSize: 14,
                lineHeight: 20,
                fontWeight: item.done ? "500" : "600",
                textDecorationLine: item.done ? "line-through" : "none",
              }}>{item.text}</Text>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                <Ionicons name="document-text-outline" size={12} color={t.sub} />
                <Text style={{ color: t.sub, fontSize: 11, flex: 1 }} numberOfLines={1}>{item.noteTitle}</Text>
              </View>
            </Pressable>
            <Ionicons name="chevron-forward" size={15} color={t.sub} />
          </View>
        )}
        ListEmptyComponent={
          <View style={[styles.emptyState, { backgroundColor: t.card, borderColor: t.border }]}>
            <View style={[styles.emptyIcon, { backgroundColor: t.sidebar }]}>
              <Ionicons name={search.trim() ? "search-outline" : total === 0 ? "sparkles-outline" : "checkmark-done-outline"} size={26} color={t.accent} />
            </View>
            <Text style={{ color: t.text, fontSize: 16, fontWeight: "800", textAlign: "center" }}>{emptyTitle}</Text>
            <Text style={{ color: t.sub, fontSize: 12, lineHeight: 18, textAlign: "center", maxWidth: 280 }}>{emptyMessage}</Text>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingBottom: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  backButton: { width: 38, height: 38, alignItems: "center", justifyContent: "center" },
  headerTitle: { fontSize: 18, fontWeight: "800", letterSpacing: -0.3 },
  headerIcon: { width: 38, height: 38, alignItems: "center", justifyContent: "center", borderRadius: 13 },
  listContent: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 36, flexGrow: 1 },
  hero: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, padding: 16, gap: 14 },
  heroTop: { flexDirection: "row", alignItems: "center", gap: 14 },
  eyebrow: { fontSize: 9, fontWeight: "800", letterSpacing: 1.15 },
  progressBadge: { width: 64, height: 64, alignItems: "center", justifyContent: "center", borderRadius: 20, gap: 1 },
  progressTrack: { height: 7, borderRadius: 4, overflow: "hidden" },
  progressFill: { height: "100%", borderRadius: 4 },
  statRow: { flexDirection: "row", gap: 8 },
  stat: { flex: 1, minHeight: 57, borderRadius: 13, paddingHorizontal: 11, paddingVertical: 8, gap: 1 },
  filterRow: { flexDirection: "row", gap: 7 },
  filterChip: { flex: 1, minHeight: 40, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, paddingHorizontal: 7, borderWidth: StyleSheet.hairlineWidth, borderRadius: 13 },
  searchRow: { minHeight: 48, borderWidth: StyleSheet.hairlineWidth, borderRadius: 14, flexDirection: "row", alignItems: "center", gap: 9, paddingHorizontal: 12 },
  clearSearch: { minWidth: 28, minHeight: 34, alignItems: "center", justifyContent: "center" },
  sectionLabel: { fontSize: 10, fontWeight: "800", letterSpacing: 0.9 },
  taskCard: { flexDirection: "row", alignItems: "center", gap: 11, minHeight: 76, borderWidth: StyleSheet.hairlineWidth, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 12, marginBottom: 9 },
  checkButton: { width: 38, height: 38, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  emptyState: { minHeight: 220, flex: 1, alignItems: "center", justifyContent: "center", gap: 10, borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, padding: 24 },
  emptyIcon: { width: 58, height: 58, borderRadius: 19, alignItems: "center", justifyContent: "center", borderRadius: 19 },
});
