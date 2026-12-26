import React, { useMemo, useRef, useState } from "react";
import { View, Text, Pressable, StyleSheet, Alert } from "react-native";
import { PillFlatList as FlatList } from "../components/PillScroll";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useStore } from "../lib/useStore";
import { useTheme, useHeaderInset } from "../lib/hooks";
import * as FileSystem from "expo-file-system/legacy";
import { uid } from "../lib/id";

const DUPLICATE_THRESHOLD = 0.85;
const MAX_NOTES = 2000;
const MAX_INDEX_PROBES = 5_000;

function tokenize(s: string): Set<string> {
  return new Set(s.toLowerCase().replace(/[^\w\s]/g, " ").split(/\s+/).filter((w) => w.length > 2));
}

/** Jaccard similarity over pre-tokenized title+body sets. */
function similarity(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  let inter = 0;
  for (const w of small) if (large.has(w)) inter++;
  return inter / (a.size + b.size - inter);
}

export default function DupesScreen() {
  const store = useStore();
  const t = useTheme();
  const headerInset = useHeaderInset();
  const [busy, setBusy] = useState(false);
  const mergeLock = useRef(false);

  const { pairs, limited } = useMemo(() => {
    const eligible = store.activeNotes().filter((n) => !n.locked && !n.fileName && !n.incognito && n.body.trim().length > 20);
    const notes = eligible.slice(0, MAX_NOTES);
    let scanLimited = eligible.length > notes.length;
    const tokenSets = notes.map((n) => tokenize(n.title.slice(0, 2000) + " " + n.body.slice(0, 2000)));
    const frequency = new Map<string, number>();
    for (const tokens of tokenSets) {
      for (const token of tokens) frequency.set(token, (frequency.get(token) ?? 0) + 1);
    }
    const ordered = tokenSets.map((tokens) => [...tokens].sort((a, b) =>
      (frequency.get(a)! - frequency.get(b)!) || a.localeCompare(b)));
    const prefixes = ordered.map((tokens) => Math.max(0, tokens.length - Math.ceil(DUPLICATE_THRESHOLD * tokens.length) + 1));
    const index = new Map<string, number[]>();
    const seen = new Set<number>();
    const candidates: [number, number][] = [];
    let probes = 0;

    // Prefix filtering preserves every pair above the Jaccard threshold. The
    // probe budget bounds pathological common-token buckets on the JS thread.
    candidateLoop:
    for (let i = 0; i < ordered.length; i++) {
      for (let p = 0; p < prefixes[i]; p++) {
        const bucket = index.get(ordered[i][p]);
        if (!bucket) continue;
        for (const j of bucket) {
          if (probes++ >= MAX_INDEX_PROBES) {
            scanLimited = true;
            break candidateLoop;
          }
          const key = j * ordered.length + i;
          if (seen.has(key)) continue;
          seen.add(key);
          const min = Math.min(tokenSets[j].size, tokenSets[i].size);
          const max = Math.max(tokenSets[j].size, tokenSets[i].size);
          if (min / max <= DUPLICATE_THRESHOLD) continue;
          candidates.push([j, i]);
        }
      }
      for (let p = 0; p < prefixes[i]; p++) {
        const token = ordered[i][p];
        const bucket = index.get(token);
        if (bucket) bucket.push(i); else index.set(token, [i]);
      }
    }

    const matches = candidates.map(([j, i]) => ({
      a: notes[j], b: notes[i], score: similarity(tokenSets[j], tokenSets[i]),
    })).filter((pair) => pair.score > DUPLICATE_THRESHOLD)
      .sort((x, y) => y.score - x.score);
    return { pairs: matches.slice(0, 50), limited: scanLimited || matches.length > 50 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.rev]);

  const performMerge = async (keepId: string, dropId: string) => {
    if (mergeLock.current) return;
    const keep = store.note(keepId), drop = store.note(dropId);
    if (!keep || !drop || keep.deletedAt !== null || drop.deletedAt !== null) {
      Alert.alert("Couldn't merge notes", "One of these notes is no longer available.");
      return;
    }
    mergeLock.current = true;
    setBusy(true);
    const copied: string[] = [];
    try {
      const base = FileSystem.documentDirectory;
      if (!base) throw new Error("Document directory unavailable");
      const ensureDir = async (subdir: string) => {
        const dir = `${base}${subdir}/`;
        const info = await FileSystem.getInfoAsync(dir);
        if (!info.exists) await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
        if (info.exists && !info.isDirectory) throw new Error("Attachment directory unavailable");
        return dir;
      };
      const copyAsset = async (source: string, name: string, subdir: "files" | "images") => {
        if (!source) throw new Error("Attachment unavailable");
        const dir = await ensureDir(subdir);
        const safeName = (name.split(/[\\/]/).pop() || "attachment").replace(/[^\w.-]/g, "_") || "attachment";
        const dest = `${dir}${uid()}_${safeName}`;
        try {
          await FileSystem.copyAsync({ from: source, to: dest });
          const info = await FileSystem.getInfoAsync(dest);
          if (!info.exists || info.isDirectory) throw new Error("Copied attachment unavailable");
          copied.push(dest);
          return { path: dest, size: info.size };
        } catch (error) {
          await FileSystem.deleteAsync(dest, { idempotent: true }).catch(() => {});
          throw error;
        }
      };

      const images = [...(keep.images ?? [])];
      const files = [...(keep.files ?? [])];
      for (const f of drop.files ?? []) {
        const asset = await copyAsset(f.path, f.name || "file", "files");
        files.push({ ...f, id: uid(), path: asset.path, size: asset.size });
      }
      for (const uri of drop.images ?? []) {
        const name = uri.split(/[\\/]/).pop()?.split("?")[0] || "image";
        const asset = await copyAsset(uri, name, "images");
        images.push(asset.path);
      }
      const merged = `${keep.body.trim()}\n\n---\n\n${drop.body}`;
      const tags = [...new Set([...keep.tags, ...drop.tags])].slice(0, 10);
      store.updateNote(keepId, { body: merged, tags, images, files });
      store.trashNote(dropId);
    } catch {
      await Promise.all(copied.map((path) => FileSystem.deleteAsync(path, { idempotent: true }).catch(() => {})));
      Alert.alert("Couldn't merge notes", "One or more attachments couldn't be copied. No notes were changed.");
      return;
    } finally {
      mergeLock.current = false;
      setBusy(false);
    }
    Alert.alert("Merged", `"${drop.title || "Untitled"}" merged into "${keep.title || "Untitled"}" and trashed.`);
  };

  const merge = (keepId: string, dropId: string) => {
    const keep = store.note(keepId), drop = store.note(dropId);
    if (!keep || !drop || mergeLock.current) return;
    Alert.alert("Merge notes?", `Append "${drop.title || "Untitled"}" into "${keep.title || "Untitled"}"? Attachments are copied; the source moves to Trash.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Merge", onPress: () => { void performMerge(keepId, dropId); } },
    ]);
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: headerInset }}>
      <View style={{ paddingHorizontal: 16, paddingBottom: 5 }}>
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={() => router.back()} hitSlop={10} style={{ minWidth: 34, minHeight: 32, alignItems: "center", justifyContent: "center" }}><Ionicons name="chevron-back" size={22} color={t.text} /></Pressable>
          <Text accessibilityRole="header" style={{ color: t.text, fontSize: 18, fontWeight: "700", marginLeft: 8, flex: 1 }} numberOfLines={1}>Possible duplicates</Text>
        </View>
        <Text accessibilityLiveRegion="polite" style={{ color: t.sub, fontSize: 12, marginLeft: 32, marginTop: 2 }}>{busy ? "Merging notes…" : `${pairs.length} pairs${limited ? " · scan capped" : ""}`}</Text>
      </View>
      <FlatList
        data={pairs}
        keyExtractor={(item) => `${item.a.id}:${item.b.id}`}
        contentContainerStyle={{ padding: 16, gap: 10 }}
        ListEmptyComponent={<Text style={{ color: t.sub, textAlign: "center", marginTop: 40 }}>No near-duplicates found.</Text>}
        renderItem={({ item }) => (
          <View style={{ backgroundColor: t.card, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, padding: 12 }}>
            <Text style={{ color: t.sub, fontSize: 11, fontWeight: "700" }}>{Math.round(item.score * 100)}% match</Text>
            {[item.a, item.b].map((n) => (
              <Pressable
                key={n.id}
                accessibilityRole="button"
                accessibilityLabel={`Open ${n.title || "Untitled"}, ${n.body.length} characters`}
                onPress={() => router.push(`/note/${n.id}`)}
                style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 }}
              >
                <Ionicons name="document-text-outline" size={14} color={t.accent} />
                <Text style={{ color: t.text, fontSize: 14, flex: 1 }} numberOfLines={1}>{n.title || "Untitled"}</Text>
                <Text style={{ color: t.sub, fontSize: 11 }}>{n.body.length} chars</Text>
              </Pressable>
            ))}
            <View style={{ flexDirection: "row", gap: 8, marginTop: 6 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Keep ${item.a.title || "Untitled"} and merge ${item.b.title || "Untitled"}`}
                accessibilityHint="Copies attachments, appends note B into note A, and moves note B to Trash"
                accessibilityState={{ disabled: busy, busy }}
                disabled={busy}
                onPress={() => merge(item.a.id, item.b.id)}
                style={{ backgroundColor: t.accent + "22", borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6, opacity: busy ? 0.5 : 1 }}
              >
                <Text style={{ color: t.accent, fontSize: 12, fontWeight: "600" }}>Keep A, merge B</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Keep ${item.b.title || "Untitled"} and merge ${item.a.title || "Untitled"}`}
                accessibilityHint="Copies attachments, appends note A into note B, and moves note A to Trash"
                accessibilityState={{ disabled: busy, busy }}
                disabled={busy}
                onPress={() => merge(item.b.id, item.a.id)}
                style={{ backgroundColor: t.accent + "22", borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6, opacity: busy ? 0.5 : 1 }}
              >
                <Text style={{ color: t.accent, fontSize: 12, fontWeight: "600" }}>Keep B, merge A</Text>
              </Pressable>
            </View>
          </View>
        )}
      />
    </View>
  );
}
