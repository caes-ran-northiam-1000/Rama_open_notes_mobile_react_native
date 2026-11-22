import React, { useMemo, useState } from "react";
import { View, Text, FlatList, Pressable, StyleSheet, Alert } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useStore } from "../lib/useStore";
import { useTheme } from "../lib/hooks";

/** Jaccard similarity over title+body word tokens; flags pairs > 0.9. */
function similarity(a: string, b: string): number {
  const tok = (s: string) => new Set(s.toLowerCase().replace(/[^\w\s]/g, " ").split(/\s+/).filter((w) => w.length > 2));
  const A = tok(a), B = tok(b);
  if (!A.size || !B.size) return 0;
  let inter = 0; for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}

export default function DupesScreen() {
  const store = useStore();
  const t = useTheme();
  const [busy, setBusy] = useState(false);

  const pairs = useMemo(() => {
    const notes = store.activeNotes().filter((n) => !n.locked && !n.fileName && n.body.trim().length > 20);
    const out: { a: any; b: any; score: number }[] = [];
    for (let i = 0; i < notes.length; i++)
      for (let j = i + 1; j < notes.length; j++) {
        const score = similarity(notes[i].title + " " + notes[i].body.slice(0, 2000), notes[j].title + " " + notes[j].body.slice(0, 2000));
        if (score > 0.85) out.push({ a: notes[i], b: notes[j], score });
      }
    return out.sort((x, y) => y.score - x.score).slice(0, 50);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.rev]);

  const merge = (keepId: string, dropId: string) => {
    const keep = store.note(keepId), drop = store.note(dropId);
    if (!keep || !drop) return;
    setBusy(true);
    const merged = `${keep.body.trim()}\n\n---\n\n${drop.body}`;
    const tags = [...new Set([...keep.tags, ...drop.tags])].slice(0, 10);
    store.updateNote(keepId, { body: merged, tags });
    store.trashNote(dropId);
    setBusy(false);
    Alert.alert("Merged", `"${drop.title || "Untitled"}" merged into "${keep.title || "Untitled"}" and trashed.`);
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: 56 }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingBottom: 10 }}>
        <Pressable onPress={() => router.back()} hitSlop={10}><Ionicons name="chevron-back" size={24} color={t.text} /></Pressable>
        <Text style={{ color: t.text, fontSize: 18, fontWeight: "700", marginLeft: 8 }}>Possible duplicates</Text>
        <Text style={{ color: t.sub, fontSize: 12, marginLeft: 8 }}>{pairs.length} pairs</Text>
      </View>
      <FlatList
        data={pairs}
        keyExtractor={(_, i) => String(i)}
        contentContainerStyle={{ padding: 16, gap: 10 }}
        ListEmptyComponent={<Text style={{ color: t.sub, textAlign: "center", marginTop: 40 }}>No near-duplicates found.</Text>}
        renderItem={({ item }) => (
          <View style={{ backgroundColor: t.card, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, padding: 12 }}>
            <Text style={{ color: t.sub, fontSize: 11, fontWeight: "700" }}>{Math.round(item.score * 100)}% match</Text>
            {[item.a, item.b].map((n) => (
              <Pressable key={n.id} onPress={() => router.push(`/note/${n.id}`)} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 }}>
                <Ionicons name="document-text-outline" size={14} color={t.accent} />
                <Text style={{ color: t.text, fontSize: 14, flex: 1 }} numberOfLines={1}>{n.title || "Untitled"}</Text>
                <Text style={{ color: t.sub, fontSize: 11 }}>{n.body.length} chars</Text>
              </Pressable>
            ))}
            <View style={{ flexDirection: "row", gap: 8, marginTop: 6 }}>
              <Pressable disabled={busy} onPress={() => merge(item.a.id, item.b.id)} style={{ backgroundColor: t.accent + "22", borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6 }}>
                <Text style={{ color: t.accent, fontSize: 12, fontWeight: "600" }}>Keep A, merge B</Text>
              </Pressable>
              <Pressable disabled={busy} onPress={() => merge(item.b.id, item.a.id)} style={{ backgroundColor: t.accent + "22", borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6 }}>
                <Text style={{ color: t.accent, fontSize: 12, fontWeight: "600" }}>Keep B, merge A</Text>
              </Pressable>
            </View>
          </View>
        )}
      />
    </View>
  );
}
