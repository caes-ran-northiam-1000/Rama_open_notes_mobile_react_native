import React from "react";
import { View, Text, Pressable, StyleSheet, Alert } from "react-native";
import { PillFlatList as FlatList } from "../components/PillScroll";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useStore } from "../lib/useStore";
import { useTheme, useHeaderInset } from "../lib/hooks";
import { STRINGS } from "../lib/strings";
import { EdgeFadeOverlay } from "../components/EdgeFade";
import { NOTE_COLORS } from "../lib/noteColors";
import { Note } from "../lib/types";
import { useSnackbar } from "../components/Snackbar";
import { isPrivateNote, noteFolderForPublicSurface, notePreviewForPublicSurface } from "../lib/notePrivacy";

function daysAgo(ts: number): string {
  const d = Math.floor((Date.now() - ts) / 86400_000);
  return d === 0 ? "today" : d === 1 ? "yesterday" : `${d} days`;
}
function daysUntilPurge(ts: number): number {
  return Math.max(0, 30 - Math.floor((Date.now() - ts) / 86400_000));
}
function displayTitle(n: Note): string {
  if (isPrivateNote(n)) return "Private note";
  if (n.title.trim()) return n.title;
  const first = n.body.split("\n").map((l) => l.replace(/^[#>*\-\[\]\s]+/, "").trim()).find(Boolean);
  return first ? first.slice(0, 60) : "Untitled";
}
export default function TrashScreen() {
  const [selectMode, setSelectMode] = React.useState(false);
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const store = useStore();
  const t = useTheme();
  const headerInset = useHeaderInset();
  const notes = store.query({ trashed: true });

  return (
    <View style={[styles.root, { backgroundColor: t.bg }]}>
      <View style={[styles.header, { backgroundColor: t.sidebar, borderBottomColor: t.border, paddingTop: headerInset }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          onPress={() => router.back()}
          hitSlop={8}
          style={styles.hbtn}
        >
          <Ionicons name="chevron-back" size={22} color={t.text} />
        </Pressable>
        <Text accessibilityRole="header" style={[styles.headerTitle, { color: t.text }]}>{STRINGS.trashTitle}</Text>
        {notes.length > 0 && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={selectMode ? "Exit note selection" : "Select notes"}
            accessibilityState={{ selected: selectMode }}
            onPress={() => { setSelectMode((v) => !v); setSelected(new Set()); }}
            hitSlop={8}
            style={styles.hbtn}
          >
            <Ionicons name={selectMode ? "close" : "checkbox-outline"} size={20} color={selectMode ? t.accent : t.text} />
          </Pressable>
        )}
        {notes.length > 0 && !selectMode && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Empty Trash"
            accessibilityHint="Permanently deletes every note in Trash after confirmation"
            onPress={() => Alert.alert("Empty Trash?", "This deletes all trashed notes permanently.", [
              { text: "Cancel", style: "cancel" },
              { text: "Delete All", style: "destructive", onPress: () => store.emptyTrash() },
            ])}
            hitSlop={8}
            style={styles.hbtn}
          >
            <Ionicons name="trash" size={18} color={t.danger} />
          </Pressable>
        )}
      </View>
      {selectMode && (
        <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 8, gap: 10, backgroundColor: t.card, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Select all trashed notes" onPress={() => setSelected(new Set(notes.map((n) => n.id)))} hitSlop={6}>
            <Text style={{ color: t.accent, fontSize: 13, fontWeight: "600" }}>All</Text>
          </Pressable>
          <Text accessibilityLiveRegion="polite" style={{ color: t.sub, fontSize: 13, flex: 1 }}>{selected.size} selected</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Restore selected notes"
            accessibilityState={{ disabled: selected.size === 0 }}
            disabled={selected.size === 0}
            onPress={() => { [...selected].forEach((id) => store.restoreNote(id)); setSelectMode(false); setSelected(new Set()); }}
            hitSlop={6}
            style={{ padding: 6, opacity: selected.size === 0 ? 0.4 : 1 }}
          ><Ionicons name="arrow-undo-outline" size={18} color={t.accent} /></Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Delete selected notes permanently"
            accessibilityHint="Asks for confirmation before permanently deleting the selected notes"
            accessibilityState={{ disabled: selected.size === 0 }}
            disabled={selected.size === 0}
            onPress={() => Alert.alert("Delete permanently?", `${selected.size} note(s)`, [
              { text: "Cancel", style: "cancel" },
              { text: "Delete", style: "destructive", onPress: () => { [...selected].forEach((id) => store.deleteNoteForever(id)); setSelectMode(false); setSelected(new Set()); } },
            ])}
            hitSlop={6}
            style={{ padding: 6, opacity: selected.size === 0 ? 0.4 : 1 }}
          ><Ionicons name="trash-outline" size={18} color={t.danger} /></Pressable>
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
  const title = displayTitle(note);
  const selectionMode = !!onPress;
  const rowStyle = [styles.row, { backgroundColor: t.card, borderColor: selected ? t.accent : t.border, borderWidth: selected ? 2 : StyleSheet.hairlineWidth }];
  const content = (
    <>
      <View style={{ flex: 1 }}>
        <Text style={{ color: NOTE_COLORS[note.color] === "#2A2A3A" ? "#F1F5F9" : t.text, fontWeight: "600" }} numberOfLines={1}>
          {title}
        </Text>
        <Text style={{ color: t.sub, fontSize: 12 }} numberOfLines={1}>{notePreviewForPublicSurface(note)}</Text>
        <Text style={{ color: t.sub, fontSize: 10, marginTop: 2 }}>
          Deleted {daysAgo(note.deletedAt ?? 0)} ago{(() => {
            const daysLeft = daysUntilPurge(note.deletedAt ?? 0);
            return daysLeft > 0 ? ` · auto-deletes in ${daysLeft}d` : " · purges on next launch";
          })()}{noteFolderForPublicSurface(note) ? " · " + noteFolderForPublicSurface(note) : ""}
        </Text>
      </View>
      {!selectionMode && (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Restore ${title}`}
            accessibilityHint="Moves the note out of Trash"
            onPress={() => { store.restoreNote(note.id); snack.show("Note restored"); }}
            hitSlop={6}
            style={styles.iconBtn}
          >
            <Ionicons name="arrow-undo-outline" size={18} color={t.accent} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Delete ${title} permanently`}
            accessibilityHint="Asks for confirmation before permanently deleting the note"
            onPress={() => Alert.alert("Delete permanently?", title, [
              { text: "Cancel", style: "cancel" },
              { text: "Delete", style: "destructive", onPress: () => { store.deleteNoteForever(note.id); snack.show("Note deleted"); } },
            ])}
            hitSlop={6}
            style={styles.iconBtn}
          >
            <Ionicons name="close" size={18} color={t.danger} />
          </Pressable>
        </>
      )}
    </>
  );
  if (selectionMode) {
    return (
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={`${selected ? "Deselect" : "Select"} ${title}`}
        accessibilityHint="Toggles selection for bulk restore or permanent deletion"
        accessibilityState={{ checked: !!selected }}
        onPress={onPress}
        style={rowStyle}
      >
        {content}
      </Pressable>
    );
  }
  return <View style={rowStyle}>{content}</View>;
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, paddingTop: 0, paddingBottom: 5, borderBottomWidth: StyleSheet.hairlineWidth },
  hbtn: { padding: 5 },
  headerTitle: { flex: 1, fontSize: 16, fontWeight: "600", marginLeft: 6 },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10 },
  row: { flexDirection: "row", alignItems: "center", borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, padding: 12, gap: 8 },
  iconBtn: { padding: 6 },
});
