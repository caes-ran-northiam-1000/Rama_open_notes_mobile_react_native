import React from "react";
import { View, Text, FlatList, Pressable, StyleSheet, Alert } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useStore } from "../lib/useStore";
import { useTheme } from "../lib/hooks";
import { STRINGS } from "../lib/strings";
import { EdgeFadeOverlay } from "../components/EdgeFade";
import { NOTE_COLORS } from "../lib/noteColors";
import { Note } from "../lib/types";
import { useSnackbar } from "../components/Snackbar";

function daysAgo(ts: number): string {
  const d = Math.floor((Date.now() - ts) / 86400_000);
  return d === 0 ? "today" : d === 1 ? "yesterday" : `${d} days`;
}
function daysUntilPurge(ts: number): number {
  return Math.max(0, 30 - Math.floor((Date.now() - ts) / 86400_000));
}
function displayTitle(n: Note): string {
  if (n.title.trim()) return n.title;
  const first = n.body.split("\n").map((l) => l.replace(/^[#>*\-\[\]\s]+/, "").trim()).find(Boolean);
  return first ? first.slice(0, 60) : "Untitled";
}
export default function TrashScreen() {
  const [selectMode, setSelectMode] = React.useState(false);
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const store = useStore();
  const t = useTheme();
  const notes = store.query({ trashed: true });

  return (
    <View style={[styles.root, { backgroundColor: t.bg }]}>
      <View style={[styles.header, { backgroundColor: t.sidebar, borderBottomColor: t.border }]}>
        <Pressable onPress={() => router.back()} hitSlop={8} style={styles.hbtn}>
          <Ionicons name="chevron-back" size={22} color={t.text} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: t.text }]}>{STRINGS.trashTitle}</Text>
        {notes.length > 0 && (
          <Pressable onPress={() => { setSelectMode((v) => !v); setSelected(new Set()); }} hitSlop={8} style={styles.hbtn}>
            <Ionicons name={selectMode ? "close" : "checkbox-outline"} size={20} color={selectMode ? t.accent : t.text} />
          </Pressable>
        )}
        {notes.length > 0 && !selectMode && (
          <Pressable onPress={() => Alert.alert("Empty Trash?", "This deletes all trashed notes permanently.", [
            { text: "Cancel", style: "cancel" },
            { text: "Delete All", style: "destructive", onPress: () => store.emptyTrash() },
          ])} hitSlop={8} style={styles.hbtn}>
            <Ionicons name="trash" size={18} color={t.danger} />
          </Pressable>
        )}
      </View>
      {selectMode && (
        <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 8, gap: 10, backgroundColor: t.card, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }}>
          <Pressable onPress={() => setSelected(new Set(notes.map((n) => n.id)))} hitSlop={6}>
            <Text style={{ color: t.accent, fontSize: 13, fontWeight: "600" }}>All</Text>
          </Pressable>
          <Text style={{ color: t.sub, fontSize: 13, flex: 1 }}>{selected.size} selected</Text>
          <Pressable onPress={() => { [...selected].forEach((id) => store.restoreNote(id)); setSelectMode(false); setSelected(new Set()); }} hitSlop={6} style={{ padding: 6 }}><Ionicons name="arrow-undo-outline" size={18} color={t.accent} /></Pressable>
          <Pressable onPress={() => Alert.alert("Delete permanently?", `${selected.size} note(s)`, [
            { text: "Cancel", style: "cancel" },
            { text: "Delete", style: "destructive", onPress: () => { [...selected].forEach((id) => store.deleteNoteForever(id)); setSelectMode(false); setSelected(new Set()); } },
          ])} hitSlop={6} style={{ padding: 6 }}><Ionicons name="trash-outline" size={18} color={t.danger} /></Pressable>
        </View>
      )}
      {notes.length === 0 ? (
        <View style={styles.empty}>
          <Ionicons name="trash-outline" size={48} color={t.sub} />
          <Text style={{ color: t.sub }}>Trash is empty</Text>
        </View>
      ) : (
        <View style={{ flex: 1 }}>
        <FlatList
          data={notes}
          keyExtractor={(n) => n.id}
          contentContainerStyle={{ padding: 12, gap: 8 }}
          renderItem={({ item }) => <TrashRow note={item} selected={selectMode && selected.has(item.id)} onPress={selectMode ? () => setSelected((p) => { const n = new Set(p); if (n.has(item.id)) n.delete(item.id); else n.add(item.id); return n; }) : undefined} />}
        />
        <EdgeFadeOverlay edges={["top", "bottom"]} />
        </View>
      )}
    </View>
  );
}

function TrashRow({ note, selected, onPress }: { note: Note; selected?: boolean; onPress?: () => void }) {
  const store = useStore();
  const t = useTheme();
  const snack = useSnackbar();
  return (
    <Pressable onPress={onPress} style={[styles.row, { backgroundColor: t.card, borderColor: selected ? t.accent : t.border, borderWidth: selected ? 2 : StyleSheet.hairlineWidth }]}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: NOTE_COLORS[note.color] === "#1E293B" ? "#F1F5F9" : t.text, fontWeight: "600" }} numberOfLines={1}>
          {displayTitle(note)}
        </Text>
        <Text style={{ color: t.sub, fontSize: 12 }} numberOfLines={1}>{note.body}</Text>
        <Text style={{ color: t.sub, fontSize: 10, marginTop: 2 }}>
          Deleted {daysAgo(note.deletedAt ?? 0)} ago{(() => {
            const daysLeft = daysUntilPurge(note.deletedAt ?? 0);
            return daysLeft > 0 ? ` · auto-deletes in ${daysLeft}d` : " · purges on next launch";
          })()}{note.folder ? " · " + note.folder : ""}
        </Text>
      </View>
      <Pressable onPress={() => { store.restoreNote(note.id); snack.show("Note restored"); }} hitSlop={6} style={styles.iconBtn}>
        <Ionicons name="arrow-undo-outline" size={18} color={t.accent} />
      </Pressable>
      <Pressable onPress={() => Alert.alert("Delete permanently?", displayTitle(note), [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: () => { store.deleteNoteForever(note.id); snack.show("Note deleted"); } },
      ])} hitSlop={6} style={styles.iconBtn}>
        <Ionicons name="close" size={18} color={t.danger} />
      </Pressable>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, paddingTop: 50, paddingBottom: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  hbtn: { padding: 8 },
  headerTitle: { flex: 1, fontSize: 16, fontWeight: "600", marginLeft: 6 },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10 },
  row: { flexDirection: "row", alignItems: "center", borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, padding: 12, gap: 8 },
  iconBtn: { padding: 6 },
});
