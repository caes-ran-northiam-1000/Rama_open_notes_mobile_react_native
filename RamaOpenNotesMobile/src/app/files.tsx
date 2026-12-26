import React, { useState } from "react";
import { View, Text, Pressable, StyleSheet, Modal, Image } from "react-native";
import { PillScrollView as ScrollView } from "../components/PillScroll";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Sharing from "expo-sharing";
import { useStore } from "../lib/useStore";
import { useTheme, useHeaderInset } from "../lib/hooks";
import { isAudioKind, isImageKind, isTextKind, isVideoKind, kindOf } from "../lib/fileNotes";
import { nowPlaying } from "../lib/nowPlaying";
import { visibleFileSources } from "../lib/fileLibrary";

interface FileItem { uri: string; name: string; kind: string; noteId: string; noteTitle: string; cat: string }

const CATS: { key: string; label: string; icon: string; match: (k: string, mime: string) => boolean }[] = [
  { key: "voice", label: "Voice Memos", icon: "mic", match: (k, m) => k === "m4a" || m.startsWith("audio/") },
  { key: "music", label: "Music & Audio", icon: "musical-notes", match: (k, m) => isAudioKind(k) || m.startsWith("audio/") },
  { key: "images", label: "Images", icon: "image", match: (k) => isImageKind(k) },
  { key: "video", label: "Videos", icon: "film", match: (k) => isVideoKind(k) },
  { key: "text", label: "Text & Code", icon: "document-text", match: (k, m) => isTextKind(k) || m.startsWith("text/") },
  { key: "docs", label: "Documents", icon: "document", match: () => true },
];

function catOf(kind: string, mime: string): string {
  if (isAudioKind(kind) || mime.startsWith("audio/")) return kind === "m4a" ? "voice" : "music";
  if (isImageKind(kind)) return "images";
  if (isVideoKind(kind)) return "video";
  if (isTextKind(kind) || mime.startsWith("text/")) return "text";
  return "docs";
}

export default function AllFiles() {
  const store = useStore();
  const t = useTheme();
  const headerInset = useHeaderInset();
  const [openCat, setOpenCat] = useState<string | null>(null);
  const [menu, setMenu] = useState<FileItem | null>(null);

  const items: FileItem[] = [];
  for (const n of visibleFileSources(store.notes)) {
    for (const img of n.images ?? []) {
      const kind = kindOf(img);
      items.push({ uri: img, name: img.split("/").pop() ?? "image", kind, noteId: n.id, noteTitle: n.title || "Untitled", cat: "images" });
    }
    for (const f of n.files ?? []) {
      const kind = kindOf(f.name ?? f.path);
      items.push({ uri: f.path, name: f.name ?? "file", kind, noteId: n.id, noteTitle: n.title || "Untitled", cat: catOf(kind, f.mime ?? "") });
    }
    if (n.filePath) {
      const kind = n.fileKind ?? kindOf(n.fileName ?? n.filePath);
      items.push({ uri: n.filePath, name: n.fileName ?? "file", kind, noteId: n.id, noteTitle: n.title || "Untitled", cat: catOf(kind, "") });
    }
  }
  const grouped = CATS.map((c) => ({ ...c, files: items.filter((i) => i.cat === c.key) })).filter((c) => c.files.length > 0);
  const active = grouped.find((c) => c.key === openCat);

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: headerInset }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingBottom: 5 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={() => openCat ? setOpenCat(null) : router.back()} hitSlop={10} style={{ minWidth: 34, minHeight: 32, alignItems: "center", justifyContent: "center" }}>
          <Ionicons name="chevron-back" size={22} color={t.text} />
        </Pressable>
        <Text accessibilityRole="header" style={{ color: t.text, fontSize: 18, fontWeight: "700", marginLeft: 8, flex: 1 }} numberOfLines={1}>
          {active ? active.label : "All Files"}
        </Text>
        <Text style={{ color: t.sub, fontSize: 12 }}>{active ? active.files.length : items.length}</Text>
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
        {!active ? grouped.map((c) => (
          <Pressable
            key={c.key}
            accessibilityRole="button"
            accessibilityLabel={`${c.label}, ${c.files.length} files`}
            onPress={() => setOpenCat(c.key)}
            style={{ flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: t.card, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, padding: 16, marginBottom: 10 }}
          >
            <View style={{ width: 42, height: 42, borderRadius: 12, backgroundColor: t.accent + "18", alignItems: "center", justifyContent: "center" }}>
              <Ionicons name={c.icon as any} size={20} color={t.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: t.text, fontSize: 15, fontWeight: "600" }}>{c.label}</Text>
              <Text style={{ color: t.sub, fontSize: 12 }}>{c.files.length} file{c.files.length === 1 ? "" : "s"}</Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={t.sub} />
          </Pressable>
        )) : active.files.map((f, i) => (
          <Pressable
            key={i}
            accessibilityRole="button"
            accessibilityLabel={`${f.name} from ${f.noteTitle}`}
            onPress={() => setMenu(f)}
            style={{ flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: t.card, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, padding: 12, marginBottom: 8 }}
          >
            {f.cat === "images" ? (
              <Image source={{ uri: f.uri }} style={{ width: 40, height: 40, borderRadius: 8 }} resizeMode="cover" />
            ) : (
              <View style={{ width: 40, height: 40, borderRadius: 8, backgroundColor: t.accent + "18", alignItems: "center", justifyContent: "center" }}>
                <Ionicons name={(KIND_ICON[f.kind] ?? "document-outline") as any} size={18} color={t.accent} />
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Text style={{ color: t.text, fontSize: 13, fontWeight: "600" }} numberOfLines={1}>{f.name}</Text>
              <Text style={{ color: t.sub, fontSize: 11 }} numberOfLines={1}>{f.noteTitle}</Text>
            </View>
            <Ionicons name="ellipsis-horizontal" size={16} color={t.sub} />
          </Pressable>
        ))}
        {active && active.files.length === 0 && <Text style={{ color: t.sub, textAlign: "center", marginTop: 40 }}>No files in this category.</Text>}
        {!active && items.length === 0 && (
          <View style={{ alignItems: "center", paddingTop: 60, gap: 10 }}>
            <Ionicons name="folder-open-outline" size={40} color={t.sub} />
            <Text style={{ color: t.sub, fontSize: 14 }}>No files yet — attach photos, audio, or documents to notes.</Text>
          </View>
        )}
      </ScrollView>

      {/* file actions sheet */}
      <Modal accessibilityViewIsModal visible={menu !== null} transparent animationType="fade" onRequestClose={() => setMenu(null)}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "flex-end" }} onPress={() => setMenu(null)}>
          <Pressable accessible={false} accessibilityViewIsModal style={{ backgroundColor: t.bg, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 32 }} onPress={(e) => e.stopPropagation()}>
            <Text style={{ color: t.sub, fontSize: 11, fontWeight: "700", letterSpacing: 1, marginBottom: 10 }} numberOfLines={1}>{(menu?.name ?? "FILE").toUpperCase()}</Text>
            {menu && ([
              ...(menu.cat === "voice" || menu.cat === "music" ? [
                { icon: "play-circle-outline", label: "Play", fn: () => { nowPlayingPlay(menu); setMenu(null); } },
                { icon: "document-outline", label: "Open note", fn: () => { router.push(`/note/${menu.noteId}`); setMenu(null); } },
              ] : [
                { icon: "open-outline", label: "Open note", fn: () => { router.push(`/note/${menu.noteId}`); setMenu(null); } },
              ]),
              { icon: "share-outline", label: "Share", fn: async () => { try { if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(menu.uri); } catch {} setMenu(null); } },
            ] as { icon: string; label: string; fn: () => void }[]).map((a) => (
              <Pressable key={a.label} accessibilityRole="button" accessibilityLabel={a.label} onPress={a.fn} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 13 }}>
                <Ionicons name={a.icon as any} size={19} color={t.accent} />
                <Text style={{ color: t.text, fontSize: 15, flex: 1 }}>{a.label}</Text>
                <Ionicons name="chevron-forward" size={15} color={t.sub} />
              </Pressable>
            ))}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

function nowPlayingPlay(f: FileItem) { nowPlaying.play(f.uri, f.name, f.noteId); }

const KIND_ICON: Record<string, string> = {
  m4a: "musical-note", mp3: "musical-note", pdf: "document-text", doc: "document-text",
  xls: "grid", ppt: "easel", zip: "archive", json: "code-slash", md: "document-text",
};
