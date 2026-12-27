import React, { useMemo, useState, useSyncExternalStore } from "react";
import { View, Text, TextInput, Pressable, StyleSheet } from "react-native";
import { PillScrollView as ScrollView } from "../components/PillScroll";
import { router, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { FadeIn, PressableScale } from "../components/Animated";
import { nowPlaying } from "../lib/nowPlaying";
import { useStore } from "../lib/useStore";
import { store } from "../lib/store";
import { useTheme, useHeaderInset } from "../lib/hooks";
import { isAudioKind, kindOf } from "../lib/fileNotes";
import type { Note } from "../lib/types";
import { isNoteVisibleInAudioLibrary, isPrivateNote } from "../lib/notePrivacy";

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const isMemo = (path: string, name: string) => { const normalized = path.toLowerCase(); return (normalized.includes("/voice_") && normalized.endsWith(".m4a")) || /voice|memo|record/i.test(name); };

interface AudioRow {
  uri: string;
  title: string;
  sub: string;
  noteId: string;
  memo: boolean;
}

type Theme = ReturnType<typeof useTheme>;
type PlaybackState = ReturnType<typeof nowPlaying.get>;
type PlayAudio = (row: AudioRow) => void;

function collectAudio(notes: readonly Note[]): AudioRow[] {
  return notes.flatMap((note): AudioRow[] => {
    if (!isNoteVisibleInAudioLibrary(note)) return [];

    const attachments: AudioRow[] = (note.files ?? []).flatMap((file): AudioRow[] => {
      const kind = kindOf(file.name || file.path);
      const audio = isAudioKind(kind) || (file.mime || "").startsWith("audio/") || isAudioKind(file.mime || "");
      return audio
        ? [{
            uri: file.path,
            title: note.title || "Untitled",
            sub: file.name || "Audio attachment",
            noteId: note.id,
            memo: isMemo(file.path, file.name || ""),
          }]
        : [];
    });

    const primaryIsAudio = !!note.filePath && (
      isAudioKind(note.fileKind || kindOf(note.fileName || note.filePath)) ||
      (note.fileKind || "").startsWith("audio/")
    );
    const primary: AudioRow[] = primaryIsAudio && note.filePath
      ? [{
          uri: note.filePath,
          title: note.title || note.fileName || "Audio",
          sub: note.fileName || "Audio note",
          noteId: note.id,
          memo: isMemo(note.filePath, note.fileName || note.title || ""),
        }]
      : [];

    return [...attachments, ...primary];
  });
}

interface AudioItemProps {
  row: AudioRow;
  theme: Theme;
  isCurrent: boolean;
  playing: boolean;
  position: number;
  duration: number;
  onPlay: PlayAudio;
}

const AudioItem = React.memo(function AudioItem({
  row, theme, isCurrent, playing, position, duration, onPlay,
}: AudioItemProps) {
  const progress = duration > 0 ? Math.min(1, position / duration) : 0;
  return (
    <View style={[styles.audioCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
      <View style={styles.audioRow}>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={playing ? `Pause ${row.title}` : `Play ${row.title}`}
          onPress={() => onPlay(row)}
          style={[styles.playButton, { backgroundColor: theme.accent }]}
        >
          <Ionicons name={playing ? "pause" : "play"} size={18} color="#FFFFFF" />
        </PressableScale>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Open note: ${row.title}`}
          onPress={() => router.push(`/note/${row.noteId}`)}
          style={styles.audioDetails}
        >
          <Text numberOfLines={1} style={[styles.audioTitle, { color: theme.text }]}>{row.title}</Text>
          <Text numberOfLines={1} style={[styles.audioSubtitle, { color: theme.sub }]}>{row.sub}</Text>
        </Pressable>
        <View style={[styles.kindBadge, { backgroundColor: row.memo ? theme.accent + "18" : theme.sidebar }]}>
          <Text style={{ color: row.memo ? theme.accent : theme.sub, fontSize: 9, fontWeight: "800", letterSpacing: 0.7 }}>
            {row.memo ? "MEMO" : "AUDIO"}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Open note: ${row.title}`}
          onPress={() => router.push(`/note/${row.noteId}`)}
          hitSlop={8}
          style={styles.openButton}
        >
          <Ionicons name="chevron-forward" size={16} color={theme.sub} />
        </Pressable>
      </View>
      {isCurrent && (
        <View style={styles.progressArea}>
          <View style={[styles.progressTrack, { backgroundColor: theme.border }]}>
            <View style={[styles.progressFill, { width: `${progress * 100}%`, backgroundColor: theme.accent }]} />
          </View>
          <View style={styles.timeRow}>
            <Text style={[styles.timeText, { color: theme.sub }]}>{fmt(position)}</Text>
            <Text style={[styles.timeText, { color: theme.sub }]}>{fmt(duration)}</Text>
          </View>
        </View>
      )}
    </View>
  );
}, (previous, next) => {
  // Playback ticks should only repaint the active row, not every item in the list.
  return previous.row === next.row &&
    previous.isCurrent === next.isCurrent &&
    previous.playing === next.playing &&
    previous.position === next.position &&
    previous.duration === next.duration &&
    previous.onPlay === next.onPlay &&
    previous.theme.bg === next.theme.bg &&
    previous.theme.card === next.theme.card &&
    previous.theme.sidebar === next.theme.sidebar &&
    previous.theme.text === next.theme.text &&
    previous.theme.sub === next.theme.sub &&
    previous.theme.border === next.theme.border &&
    previous.theme.accent === next.theme.accent;
});

function BottomPlayer({ theme, playback }: { theme: Theme; playback: PlaybackState }) {
  const [barWidth, setBarWidth] = useState(0);
  if (!playback.track) return null;

  const duration = playback.duration;
  const fraction = duration > 0 ? Math.min(1, playback.position / duration) : 0;
  return (
    <View style={[styles.player, { backgroundColor: theme.card, borderTopColor: theme.border }]}>
      <View style={styles.playerTop}>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={playback.playing ? "Pause audio" : "Resume audio"}
          onPress={() => nowPlaying.toggle()}
          style={[styles.playerButton, { backgroundColor: theme.accent }]}
        >
          <Ionicons name={playback.playing ? "pause" : "play"} size={20} color="#FFFFFF" />
        </PressableScale>
        <View style={{ flex: 1, gap: 3 }}>
          <Text numberOfLines={1} style={[styles.playerTitle, { color: theme.text }]}>{playback.track.name}</Text>
          <Text style={[styles.playerSubtitle, { color: theme.sub }]}>
            {fmt(playback.position)} <Text style={{ color: theme.border }}> / </Text>{fmt(duration)}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Stop playback"
          onPress={() => nowPlaying.stop()}
          hitSlop={10}
          style={styles.stopButton}
        >
          <Ionicons name="close" size={19} color={theme.sub} />
        </Pressable>
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Seek through audio"
        style={styles.seekTouch}
        onLayout={(event) => setBarWidth(event.nativeEvent.layout.width)}
        onPress={(event) => {
          if (!barWidth || !duration) return;
          const x = Math.min(Math.max(event.nativeEvent.locationX, 0), barWidth);
          nowPlaying.seek((x / barWidth) * duration);
        }}
      >
        <View style={[styles.progressTrack, { backgroundColor: theme.border }]}>
          <View style={[styles.progressFill, { width: `${fraction * 100}%`, backgroundColor: theme.accent }]} />
        </View>
      </Pressable>

      <View style={styles.speedRow}>
        {[0.75, 1, 1.25, 1.5, 2].map((speed) => (
          <Pressable
            key={speed}
            accessibilityRole="button"
            accessibilityLabel={`Playback speed ${speed} times`}
            accessibilityState={{ selected: playback.rate === speed }}
            onPress={() => nowPlaying.setRate(speed)}
            hitSlop={6}
            style={[styles.speedChip, {
              borderColor: playback.rate === speed ? theme.accent : theme.border,
              backgroundColor: playback.rate === speed ? theme.accent + "14" : "transparent",
            }]}
          >
            <Text style={[styles.speedText, { color: playback.rate === speed ? theme.accent : theme.sub }]}>{speed}×</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

export default function VoiceMemos() {
  const revision = useStore((state) => state.rev);
  const theme = useTheme();
  const headerInset = useHeaderInset();
  const params = useLocalSearchParams<{ note?: string; uri?: string }>();
  const [mode, setMode] = useState<"note" | "memos" | "music">(params.note ? "note" : "memos");
  const [query, setQuery] = useState("");
  const playback = useSyncExternalStore(nowPlaying.subscribe, nowPlaying.get);

  // The note store mutates its arrays in place; rev is its stable change signal.
  const allAudio = useMemo(() => collectAudio(store.notes ?? []), [revision]);
  const scopedAudio = useMemo(
    () => params.note ? allAudio.filter((row) => row.noteId === params.note) : allAudio,
    [allAudio, params.note],
  );
  const visibleAudio = useMemo(() => {
    const byMode = mode === "note"
      ? scopedAudio
      : (params.note ? scopedAudio : allAudio).filter((row) => mode === "memos" ? row.memo : !row.memo);
    const needle = query.trim().toLocaleLowerCase();
    return byMode
      .filter((row) => !needle || `${row.title} ${row.sub}`.toLocaleLowerCase().includes(needle))
      .slice()
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [allAudio, mode, params.note, query, scopedAudio]);

  React.useEffect(() => {
    if (!params.uri) return;
    const hit = allAudio.find((row) => row.uri === params.uri);
    if (hit) nowPlaying.play(hit.uri, hit.title, hit.noteId);
  }, [allAudio, params.uri]);

  const scopedNote = params.note ? store.notes.find((note) => note.id === params.note) : undefined;
  const title = mode === "note"
    ? (scopedNote && isPrivateNote(scopedNote) ? "Private note audio" : scopedNote?.title || "Note audio")
    : "Voice Memos";
  const memoCount = scopedAudio.filter((row) => row.memo).length;
  const audioCount = scopedAudio.length - memoCount;
  const playAudio = React.useCallback((row: AudioRow) => {
    if (playback.track?.uri === row.uri) nowPlaying.toggle();
    else nowPlaying.play(row.uri, row.title, row.noteId);
  }, [playback.track?.uri]);

  const startRecording = () => {
    const note = store.createNote({
      title: `Voice Memo · ${new Date().toLocaleString()}`,
      body: "",
    });
    // The editor owns permission, recording lifecycle, and durable audio attachment.
    router.push(`/note/${note.id}?record=1`);
  };

  const modes = params.note
    ? [
        { id: "note" as const, label: "This note", count: scopedAudio.length },
        { id: "memos" as const, label: "Voice memos", count: memoCount },
        { id: "music" as const, label: "Other audio", count: audioCount },
      ]
    : [
        { id: "memos" as const, label: "Voice memos", count: memoCount },
        { id: "music" as const, label: "Other audio", count: audioCount },
      ];

  return (
    <View style={[styles.root, { backgroundColor: theme.bg, paddingTop: headerInset }]}>
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          onPress={() => router.back()}
          hitSlop={10}
          style={[styles.backButton, { backgroundColor: theme.card, borderColor: theme.border }]}
        >
          <Ionicons name="chevron-back" size={20} color={theme.text} />
        </Pressable>
        <View style={{ flex: 1, gap: 2 }}>
          <Text accessibilityRole="header" numberOfLines={1} style={[styles.headerTitle, { color: theme.text }]}>{title}</Text>
          <Text style={[styles.headerSubtitle, { color: theme.sub }]}>Your recordings and saved audio</Text>
        </View>
        <View style={[styles.countBadge, { backgroundColor: theme.accent + "18" }]}>
          <Text style={[styles.countText, { color: theme.accent }]}>{visibleAudio.length}</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: playback.track ? 238 : 48 }}>
        <FadeIn distance={8} duration={260}>
          <View style={[styles.hero, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <View style={styles.heroTop}>
              <View style={[styles.heroIcon, { backgroundColor: theme.accent + "18" }]}>
                <Ionicons name="mic-outline" size={25} color={theme.accent} />
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={[styles.heroTitle, { color: theme.text }]}>A home for your voice</Text>
                <Text style={[styles.heroDescription, { color: theme.sub }]}>
                  Capture a thought now. Find and replay it whenever you need it.
                </Text>
              </View>
            </View>
            <View style={[styles.heroStats, { borderTopColor: theme.border }]}>
              <View style={styles.stat}>
                <Text style={[styles.statValue, { color: theme.text }]}>{memoCount.toLocaleString()}</Text>
                <Text style={[styles.statLabel, { color: theme.sub }]}>VOICE MEMOS</Text>
              </View>
              <View style={styles.stat}>
                <Text style={[styles.statValue, { color: theme.text }]}>{audioCount.toLocaleString()}</Text>
                <Text style={[styles.statLabel, { color: theme.sub }]}>OTHER AUDIO</Text>
              </View>
              <View style={styles.stat}>
                <Text style={[styles.statValue, { color: theme.text }]}>{scopedAudio.length.toLocaleString()}</Text>
                <Text style={[styles.statLabel, { color: theme.sub }]}>IN LIBRARY</Text>
              </View>
            </View>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel="Start a new voice recording"
              onPress={startRecording}
              style={[styles.recordButton, { backgroundColor: theme.accent }]}
            >
              <Ionicons name="radio-button-on" size={17} color="#FFFFFF" />
              <Text style={styles.recordButtonText}>Record a voice memo</Text>
              <Ionicons name="arrow-forward" size={16} color="#FFFFFF" />
            </PressableScale>
          </View>
        </FadeIn>

        <View style={[styles.modeBar, { backgroundColor: theme.sidebar }]}>
          {modes.map((item) => {
            const selected = mode === item.id;
            return (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityLabel={item.label}
                accessibilityState={{ selected }}
                onPress={() => setMode(item.id)}
                style={[styles.modeButton, selected && { backgroundColor: theme.card, shadowColor: "#000000", shadowOpacity: 0.07, shadowRadius: 5, elevation: 1 }]}
              >
                <Text numberOfLines={1} style={{ color: selected ? theme.text : theme.sub, fontSize: 12, fontWeight: selected ? "700" : "600" }}>
                  {item.label}
                </Text>
                <Text style={{ color: selected ? theme.accent : theme.sub, fontSize: 10, fontWeight: "700", fontVariant: ["tabular-nums"] }}>
                  {item.count}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={[styles.searchBox, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Ionicons name="search" size={17} color={theme.sub} />
          <TextInput
            accessibilityLabel="Search voice memos and audio"
            value={query}
            onChangeText={setQuery}
            placeholder="Search recordings"
            placeholderTextColor={theme.sub}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            style={[styles.searchInput, { color: theme.text }]}
          />
          {!!query && (
            <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setQuery("")} hitSlop={8}>
              <Ionicons name="close-circle" size={17} color={theme.sub} />
            </Pressable>
          )}
        </View>

        <View style={styles.listHeading}>
          <Text style={[styles.listTitle, { color: theme.text }]}>
            {mode === "note" ? "NOTE AUDIO" : mode === "memos" ? "YOUR RECORDINGS" : "SAVED AUDIO"}
          </Text>
          <Text style={[styles.listCount, { color: theme.sub }]}>{visibleAudio.length} item{visibleAudio.length === 1 ? "" : "s"}</Text>
        </View>

        {visibleAudio.length === 0 ? (
          <View style={[styles.emptyState, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <View style={[styles.emptyIcon, { backgroundColor: theme.sidebar }]}>
              <Ionicons name={query ? "search-outline" : mode === "music" ? "musical-notes-outline" : "mic-off-outline"} size={25} color={theme.sub} />
            </View>
            <Text style={[styles.emptyTitle, { color: theme.text }]}>
              {query ? "No matching recordings" : mode === "note" ? "No audio in this note" : mode === "memos" ? "Your first memo starts here" : "No other audio yet"}
            </Text>
            <Text style={[styles.emptyDescription, { color: theme.sub }]}>
              {query
                ? "Try a different title or attachment name."
                : mode === "memos"
                  ? "Record a thought and it will be saved as an audio attachment in your notes."
                  : mode === "note"
                    ? "Audio attached to this note will appear here."
                    : "Audio files attached to notes will appear in this collection."}
            </Text>
            {query ? (
              <Pressable onPress={() => setQuery("")} style={styles.emptyAction}>
                <Text style={{ color: theme.accent, fontSize: 13, fontWeight: "700" }}>Clear search</Text>
              </Pressable>
            ) : mode === "memos" ? (
              <PressableScale onPress={startRecording} style={[styles.emptyRecord, { backgroundColor: theme.accent }]}>
                <Ionicons name="mic" size={15} color="#FFFFFF" />
                <Text style={styles.recordButtonText}>Start recording</Text>
              </PressableScale>
            ) : null}
          </View>
        ) : (
          <View style={{ gap: 10 }}>
            {visibleAudio.map((row) => {
              const isCurrent = playback.track?.uri === row.uri;
              return (
                <AudioItem
                  key={`${row.noteId}:${row.uri}`}
                  row={row}
                  theme={theme}
                  isCurrent={isCurrent}
                  playing={isCurrent && playback.playing}
                  position={isCurrent ? playback.position : 0}
                  duration={isCurrent ? playback.duration : 0}
                  onPlay={playAudio}
                />
              );
            })}
          </View>
        )}
      </ScrollView>

      <BottomPlayer theme={theme} playback={playback} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", gap: 11, paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  backButton: { width: 38, height: 38, borderRadius: 19, borderWidth: StyleSheet.hairlineWidth, alignItems: "center", justifyContent: "center" },
  headerTitle: { fontSize: 17, fontWeight: "700", letterSpacing: -0.25 },
  headerSubtitle: { fontSize: 11 },
  countBadge: { minWidth: 34, height: 30, paddingHorizontal: 9, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  countText: { fontSize: 12, fontWeight: "800", fontVariant: ["tabular-nums"] },
  hero: { borderRadius: 22, borderWidth: StyleSheet.hairlineWidth, padding: 17, marginBottom: 18 },
  heroTop: { flexDirection: "row", alignItems: "center", gap: 13 },
  heroIcon: { width: 50, height: 50, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  heroTitle: { fontSize: 18, fontWeight: "800", letterSpacing: -0.45 },
  heroDescription: { fontSize: 12, lineHeight: 18 },
  heroStats: { flexDirection: "row", gap: 8, borderTopWidth: StyleSheet.hairlineWidth, marginTop: 17, paddingTop: 14, marginBottom: 14 },
  stat: { flex: 1, gap: 3 },
  statValue: { fontSize: 19, fontWeight: "800", fontVariant: ["tabular-nums"] },
  statLabel: { fontSize: 8, fontWeight: "800", letterSpacing: 0.65 },
  recordButton: { minHeight: 46, borderRadius: 14, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9 },
  recordButtonText: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" },
  modeBar: { flexDirection: "row", borderRadius: 15, padding: 4, gap: 4, marginBottom: 13 },
  modeButton: { flex: 1, minHeight: 42, borderRadius: 11, paddingHorizontal: 5, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 6 },
  searchBox: { minHeight: 46, borderRadius: 13, borderWidth: StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", paddingHorizontal: 13, gap: 9, marginBottom: 20 },
  searchInput: { flex: 1, fontSize: 13, paddingVertical: 9 },
  listHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 11, marginHorizontal: 2 },
  listTitle: { fontSize: 10, fontWeight: "800", letterSpacing: 1.1 },
  listCount: { fontSize: 11, fontVariant: ["tabular-nums"] },
  audioCard: { borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, padding: 12 },
  audioRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  playButton: { width: 42, height: 42, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  audioDetails: { flex: 1, gap: 3, minWidth: 0, justifyContent: "center" },
  audioTitle: { fontSize: 13, fontWeight: "700" },
  audioSubtitle: { fontSize: 11 },
  kindBadge: { paddingHorizontal: 8, paddingVertical: 5, borderRadius: 8 },
  openButton: { width: 23, height: 34, alignItems: "center", justifyContent: "center" },
  progressArea: { marginTop: 11, paddingHorizontal: 2 },
  progressTrack: { height: 4, borderRadius: 3, overflow: "hidden" },
  progressFill: { height: "100%", borderRadius: 3 },
  timeRow: { flexDirection: "row", justifyContent: "space-between", marginTop: 5 },
  timeText: { fontSize: 10, fontVariant: ["tabular-nums"] },
  emptyState: { alignItems: "center", borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 22, paddingVertical: 30 },
  emptyIcon: { width: 54, height: 54, borderRadius: 18, alignItems: "center", justifyContent: "center", marginBottom: 13 },
  emptyTitle: { fontSize: 15, fontWeight: "700", textAlign: "center" },
  emptyDescription: { fontSize: 12, lineHeight: 18, textAlign: "center", marginTop: 6, maxWidth: 290 },
  emptyAction: { marginTop: 14, padding: 8 },
  emptyRecord: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11, marginTop: 16 },
  player: { position: "absolute", left: 0, right: 0, bottom: 0, borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16, paddingTop: 13, paddingBottom: 24, gap: 10, elevation: 12 },
  playerTop: { flexDirection: "row", alignItems: "center", gap: 11 },
  playerButton: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  playerTitle: { fontSize: 13, fontWeight: "700" },
  playerSubtitle: { fontSize: 10, fontVariant: ["tabular-nums"] },
  stopButton: { width: 34, height: 34, alignItems: "center", justifyContent: "center" },
  seekTouch: { height: 22, justifyContent: "center" },
  speedRow: { flexDirection: "row", justifyContent: "center", gap: 8 },
  speedChip: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, paddingVertical: 5, paddingHorizontal: 10 },
  speedText: { fontSize: 10, fontWeight: "700" },
});
