import React, { useMemo, useState } from "react";
import { View, Text, Pressable, TextInput, Alert } from "react-native";
import { PillScrollView as ScrollView } from "../components/PillScroll";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useStore } from "../lib/useStore";
import { useTheme, useHeaderInset } from "../lib/hooks";
import { isPrivateNote } from "../lib/notePrivacy";
import { canonicalizeTag } from "../lib/tags";

export default function TagManagerScreen() {
  const store = useStore();
  const t = useTheme();
  const inset = useHeaderInset();
  const [query, setQuery] = useState("");
  const [editingTag, setEditingTag] = useState<string | null>(null);
  const [nextName, setNextName] = useState("");

  const rows = useMemo(() => {
    const counts = new Map<string, number>();
    for (const note of store.activeNotes()) {
      if (isPrivateNote(note)) continue;
      for (const tag of note.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
    const q = query.trim().toLocaleLowerCase();
    return [...counts.entries()]
      .filter(([tag]) => !q || tag.toLocaleLowerCase().includes(q))
      .sort((a, b) => a[0].localeCompare(b[0]));
  }, [store, store.rev, query]);

  const beginRename = (tag: string) => {
    setEditingTag(tag);
    setNextName(tag);
  };
  const commitRename = () => {
    if (!editingTag) return;
    const normalized = canonicalizeTag(nextName);
    if (!normalized) {
      Alert.alert("Invalid tag", "Enter a non-empty tag name.");
      return;
    }
    const changed = store.renameTag(editingTag, normalized);
    setEditingTag(null);
    setNextName("");
    Alert.alert("Tag updated", changed + " note" + (changed === 1 ? "" : "s") + " updated, including nested tags.");
  };
  const confirmDelete = (tag: string) => {
    Alert.alert("Delete tag and nested tags?", "This removes the tag from all notes, including archived or trashed notes. Note content is unchanged.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => {
        const changed = store.deleteTag(tag);
        Alert.alert("Tag deleted", "Removed from " + changed + " notes.");
      } },
    ]);
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: inset }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingBottom: 12 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={() => router.back()} style={{ width: 38, height: 38, justifyContent: "center" }}>
          <Ionicons name="chevron-back" size={22} color={t.text} />
        </Pressable>
        <View style={{ flex: 1, marginLeft: 8 }}>
          <Text accessibilityRole="header" style={{ color: t.text, fontSize: 19, fontWeight: "700" }}>Tag Manager</Text>
          <Text style={{ color: t.sub, fontSize: 12 }}>Rename or delete tags across the entire library.</Text>
        </View>
      </View>
      <View style={{ paddingHorizontal: 16, paddingBottom: 10 }}>
        <TextInput accessibilityLabel="Search tags" placeholder="Filter tags…" placeholderTextColor={t.sub} value={query} onChangeText={setQuery} style={{ minHeight: 42, borderWidth: 1, borderColor: t.border, borderRadius: 10, paddingHorizontal: 12, color: t.text }} />
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 4, gap: 8, paddingBottom: 36 }}>
        {!rows.length && <Text style={{ color: t.sub, textAlign: "center", paddingTop: 48 }}>No visible tags yet. Add tags while editing a note.</Text>}
        {rows.map(([tag, count]) => (
          <View key={tag} style={{ borderWidth: 1, borderColor: t.border, borderRadius: 12, backgroundColor: t.card, padding: 12, gap: 9 }}>
            {editingTag === tag ? (
              <>
                <TextInput accessibilityLabel={"Rename tag " + tag} value={nextName} onChangeText={setNextName} autoFocus placeholder="New tag name" placeholderTextColor={t.sub} style={{ minHeight: 42, borderWidth: 1, borderColor: t.border, borderRadius: 8, paddingHorizontal: 10, color: t.text }} />
                <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
                  <Pressable accessibilityRole="button" onPress={() => setEditingTag(null)} style={{ minHeight: 36, paddingHorizontal: 12, justifyContent: "center" }}><Text style={{ color: t.sub }}>Cancel</Text></Pressable>
                  <Pressable accessibilityRole="button" onPress={commitRename} style={{ minHeight: 36, paddingHorizontal: 14, borderRadius: 8, backgroundColor: t.accent, justifyContent: "center" }}><Text style={{ color: t.accentText, fontWeight: "700" }}>Save</Text></Pressable>
                </View>
              </>
            ) : (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 9 }}>
                <Ionicons name="pricetag-outline" size={18} color={t.accent} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: t.text, fontWeight: "600", fontSize: 14 }}>{tag}</Text>
                  <Text style={{ color: t.sub, fontSize: 11 }}>{count} visible note{count === 1 ? "" : "s"} (private notes hidden)</Text>
                </View>
                <Pressable accessibilityRole="button" accessibilityLabel={"Rename " + tag} onPress={() => beginRename(tag)} style={{ minWidth: 38, minHeight: 38, alignItems: "center", justifyContent: "center" }}>
                  <Ionicons name="create-outline" size={18} color={t.sub} />
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel={"Delete " + tag + " and nested tags"} onPress={() => confirmDelete(tag)} style={{ minWidth: 38, minHeight: 38, alignItems: "center", justifyContent: "center" }}>
                  <Ionicons name="trash-outline" size={18} color={t.danger} />
                </Pressable>
              </View>
            )}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
