import React, { useState, useSyncExternalStore } from "react";
import { View, Text, Pressable, StyleSheet, Modal } from "react-native";
import { PillScrollView as ScrollView } from "../components/PillScroll";
import { router, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { nowPlaying } from "../lib/nowPlaying";
import { useStore } from "../lib/useStore";
import { useTheme, useHeaderInset } from "../lib/hooks";
import { isAudioKind, kindOf } from "../lib/fileNotes";
import type { Note } from "../lib/types";
import { isNoteVisibleInAudioLibrary, isPrivateNote } from "../lib/notePrivacy";

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const isMemo = (p: string, n: string) => /\/voice_[^/]*\.m4a$/i.test(p) || /voice|memo|record/i.test(n ?? "");

interface AudioRow { uri: string; title: string; sub: string; noteId: string; memo: boolean }

function Row({ r, t, memo }: { r: AudioRow; t: any; memo: boolean }) {
  const np = useSyncExternalStore(nowPlaying.subscribe, nowPlaying.get);
  const isCur = np.track?.uri === r.uri;
  const playing = isCur && np.playing;
  const dur = isCur ? np.duration : 0;
  const cur = isCur ? np.position : 0;
  const pct = dur > 0 ? Math.min(1, cur / dur) : 0;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${r.title} — ${r.sub}`}
      onPress={() => r.noteId && router.push(`/note/${r.noteId}`)}
      style={{ backgroundColor: t.card, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, padding: 12, marginBottom: 10 }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={playing ? "Pause" : "Play"}
          onPress={() => { if (isCur) nowPlaying.toggle(); else nowPlaying.play(r.uri, r.title, r.noteId); }}
          style={{ width: 40, height: 40, borderRadius: memo ? 20 : 10, backgroundColor: t.accent, alignItems: "center", justifyContent: "center" }}
        >
          <Ionicons name={playing ? "pause" : "play"} size={18} color="#fff" />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={{ color: t.text, fontSize: 14, fontWeight: "600" }} numberOfLines={1}>{r.title}</Text>
          <Text style={{ color: t.sub, fontSize: 12 }} numberOfLines={1}>{r.sub}</Text>
        </View>
        {isCur && <Text style={{ color: t.sub, fontSize: 11, fontVariant: ["tabular-nums"] }}>{fmt(cur)}/{fmt(dur)}</Text>}
      </View>
      {isCur && dur > 0 && (
        <View style={{ height: 3, borderRadius: 2, backgroundColor: t.border, marginTop: 10, overflow: "hidden" }}>
          <View style={{ height: 3, width: `${Math.round(pct * 100)}%`, backgroundColor: t.accent }} />
        </View>
      )}
    </Pressable>
  );
}

/** Bottom player — same controls as the note editor preview, minus the artwork icon. */
function BottomPlayer({ t }: { t: any }) {
  const np = useSyncExternalStore(nowPlaying.subscribe, nowPlaying.get);
  const [barW, setBarW] = useState(0);
  if (!np.track) return null;
  const dur = np.duration;
  const frac = dur > 0 ? Math.min(1, np.position / dur) : 0;
  return (
    <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: t.card, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border, padding: 16, paddingBottom: 24, gap: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={np.playing ? "Pause" : "Play"}
          onPress={() => nowPlaying.toggle()}
          style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: t.accent, alignItems: "center", justifyContent: "center" }}
        >
          <Ionicons name={np.playing ? "pause" : "play"} size={22} color="#fff" />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={{ color: t.text, fontSize: 14, fontWeight: "600" }} numberOfLines={1}>{np.track.name}</Text>
          <Text style={{ color: t.sub, fontSize: 11, fontVariant: ["tabular-nums"] }}>{fmt(np.position)} / {fmt(dur)}</Text>
        </View>
      </View>
      <Pressable
        style={{ height: 26, justifyContent: "center" }}
        onLayout={(e) => setBarW(e.nativeEvent.layout.width)}
        onPress={(e) => {
          if (!barW || !dur) return;
          const x = Math.min(Math.max(e.nativeEvent.locationX, 0), barW);
          nowPlaying.seek((x / barW) * dur);
        }}
      >
        <View style={{ height: 4, borderRadius: 2, backgroundColor: t.border, overflow: "hidden" }}>
          <View style={{ height: 4, width: `${frac * 100}%`, backgroundColor: t.accent }} />
        </View>
      </Pressable>
      <View style={{ flexDirection: "row", gap: 10, justifyContent: "center" }}>
        {[0.75, 1, 1.25, 1.5, 2].map((sp) => (
          <Pressable key={sp} onPress={() => nowPlaying.setRate(sp)} hitSlop={6}
            style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, borderWidth: 1, borderColor: t.border }}>
            <Text style={{ color: t.sub, fontSize: 11 }}>{sp}×</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function collectAudio(notes: readonly Note[]): AudioRow[] {
  return notes.flatMap((n): AudioRow[] => {
    if (!isNoteVisibleInAudioLibrary(n)) return [];
    const rows: AudioRow[] = (n.files ?? []).flatMap((f: any): AudioRow[] => {
      const kind = kindOf(f.name ?? f.path);
      return (isAudioKind(kind) || (f.mime ?? "").startsWith("audio/") || isAudioKind(f.mime ?? ""))
        ? [{ uri: f.path, title: n.title || "Untitled", sub: f.name ?? "Audio", noteId: n.id, memo: isMemo(f.path, f.name ?? "") }]
        : [];
    });
    const fp = n.filePath && (isAudioKind(n.fileKind ?? kindOf(n.fileName ?? n.filePath)) || (n.fileKind ?? "").startsWith("audio/"))
      ? [{ uri: n.filePath, title: n.title || n.fileName || "Audio", sub: n.fileName ?? "Audio", noteId: n.id, memo: isMemo(n.filePath, n.fileName ?? n.title ?? "") } as AudioRow]
      : [];
    return [...rows, ...fp];
  });
}

export default function VoiceMemos() {
  const store = useStore();
  const t = useTheme();
  const headerInset = useHeaderInset();
  const params = useLocalSearchParams<{ note?: string; uri?: string }>();
  const [mode, setMode] = useState<"note" | "memos" | "music">(params.note ? "note" : "memos");
  const [menuOpen, setMenuOpen] = useState(false);
  const np = useSyncExternalStore(nowPlaying.subscribe, nowPlaying.get);

  const all = collectAudio(store.notes ?? []);
  React.useEffect(() => {
    if (params.uri) {
      const hit = all.find((r) => r.uri === params.uri);
      if (hit) nowPlaying.play(hit.uri, hit.title, hit.noteId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const noteScope = params.note;
  const scoped = noteScope ? all.filter((r) => r.noteId === noteScope) : all;
  const shown = (mode === "note" ? scoped : scoped.filter((r) => (mode === "memos" ? r.memo : !r.memo))).slice().sort((a, b) => a.title.localeCompare(b.title));

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: headerInset }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingBottom: 5 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={() => router.back()} hitSlop={10} style={{ minWidth: 34, minHeight: 32, alignItems: "center", justifyContent: "center" }}>
          <Ionicons name="chevron-back" size={22} color={t.text} />
        </Pressable>
        <Text accessibilityRole="header" style={{ color: t.text, fontSize: 18, fontWeight: "700", marginLeft: 8, flex: 1 }}>
          {mode === "note" ? (() => {
            const scopedNote = store.notes.find((n) => n.id === noteScope);
            return scopedNote && isPrivateNote(scopedNote) ? "Private note audio" : scopedNote?.title || "Note Audio";
          })() : mode === "memos" ? "Voice Memos" : "Music Files"}
        </Text>
        <Text style={{ color: t.sub, fontSize: 12 }}>{shown.length}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Audio options" accessibilityState={{ expanded: menuOpen }} onPress={() => setMenuOpen(true)} hitSlop={8} style={{ minWidth: 34, minHeight: 32, alignItems: "center", justifyContent: "center" }}>
          <Ionicons name="ellipsis-horizontal" size={18} color={t.text} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: np.track ? 190 : 40 }}>
        {shown.length === 0 ? (
          <View style={{ alignItems: "center", paddingTop: 60, gap: 10 }}>
            <Ionicons name={mode === "note" ? "musical-notes-outline" : mode === "memos" ? "mic-off-outline" : "musical-notes-outline"} size={40} color={t.sub} />
            <Text style={{ color: t.sub, fontSize: 14 }}>{mode === "note" ? "No audio in this note." : mode === "memos" ? "No voice memos yet — record one from a note." : "No music files attached to any note."}</Text>
          </View>
        ) : shown.map((r, i) => (
          <Row key={i} r={r} t={t} memo={mode === "memos"} />
        ))}
      </ScrollView>

      <BottomPlayer t={t} />

      <Modal accessibilityViewIsModal visible={menuOpen} transparent animationType="fade" onRequestClose={() => setMenuOpen(false)}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close options" style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "flex-end" }} onPress={() => setMenuOpen(false)}>
          <Pressable accessible={false} accessibilityViewIsModal style={{ backgroundColor: t.bg, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 32 }} onPress={(e) => e.stopPropagation()}>
            <Text style={{ color: t.sub, fontSize: 11, fontWeight: "700", letterSpacing: 1, marginBottom: 10 }}>AUDIO</Text>
            {((noteScope ? ([["musical-notes-outline", "This note's audio", "note"], ["mic-outline", "All voice memos", "memos"], ["musical-notes-outline", "All music files", "music"]] as const) : ([["mic-outline", "Show all voice memos", "memos"], ["musical-notes-outline", "Show all music files", "music"]] as const))).map(([icon, label, m]) => (
              <Pressable key={m} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: mode === m }} onPress={() => { setMode(m); setMenuOpen(false); }} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 13 }}>
                <Ionicons name={icon} size={19} color={mode === m ? t.accent : t.sub} />
                <Text style={{ color: mode === m ? t.accent : t.text, fontSize: 15, flex: 1 }}>{label}</Text>
                {mode === m && <Ionicons name="checkmark" size={16} color={t.accent} />}
              </Pressable>
            ))}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}
