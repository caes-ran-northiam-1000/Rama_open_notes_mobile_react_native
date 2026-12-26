import React, { useMemo } from "react";
import { View, Text, Pressable, StyleSheet } from "react-native";
import { PillScrollView as ScrollView } from "../components/PillScroll";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useStore } from "../lib/useStore";
import { useTheme, useHeaderInset } from "../lib/hooks";
import { Note } from "../lib/types";

/** Kanban board: one column per folder, notes listed inside; tap to open. */
export default function KanbanScreen() {
  const store = useStore();
  const t = useTheme();
  const headerInset = useHeaderInset();

  const columns = useMemo(() => {
    const notes = store.activeNotes().filter((n) => !n.locked && !n.incognito && !n.fileName);
    const names = ["", ...store.folderNames()];
    return names.map((name) => ({
      name: name || "Unfiled",
      notes: notes.filter((n) => (n.folder || "") === name),
    })).filter((c) => c.notes.length > 0 || c.name !== "Unfiled");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.rev]);

  const renderNote = (n: Note) => (
    <Pressable
      key={n.id}
      accessibilityRole="button"
      accessibilityLabel={`Open note: ${n.title || "Untitled"}`}
      onPress={() => router.push(`/note/${n.id}`)}
      style={[styles.card, { backgroundColor: t.card, borderColor: t.border }]}
    >
      <Text style={{ color: t.text, fontSize: 13, fontWeight: "600" }} numberOfLines={2}>{n.title || "Untitled"}</Text>
      {!!n.tags.length && <Text style={{ color: t.sub, fontSize: 11, marginTop: 4 }} numberOfLines={1}>{n.tags.join(", ")}</Text>}
    </Pressable>
  );

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: headerInset }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingBottom: 5 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={() => router.back()} hitSlop={10} style={{ minWidth: 34, minHeight: 32, alignItems: "center", justifyContent: "center" }}><Ionicons name="chevron-back" size={22} color={t.text} /></Pressable>
        <Text accessibilityRole="header" style={{ color: t.text, fontSize: 18, fontWeight: "700", marginLeft: 8 }}>Board</Text>
      </View>
      <ScrollView horizontal contentContainerStyle={{ paddingHorizontal: 16, gap: 12, paddingBottom: 24 }}>
        {columns.map((col) => (
          <View key={col.name} style={{ width: 220 }}>
            <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 8, gap: 6 }}>
              <Ionicons name="folder-outline" size={14} color={t.sub} />
              <Text style={{ color: t.sub, fontSize: 12, fontWeight: "700", textTransform: "uppercase" }} numberOfLines={1}>{col.name}</Text>
              <Text style={{ color: t.sub, fontSize: 12 }}>({col.notes.length})</Text>
            </View>
            {col.notes.map(renderNote)}
          </View>
        ))}
        {!columns.length && <Text style={{ color: t.sub, marginTop: 40 }}>No notes to show</Text>}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, padding: 10, marginBottom: 8 },
});
