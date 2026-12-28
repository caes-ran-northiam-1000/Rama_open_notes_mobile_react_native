import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { router, useLocalSearchParams, useNavigation, usePreventRemove } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from "expo-audio";
import { PillScrollView as ScrollView } from "../PillScroll";
import { FadeIn, PressableScale } from "../Animated";
import { useStore } from "../../lib/useStore";
import { store } from "../../lib/store";
import { nowPlaying } from "../../lib/nowPlaying";
import { useHeaderInset, useTheme } from "../../lib/hooks";
import { isAudioKind, kindOf } from "../../lib/fileNotes";
import { isNoteVisibleInAudioLibrary, isPrivateNote } from "../../lib/notePrivacy";
import { uid } from "../../lib/id";
import type { Note, VoiceMemo } from "../../lib/types";

type Theme = ReturnType<typeof useTheme>;
type Workspace = "library" | "record";
type LibraryFilter = "all" | "standalone" | "notes";

interface VoiceRow {
  id: string;
  uri: string;
  title: string;
  subtitle: string;
  createdAt: number;
  duration: number;
  memoId?: string;
  noteId?: string;
  standalone: boolean;
}

const formatTime = (seconds: number) => {
  const safe = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, "0")}`;
};

const isLegacyVoiceMemo = (path: string, name: string) =>
  /voice|memo|record/i.test(`${path} ${name}`);

function collectLegacyVoiceMemos(notes: readonly Note[]): VoiceRow[] {
  return notes.flatMap((note): VoiceRow[] => {
    if (!isNoteVisibleInAudioLibrary(note)) return [];
    const files = (note.files ?? []).flatMap((file): VoiceRow[] => {
      const audio = (file.mime || "").startsWith("audio/") ||
        isAudioKind(kindOf(file.name || file.path)) ||
        isAudioKind(file.mime || "");
      if (!audio || !isLegacyVoiceMemo(file.path, file.name)) return [];
      return [{
        id: `note-file:${note.id}:${file.id}`,
        uri: file.path,
        title: note.title.trim() || "Untitled note",
        subtitle: file.name || "Voice memo",
        createdAt: note.updatedAt || note.createdAt,
        duration: 0,
        noteId: note.id,
        standalone: false,
      }];
    });
    const primaryIsAudio = !!note.filePath && (
      isAudioKind(note.fileKind || kindOf(note.fileName || note.filePath)) ||
      (note.fileKind || "").startsWith("audio/")
    );
    if (!primaryIsAudio || !note.filePath || !isLegacyVoiceMemo(note.filePath, note.fileName || note.title)) {
      return files;
    }
    return [...files, {
      id: `note-primary:${note.id}`,
      uri: note.filePath,
      title: note.title.trim() || note.fileName || "Voice memo",
      subtitle: note.fileName || "Audio note",
      createdAt: note.updatedAt || note.createdAt,
      duration: 0,
      noteId: note.id,
      standalone: false,
    }];
  });
}

function toVoiceRow(memo: VoiceMemo): VoiceRow {
  return {
    id: `memo:${memo.id}`,
    uri: memo.path,
    title: memo.title,
    subtitle: new Date(memo.createdAt).toLocaleDateString(),
    createdAt: memo.createdAt,
    duration: memo.duration,
    memoId: memo.id,
    noteId: memo.noteId,
    standalone: !memo.noteId,
  };
}

interface VoiceMemoCardProps {
  row: VoiceRow;
  theme: Theme;
  current: boolean;
  playing: boolean;
  position: number;
  duration: number;
  onPlay: (row: VoiceRow) => void;
  onSeek: (seconds: number) => void;
  onMore: (row: VoiceRow) => void;
}

const VoiceMemoCard = React.memo(function VoiceMemoCard({
  row, theme, current, playing, position, duration, onPlay, onSeek, onMore,
}: VoiceMemoCardProps) {
  const [trackWidth, setTrackWidth] = useState(0);
  const shownDuration = duration || row.duration;
  const progress = shownDuration > 0 ? Math.min(1, position / shownDuration) : 0;
  return (
    <View style={[styles.memoCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
      <View style={styles.memoTop}>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={playing ? `Pause ${row.title}` : `Play ${row.title}`}
          onPress={() => onPlay(row)}
          style={[styles.playButton, { backgroundColor: theme.accent }]}
        >
          <Ionicons name={playing ? "pause" : "play"} size={19} color={theme.accentText} />
        </PressableScale>
        <View style={styles.memoInfo}>
          <Text numberOfLines={1} style={[styles.memoTitle, { color: theme.text }]}>{row.title}</Text>
          <Text numberOfLines={1} style={[styles.memoSubtitle, { color: theme.sub }]}>{row.subtitle}</Text>
        </View>
        <View style={[styles.memoType, { backgroundColor: row.standalone ? theme.accent + "18" : theme.sidebar }]}>
          <Text style={{ color: row.standalone ? theme.accent : theme.sub, fontSize: 9, fontWeight: "800", letterSpacing: 0.6 }}>
            {row.standalone ? "MEMO" : row.noteId ? "IN NOTE" : "PREVIEW"}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`More actions for ${row.title}`}
          onPress={() => onMore(row)}
          hitSlop={8}
          style={styles.moreButton}
        >
          <Ionicons name="ellipsis-horizontal" size={20} color={theme.sub} />
        </Pressable>
      </View>
      {current && (
        <View style={styles.playbackArea}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Seek through voice memo"
            onLayout={(event) => setTrackWidth(event.nativeEvent.layout.width)}
            onPress={(event) => {
              if (!trackWidth || !shownDuration) return;
              const x = Math.max(0, Math.min(event.nativeEvent.locationX, trackWidth));
              onSeek((x / trackWidth) * shownDuration);
            }}
            style={styles.seekTouch}
          >
            <View style={[styles.seekTrack, { backgroundColor: theme.border }]}>
              <View style={[styles.seekFill, { width: `${progress * 100}%`, backgroundColor: theme.accent }]} />
            </View>
          </Pressable>
          <View style={styles.playbackMeta}>
            <Text style={[styles.durationText, { color: theme.sub }]}>{formatTime(position)}</Text>
            <Text style={[styles.durationText, { color: theme.sub }]}>{formatTime(shownDuration)}</Text>
          </View>
        </View>
      )}
    </View>
  );
});

export default function VoiceMemosScreen() {
  const revision = useStore((state) => state.rev);
  const theme = useTheme();
  const headerInset = useHeaderInset();
  const navigation = useNavigation();
  const params = useLocalSearchParams<{ note?: string; uri?: string; title?: string; workspace?: string }>();
  const scopedNoteId = typeof params.note === "string" && params.note ? params.note : null;
  const scopedNote = scopedNoteId ? (store.notes ?? []).find((note) => note.id === scopedNoteId) : undefined;
  const [workspace, setWorkspace] = useState<Workspace>(
    params.workspace === "library" || params.uri || params.note ? "library" : "record",
  );
  const [filter, setFilter] = useState<LibraryFilter>("all");
  const [query, setQuery] = useState("");
  const playback = useSyncExternalStore(nowPlaying.subscribe, nowPlaying.get);
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true, directory: "document" });
  const recorderRef = useRef(recorder);
  const [recording, setRecording] = useState(false);
  const [paused, setPaused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [recordingError, setRecordingError] = useState("");
  const [recordingTitle, setRecordingTitle] = useState("");
  const [seconds, setSeconds] = useState(0);
  const [waveform, setWaveform] = useState<number[]>([]);
  const [recordedUri, setRecordedUri] = useState<string | null>(null);
  const [allowExit, setAllowExit] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const meterTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const autoPlayedUri = useRef<string | null>(null);
  const [actionTarget, setActionTarget] = useState<VoiceRow | null>(null);
  const [renameTarget, setRenameTarget] = useState<VoiceRow | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [notePickerTarget, setNotePickerTarget] = useState<VoiceRow | null>(null);
  const [linkPickerOpen, setLinkPickerOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);

  // Store arrays mutate in place; revision invalidates these derived rows.
  const rows = useMemo(() => {
    const publicNoteIds = new Set((store.notes ?? [])
      .filter((note) => isNoteVisibleInAudioLibrary(note) && !isPrivateNote(note))
      .map((note) => note.id));
    const stored = (store.voiceMemos ?? []).flatMap((memo) => {
      if (!memo.noteId || memo.noteId === scopedNoteId) return [toVoiceRow(memo)];
      return !scopedNoteId && publicNoteIds.has(memo.noteId) ? [toVoiceRow(memo)] : [];
    });
    const legacy = scopedNoteId ? [] : collectLegacyVoiceMemos(store.notes ?? []);
    const all = [...stored, ...legacy];
    if (!scopedNoteId && params.uri && !all.some((row) => row.uri === params.uri)) {
      all.push({
        id: `preview:${params.uri}`,
        uri: params.uri,
        title: params.title || "Audio preview",
        subtitle: "Opened from an attachment",
        createdAt: 0,
        duration: 0,
        standalone: false,
      });
    }
    return all
      .filter((row) => !scopedNoteId || (!!row.memoId && row.noteId === scopedNoteId))
      .sort((a, b) => b.createdAt - a.createdAt);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revision, params.uri, params.title, scopedNoteId]);

  const linkableMemos = useMemo(
    () => (store.voiceMemos ?? []).filter((memo) => !memo.noteId),
    // Store arrays mutate in place; revision invalidates this list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [revision],
  );

  const visibleRows = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return rows.filter((row) => {
      if (filter === "standalone" && !row.standalone) return false;
      if (filter === "notes" && (row.standalone || !row.noteId)) return false;
      return !needle || `${row.title} ${row.subtitle}`.toLocaleLowerCase().includes(needle);
    });
  }, [filter, query, rows]);

  const noteTargets = useMemo(
    () => (store.notes ?? []).filter((note) => isNoteVisibleInAudioLibrary(note) && !isPrivateNote(note)),
    // Store notes are mutated in place; revision invalidates the available targets.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [revision],
  );

  const stopTimers = useCallback(() => {
    if (timer.current) clearInterval(timer.current);
    if (meterTimer.current) clearInterval(meterTimer.current);
    timer.current = null;
    meterTimer.current = null;
  }, []);

  const startTimers = useCallback(() => {
    stopTimers();
    timer.current = setInterval(() => setSeconds((value) => value + 1), 1000);
    meterTimer.current = setInterval(() => {
      try {
        const meter = recorderRef.current.getStatus?.().metering;
        if (typeof meter === "number") {
          setWaveform((values) => [...values.slice(-47), Math.max(0.08, Math.min(1, (meter + 60) / 60))]);
        }
      } catch {
        // Metering is best-effort; it must not interrupt a recording.
      }
    }, 120);
  }, [stopTimers]);

  useEffect(() => {
    recorderRef.current = recorder;
  }, [recorder]);

  useEffect(() => () => {
    stopTimers();
    void Promise.resolve().then(() => recorderRef.current.stop()).catch(() => {});
    void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    nowPlaying.stop();
  }, [stopTimers]);

  useEffect(() => {
    if (!params.uri || autoPlayedUri.current === params.uri) return;
    const row = rows.find((item) => item.uri === params.uri);
    if (!row) return;
    autoPlayedUri.current = params.uri;
    nowPlaying.play(row.uri, row.title, row.noteId);
  }, [params.uri, rows]);

  const discardRecording = useCallback(async () => {
    const temporaryUri = recordedUri || recorderRef.current.uri;
    stopTimers();
    try { await recorderRef.current.stop(); } catch {}
    if (temporaryUri) await FileSystem.deleteAsync(temporaryUri, { idempotent: true }).catch(() => {});
    setRecording(false);
    setPaused(false);
    setBusy(false);
    setRecordedUri(null);
    setSeconds(0);
    setWaveform([]);
    setRecordingError("");
    setRecordingTitle("");
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
  }, [recordedUri, setRecordingTitle, stopTimers]);

  const hasUnfinishedRecording = recording || !!recordedUri;
  usePreventRemove(hasUnfinishedRecording && !allowExit, ({ data }) => {
    Alert.alert("Recording in progress", "Save or discard this memo before leaving.", [
      { text: "Stay here", style: "cancel" },
      {
        text: "Discard and leave",
        style: "destructive",
        onPress: () => {
          void discardRecording().then(() => {
            setAllowExit(true);
            setTimeout(() => navigation.dispatch(data.action), 0);
          });
        },
      },
    ]);
  });

  const beginRecording = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setRecordingError("");
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        setRecordingError("Microphone access is needed to record a voice memo.");
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      await recorder.record();
      const now = new Date();
      setRecordingTitle((value) => value.trim() ? value : `Voice Memo · ${now.toLocaleString()}`);
      setRecording(true);
      setPaused(false);
      setRecordedUri(null);
      setSeconds(0);
      setWaveform([]);
      startTimers();
    } catch {
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
      setRecordingError("Recording couldn't start. Check microphone access and try again.");
    } finally {
      setBusy(false);
    }
  }, [busy, recorder, setRecordingTitle, startTimers]);

  const togglePause = useCallback(async () => {
    if (!recording || busy) return;
    setBusy(true);
    try {
      if (paused) {
        await recorder.record();
        setPaused(false);
        startTimers();
      } else {
        await recorder.pause();
        stopTimers();
        setPaused(true);
      }
      setRecordingError("");
    } catch {
      setRecordingError("The recording couldn't be paused. You can still save or discard it.");
    } finally {
      setBusy(false);
    }
  }, [busy, paused, recorder, recording, startTimers, stopTimers]);

  const saveRecording = useCallback(async () => {
    if (busy || (!recording && !recordedUri)) return;
    setBusy(true);
    setRecordingError("");
    stopTimers();
    let source = recordedUri;
    let destination: string | null = null;
    try {
      if (!source) {
        await recorder.stop();
        source = recorder.uri;
        if (!source) throw new Error("The recorder did not produce an audio file.");
        setRecordedUri(source);
      }
      setRecording(false);
      setPaused(false);
      const directory = `${FileSystem.documentDirectory}files/`;
      const directoryInfo = await FileSystem.getInfoAsync(directory);
      if (!directoryInfo.exists) await FileSystem.makeDirectoryAsync(directory, { intermediates: true });
      destination = `${directory}voice_${uid()}_${Date.now()}.m4a`;
      await FileSystem.copyAsync({ from: source, to: destination });
      const info = await FileSystem.getInfoAsync(destination);
      if (!info.exists) throw new Error("The saved memo file is missing.");
      store.addVoiceMemo({
        title: recordingTitle.trim() || `Voice Memo · ${new Date().toLocaleString()}`,
        path: destination,
        mime: "audio/mp4",
        size: info.size ?? 0,
        duration: seconds,
        createdAt: Date.now(),
        ...(scopedNoteId ? { noteId: scopedNoteId } : {}),
      });
      if (source !== destination) await FileSystem.deleteAsync(source, { idempotent: true }).catch(() => {});
      setRecordedUri(null);
      setRecordingTitle("");
      setSeconds(0);
      setWaveform([]);
      setRecordingError("");
      setWorkspace("library");
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    } catch {
      if (destination) await FileSystem.deleteAsync(destination, { idempotent: true }).catch(() => {});
      setRecording(false);
      setPaused(false);
      source = source || recorder.uri;
      setRecordedUri(source);
      setRecordingError("The memo couldn't be saved. Retry saving or discard the recording.");
    } finally {
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
      setBusy(false);
    }
  }, [busy, recordedUri, recorder, recording, recordingTitle, scopedNoteId, seconds, setRecordingTitle, stopTimers]);

  const confirmDiscard = useCallback(() => {
    if (!hasUnfinishedRecording) return;
    Alert.alert("Discard this recording?", "This recording will be permanently removed.", [
      { text: "Keep recording", style: "cancel" },
      { text: "Discard", style: "destructive", onPress: () => { void discardRecording(); } },
    ]);
  }, [discardRecording, hasUnfinishedRecording]);

  const playRow = useCallback((row: VoiceRow) => {
    if (playback.track?.uri === row.uri) nowPlaying.toggle();
    else nowPlaying.play(row.uri, row.title, row.noteId);
  }, [playback.track?.uri]);

  const shareExternally = useCallback(async (row: VoiceRow) => {
    setActionTarget(null);
    try {
      if (!(await Sharing.isAvailableAsync())) {
        Alert.alert("Sharing unavailable", "This device does not currently provide a share service.");
        return;
      }
      await Sharing.shareAsync(row.uri, { mimeType: "audio/mp4", dialogTitle: `Share ${row.title}` });
    } catch {
      Alert.alert("Couldn't share memo", "The voice memo could not be opened by the system share sheet.");
    }
  }, [setActionTarget]);

  const copyToNote = useCallback(async (row: VoiceRow, noteId?: string) => {
    setActionBusy(true);
    let destination: string | null = null;
    try {
      const directory = `${FileSystem.documentDirectory}files/`;
      const directoryInfo = await FileSystem.getInfoAsync(directory);
      if (!directoryInfo.exists) await FileSystem.makeDirectoryAsync(directory, { intermediates: true });
      destination = `${directory}voice_${uid()}_${Date.now()}.m4a`;
      await FileSystem.copyAsync({ from: row.uri, to: destination });
      const info = await FileSystem.getInfoAsync(destination);
      if (!info.exists) throw new Error("The copied memo file is missing.");
      const file = {
        id: uid(),
        name: `${row.title.trim() || "Voice memo"}.m4a`,
        path: destination,
        mime: "audio/mp4",
        size: info.size ?? 0,
      };
      if (noteId) {
        const target = store.notes.find((note) => note.id === noteId);
        if (!target || !isNoteVisibleInAudioLibrary(target) || isPrivateNote(target)) {
          throw new Error("This note is no longer available for sharing.");
        }
        store.updateNote(target.id, { files: [...(target.files ?? []), file] });
        Alert.alert("Memo added", `A copy was added to “${target.title.trim() || "Untitled note"}”.`);
      } else {
        const note = store.createNote({ title: `Voice Memo · ${row.title}`, files: [file] });
        Alert.alert("Note created", "A new note was created with a copy of this voice memo.", [
          { text: "Done" },
          { text: "Open note", onPress: () => router.push(`/note/${note.id}`) },
        ]);
      }
      setNotePickerTarget(null);
      setActionTarget(null);
    } catch {
      if (destination) await FileSystem.deleteAsync(destination, { idempotent: true }).catch(() => {});
      Alert.alert("Couldn't add memo to note", "The memo could not be copied. Your original recording is unchanged.");
    } finally {
      setActionBusy(false);
    }
  }, [setActionBusy, setActionTarget, setNotePickerTarget]);

  const renameMemo = useCallback(() => {
    if (!renameTarget?.memoId) return;
    if (store.renameVoiceMemo(renameTarget.memoId, renameValue)) setRenameTarget(null);
    else Alert.alert("Couldn't rename memo", "Enter a title to save.");
  }, [renameTarget, renameValue, setRenameTarget]);

  const linkMemoToNote = useCallback((memoId: string) => {
    if (!scopedNoteId) return;
    if (!store.setVoiceMemoNote(memoId, scopedNoteId)) {
      Alert.alert("Couldn't link memo", "The memo or note is no longer available.");
      return;
    }
    setLinkPickerOpen(false);
  }, [scopedNoteId, setLinkPickerOpen]);

  const deleteMemo = useCallback((row: VoiceRow) => {
    setActionTarget(null);
    if (!row.memoId) return;
    Alert.alert("Delete voice memo?", `"${row.title}" will be removed from this device.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          if (playback.track?.uri === row.uri) nowPlaying.stop();
          store.deleteVoiceMemo(row.memoId!);
        },
      },
    ]);
  }, [playback.track?.uri, setActionTarget]);

  const setWorkspaceSafely = useCallback((next: Workspace) => {
    if (next === workspace) return;
    if (hasUnfinishedRecording) {
      Alert.alert("Recording in progress", "Save or discard this memo before switching workspaces.");
      return;
    }
    setWorkspace(next);
  }, [hasUnfinishedRecording, workspace]);

  const standaloneCount = rows.filter((row) => row.standalone).length;
  const noteCount = rows.filter((row) => !row.standalone && !!row.noteId).length;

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
        <View style={styles.headerTitles}>
          <Text accessibilityRole="header" style={[styles.headerTitle, { color: theme.text }]}>{scopedNoteId ? "Memos" : "Voice Memos"}</Text>
          <Text style={[styles.headerSubtitle, { color: theme.sub }]}>
            {scopedNoteId
              ? (scopedNote?.title.trim() || "This note")
              : workspace === "record"
                ? "Record independently, save locally"
                : `${rows.length} recording${rows.length === 1 ? "" : "s"} in your library`}
          </Text>
        </View>
        <View style={[styles.headerCount, { backgroundColor: theme.accent + "18" }]}>
          <Text style={[styles.headerCountText, { color: theme.accent }]}>{rows.length}</Text>
        </View>
      </View>

      <View style={[styles.workspaceTabs, { backgroundColor: theme.sidebar }]}>
        {([
          { id: "record" as const, label: "Record", icon: "mic-outline" as const },
          { id: "library" as const, label: "Library", icon: "albums-outline" as const },
        ]).map((tab) => {
          const selected = workspace === tab.id;
          return (
            <Pressable
              key={tab.id}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => setWorkspaceSafely(tab.id)}
              style={[styles.workspaceTab, selected && { backgroundColor: theme.card, shadowColor: "#000", shadowOpacity: 0.08, shadowRadius: 5, elevation: 1 }]}
            >
              <Ionicons name={tab.icon} size={16} color={selected ? theme.accent : theme.sub} />
              <Text style={{ color: selected ? theme.text : theme.sub, fontSize: 12, fontWeight: selected ? "700" : "600" }}>{tab.label}</Text>
            </Pressable>
          );
        })}
      </View>

      {workspace === "record" ? (
        <ScrollView contentContainerStyle={styles.recordContent} keyboardShouldPersistTaps="handled">
          <FadeIn distance={10} duration={240}>
            <View style={styles.recordCanvas}>
              <View style={styles.recordEyebrow}>
                <View style={[styles.recordStatusDot, { backgroundColor: recording && !paused ? theme.danger : theme.accent }]} />
                <Text style={[styles.recordEyebrowText, { color: theme.sub }]}>
                  {recording ? (paused ? "PAUSED" : "RECORDING") : recordedUri ? "READY TO SAVE" : "VOICE STUDIO"}
                </Text>
              </View>
              <View style={[styles.recordHalo, { borderColor: (recording && !paused ? theme.danger : theme.accent) + "35" }]}>
                <View style={[styles.recordOrb, { backgroundColor: (recording && !paused ? theme.danger : theme.accent) + "18" }]}>
                  <View style={[styles.recordOrbInner, { backgroundColor: recording && !paused ? theme.danger : theme.accent }]}>
                    <Ionicons name={recording ? (paused ? "pause" : "radio-button-on") : "mic"} size={29} color={theme.accentText} />
                  </View>
                </View>
              </View>
              <Text style={[styles.recordHeadline, { color: theme.text }]}>
                {recording ? (paused ? "Take a breath" : "We're listening") : recordedUri ? "Keep this thought" : "Capture a thought"}
              </Text>
              <Text style={[styles.recordSubhead, { color: theme.sub }]}>
                {recording
                  ? (paused ? "Resume when you're ready." : "Your memo is being saved on this device.")
                  : scopedNoteId
                    ? "This memo will be saved to this note, separate from its attachments."
                    : "Voice memos are independent. You can add one to a note later."}
              </Text>
              <TextInput
                accessibilityLabel="Voice memo title"
                value={recordingTitle}
                onChangeText={setRecordingTitle}
                placeholder="Give this memo a title"
                placeholderTextColor={theme.sub}
                editable={!busy}
                returnKeyType="done"
                style={[styles.recordTitleInput, { color: theme.text, borderBottomColor: theme.border }]}
              />
              <Text style={[styles.timerText, { color: recording && !paused ? theme.danger : theme.text }]}>{formatTime(seconds)}</Text>
              <View style={styles.waveform} accessibilityLabel="Recording waveform">
                {Array.from({ length: 48 }, (_, index) => {
                  const level = waveform[index] ?? 0.12;
                  return <View key={index} style={[styles.waveBar, { height: 8 + level * 44, backgroundColor: recording && !paused ? theme.danger : theme.accent, opacity: index < waveform.length ? 0.95 : 0.28 }]} />;
                })}
              </View>
              {!!recordingError && (
                <View style={[styles.errorBox, { backgroundColor: theme.danger + "12", borderColor: theme.danger + "40" }]}>
                  <Ionicons name="alert-circle-outline" size={16} color={theme.danger} />
                  <Text style={{ color: theme.danger, fontSize: 12, flex: 1, lineHeight: 17 }}>{recordingError}</Text>
                </View>
              )}
              {!recording && !recordedUri ? (
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel="Start recording"
                  disabled={busy}
                  onPress={() => { void beginRecording(); }}
                  style={[styles.primaryAction, styles.recordStartAction, { backgroundColor: theme.accent, opacity: busy ? 0.7 : 1 }]}
                >
                  {busy ? <ActivityIndicator size="small" color={theme.accentText} /> : <Ionicons name="radio-button-on" size={18} color={theme.accentText} />}
                  <Text style={[styles.primaryActionText, { color: theme.accentText }]}>{busy ? "Preparing microphone…" : "Start recording"}</Text>
                </PressableScale>
              ) : (
                <View style={styles.recordActions}>
                  {recording && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={paused ? "Resume recording" : "Pause recording"}
                      disabled={busy}
                      onPress={() => { void togglePause(); }}
                      style={[styles.secondaryAction, { backgroundColor: theme.sidebar, borderColor: theme.border }]}
                    >
                      <Ionicons name={paused ? "play" : "pause"} size={17} color={theme.text} />
                      <Text style={[styles.secondaryActionText, { color: theme.text }]}>{paused ? "Resume" : "Pause"}</Text>
                    </Pressable>
                  )}
                  <PressableScale
                    accessibilityRole="button"
                    accessibilityLabel={recordedUri ? "Retry saving memo" : "Save recording"}
                    disabled={busy}
                    onPress={() => { void saveRecording(); }}
                    style={[styles.primaryAction, styles.flexAction, { backgroundColor: theme.accent, opacity: busy ? 0.7 : 1 }]}
                  >
                    {busy ? <ActivityIndicator size="small" color={theme.accentText} /> : <Ionicons name="checkmark" size={18} color={theme.accentText} />}
                    <Text style={[styles.primaryActionText, { color: theme.accentText }]}>{busy ? "Saving…" : recordedUri ? "Retry save" : "Save memo"}</Text>
                  </PressableScale>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Discard recording"
                    disabled={busy}
                    onPress={confirmDiscard}
                    style={[styles.discardButton, { borderColor: theme.border }]}
                  >
                    <Ionicons name="trash-outline" size={18} color={theme.danger} />
                  </Pressable>
                </View>
              )}
              <View style={styles.privacyNote}>
                <Ionicons name="shield-checkmark-outline" size={15} color={theme.sub} />
                <Text style={{ color: theme.sub, fontSize: 10, lineHeight: 15, flex: 1 }}>
                  Saved locally. Nothing is uploaded unless you choose to share it.
                </Text>
              </View>
            </View>
          </FadeIn>
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={styles.libraryContent} keyboardShouldPersistTaps="handled">
          <View style={[styles.libraryIntro, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <View style={[styles.libraryIcon, { backgroundColor: theme.accent + "18" }]}>
              <Ionicons name="mic-outline" size={23} color={theme.accent} />
            </View>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={[styles.libraryIntroTitle, { color: theme.text }]}>{scopedNoteId ? "Memos in this note" : "Your voice, organized"}</Text>
              <Text style={[styles.libraryIntroText, { color: theme.sub }]}>
                {scopedNoteId ? "Stored separately from attachments. Record here or link an existing memo." : "Play, rename, share, or add a memo to a note."}
              </Text>
            </View>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel="Record a voice memo"
              onPress={() => setWorkspaceSafely("record")}
              style={[styles.quickRecordButton, { backgroundColor: theme.accent }]}
            >
              <Ionicons name="mic" size={17} color={theme.accentText} />
              <Text style={[styles.quickRecordText, { color: theme.accentText }]}>Record</Text>
            </PressableScale>
          </View>

          {scopedNoteId && (
            <Pressable
              accessibilityRole="button"
              onPress={() => setLinkPickerOpen(true)}
              style={[styles.linkMemoButton, { backgroundColor: theme.card, borderColor: theme.border }]}
            >
              <Ionicons name="link-outline" size={17} color={theme.accent} />
              <Text style={{ flex: 1, color: theme.text, fontSize: 12, fontWeight: "700" }}>Link an existing memo</Text>
              <Ionicons name="chevron-forward" size={16} color={theme.sub} />
            </Pressable>
          )}

          <View style={styles.statsRow}>
            {scopedNoteId ? (
              <View style={[styles.statTile, { backgroundColor: theme.card, borderColor: theme.border }]}>
                <Text style={[styles.statValue, { color: theme.text }]}>{rows.length}</Text>
                <Text style={[styles.statLabel, { color: theme.sub }]}>IN THIS NOTE</Text>
              </View>
            ) : (
              <>
                <View style={[styles.statTile, { backgroundColor: theme.card, borderColor: theme.border }]}>
                  <Text style={[styles.statValue, { color: theme.text }]}>{standaloneCount}</Text>
                  <Text style={[styles.statLabel, { color: theme.sub }]}>STANDALONE</Text>
                </View>
                <View style={[styles.statTile, { backgroundColor: theme.card, borderColor: theme.border }]}>
                  <Text style={[styles.statValue, { color: theme.text }]}>{noteCount}</Text>
                  <Text style={[styles.statLabel, { color: theme.sub }]}>IN NOTES</Text>
                </View>
                <View style={[styles.statTile, { backgroundColor: theme.card, borderColor: theme.border }]}>
                  <Text style={[styles.statValue, { color: theme.text }]}>{rows.length}</Text>
                  <Text style={[styles.statLabel, { color: theme.sub }]}>TOTAL</Text>
                </View>
              </>
            )}
          </View>

          {!scopedNoteId && <View style={[styles.filterBar, { backgroundColor: theme.sidebar }]}>
            {([
              { id: "all" as const, label: "All" },
              { id: "standalone" as const, label: "Standalone" },
              { id: "notes" as const, label: "In notes" },
            ]).map((item) => {
              const selected = filter === item.id;
              const count = item.id === "all" ? rows.length : item.id === "standalone" ? standaloneCount : noteCount;
              return (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => setFilter(item.id)}
                  style={[styles.filterButton, selected && { backgroundColor: theme.card }]}
                >
                  <Text style={{ color: selected ? theme.text : theme.sub, fontSize: 11, fontWeight: selected ? "700" : "600" }}>{item.label}</Text>
                  <Text style={{ color: selected ? theme.accent : theme.sub, fontSize: 10, fontWeight: "700" }}>{count}</Text>
                </Pressable>
              );
            })}
          </View>}

          <View style={[styles.searchBox, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Ionicons name="search" size={17} color={theme.sub} />
            <TextInput
              accessibilityLabel="Search voice memos"
              value={query}
              onChangeText={setQuery}
              placeholder="Search your recordings"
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
            <Text style={[styles.listTitle, { color: theme.text }]}>RECORDINGS</Text>
            <Text style={[styles.listCount, { color: theme.sub }]}>{visibleRows.length} item{visibleRows.length === 1 ? "" : "s"}</Text>
          </View>
          {visibleRows.length === 0 ? (
            <View style={[styles.emptyState, { backgroundColor: theme.card, borderColor: theme.border }]}>
              <View style={[styles.emptyIcon, { backgroundColor: theme.sidebar }]}>
                <Ionicons name={query ? "search-outline" : "mic-off-outline"} size={25} color={theme.sub} />
              </View>
              <Text style={[styles.emptyTitle, { color: theme.text }]}>
                {query ? "No matching memos" : scopedNoteId ? "No memos linked to this note" : "Your first memo starts here"}
              </Text>
              <Text style={[styles.emptyDescription, { color: theme.sub }]}>
                {query
                  ? "Try another title or clear your search."
                  : scopedNoteId
                    ? "Record one here or link an existing memo. Memos stay separate from attachments."
                    : "Record a thought, then play and manage it here."}
              </Text>
              <PressableScale onPress={() => setWorkspaceSafely("record")} style={[styles.emptyRecord, { backgroundColor: theme.accent }]}>
                <Ionicons name="mic" size={15} color={theme.accentText} />
                <Text style={[styles.primaryActionText, { color: theme.accentText }]}>{query ? "Record a memo" : "Start recording"}</Text>
              </PressableScale>
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              {visibleRows.map((row) => {
                const current = playback.track?.uri === row.uri;
                return (
                  <VoiceMemoCard
                    key={row.id}
                    row={row}
                    theme={theme}
                    current={current}
                    playing={current && playback.playing}
                    position={current ? playback.position : 0}
                    duration={current ? playback.duration : 0}
                    onPlay={playRow}
                    onSeek={nowPlaying.seek}
                    onMore={setActionTarget}
                  />
                );
              })}
            </View>
          )}
        </ScrollView>
      )}

      <Modal transparent animationType="fade" visible={!!actionTarget} onRequestClose={() => setActionTarget(null)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setActionTarget(null)}>
          <Pressable style={[styles.actionSheet, { backgroundColor: theme.card, borderColor: theme.border }]} onPress={(event) => event.stopPropagation()}>
            <View style={styles.sheetHandle} />
            <Text style={[styles.sheetTitle, { color: theme.text }]} numberOfLines={1}>{actionTarget?.title}</Text>
            <ActionButton icon="share-outline" title="Share outside the app" theme={theme} onPress={() => actionTarget && void shareExternally(actionTarget)} />
            {!scopedNoteId && (
              <>
                <ActionButton icon="document-text-outline" title="Create a note with this memo" theme={theme} onPress={() => actionTarget && void copyToNote(actionTarget)} disabled={actionBusy} />
                <ActionButton icon="folder-open-outline" title="Add a copy to an existing note" theme={theme} onPress={() => { setNotePickerTarget(actionTarget); setActionTarget(null); }} />
              </>
            )}
            {actionTarget?.memoId && (
              <>
                <ActionButton
                  icon="pencil-outline"
                  title="Rename memo"
                  theme={theme}
                  onPress={() => {
                    setRenameValue(actionTarget.title);
                    setRenameTarget(actionTarget);
                    setActionTarget(null);
                  }}
                />
                {scopedNoteId && actionTarget.noteId === scopedNoteId && (
                  <ActionButton
                    icon="link-outline"
                    title="Unlink from this note"
                    theme={theme}
                    onPress={() => {
                      const memoId = actionTarget.memoId;
                      setActionTarget(null);
                      if (!memoId || !store.setVoiceMemoNote(memoId, null)) {
                        Alert.alert("Couldn't unlink memo", "The memo could not be removed from this note.");
                      }
                    }}
                  />
                )}
                <ActionButton icon="trash-outline" title="Delete memo" theme={theme} danger onPress={() => deleteMemo(actionTarget)} />
              </>
            )}
            {!scopedNoteId && actionTarget?.noteId && (
              <ActionButton icon="open-outline" title="Open source note" theme={theme} onPress={() => { const id = actionTarget.noteId; setActionTarget(null); if (id) router.push(`/note/${id}`); }} />
            )}
          </Pressable>
        </Pressable>
      </Modal>

      <Modal transparent animationType="fade" visible={!!notePickerTarget} onRequestClose={() => setNotePickerTarget(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.dialog, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Text style={[styles.dialogTitle, { color: theme.text }]}>Add a copy to a note</Text>
            <Text style={[styles.dialogSubtitle, { color: theme.sub }]}>Private, archived, and deleted notes are hidden.</Text>
            <ScrollView style={{ maxHeight: 360 }} keyboardShouldPersistTaps="handled">
              {noteTargets.length === 0 ? (
                <Text style={[styles.noNotesText, { color: theme.sub }]}>There are no available notes to add this memo to.</Text>
              ) : noteTargets.map((note) => (
                <Pressable
                  key={note.id}
                  accessibilityRole="button"
                  disabled={actionBusy}
                  onPress={() => notePickerTarget && void copyToNote(notePickerTarget, note.id)}
                  style={[styles.noteOption, { borderBottomColor: theme.border }]}
                >
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={[styles.noteOptionTitle, { color: theme.text }]}>{note.title.trim() || "Untitled note"}</Text>
                    <Text numberOfLines={1} style={[styles.noteOptionSub, { color: theme.sub }]}>{note.folder || "No folder"}</Text>
                  </View>
                  {actionBusy ? <ActivityIndicator size="small" color={theme.accent} /> : <Ionicons name="chevron-forward" size={17} color={theme.sub} />}
                </Pressable>
              ))}
            </ScrollView>
            <Pressable onPress={() => setNotePickerTarget(null)} style={styles.dialogClose}>
              <Text style={{ color: theme.accent, fontSize: 13, fontWeight: "700" }}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      <Modal transparent animationType="fade" visible={linkPickerOpen} onRequestClose={() => setLinkPickerOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.dialog, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Text style={[styles.dialogTitle, { color: theme.text }]}>Link an existing memo</Text>
            <Text style={[styles.dialogSubtitle, { color: theme.sub }]}>
              This links the original recording to this note without copying it into attachments.
            </Text>
            <ScrollView style={{ maxHeight: 360 }} keyboardShouldPersistTaps="handled">
              {linkableMemos.length === 0 ? (
                <Text style={[styles.noNotesText, { color: theme.sub }]}>There are no standalone memos to link yet.</Text>
              ) : linkableMemos.map((memo) => (
                <Pressable
                  key={memo.id}
                  accessibilityRole="button"
                  onPress={() => linkMemoToNote(memo.id)}
                  style={[styles.noteOption, { borderBottomColor: theme.border }]}
                >
                  <View style={[styles.linkMemoIcon, { backgroundColor: theme.accent + "18" }]}>
                    <Ionicons name="mic-outline" size={17} color={theme.accent} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={[styles.noteOptionTitle, { color: theme.text }]}>{memo.title}</Text>
                    <Text style={[styles.noteOptionSub, { color: theme.sub }]}>{new Date(memo.createdAt).toLocaleDateString()}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={17} color={theme.sub} />
                </Pressable>
              ))}
            </ScrollView>
            <Pressable onPress={() => setLinkPickerOpen(false)} style={styles.dialogClose}>
              <Text style={{ color: theme.accent, fontSize: 13, fontWeight: "700" }}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      <Modal transparent animationType="fade" visible={!!renameTarget} onRequestClose={() => setRenameTarget(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.dialog, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Text style={[styles.dialogTitle, { color: theme.text }]}>Rename voice memo</Text>
            <TextInput
              accessibilityLabel="New voice memo title"
              autoFocus
              value={renameValue}
              onChangeText={setRenameValue}
              placeholder="Memo title"
              placeholderTextColor={theme.sub}
              maxLength={500}
              onSubmitEditing={renameMemo}
              style={[styles.renameInput, { color: theme.text, borderColor: theme.border, backgroundColor: theme.bg }]}
            />
            <View style={styles.dialogActions}>
              <Pressable onPress={() => setRenameTarget(null)} style={styles.dialogClose}>
                <Text style={{ color: theme.sub, fontSize: 13, fontWeight: "600" }}>Cancel</Text>
              </Pressable>
              <Pressable onPress={renameMemo} style={[styles.saveRename, { backgroundColor: theme.accent }]}>
                <Text style={{ color: theme.accentText, fontSize: 13, fontWeight: "700" }}>Save title</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function ActionButton({
  icon, title, theme, onPress, danger = false, disabled = false,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  title: string;
  theme: Theme;
  onPress: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  const color = danger ? theme.danger : theme.text;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[styles.actionRow, { borderTopColor: theme.border, opacity: disabled ? 0.6 : 1 }]}
    >
      <Ionicons name={icon} size={18} color={color} />
      <Text style={{ color, fontSize: 13, fontWeight: "600" }}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", gap: 11, paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  backButton: { width: 38, height: 38, borderRadius: 19, borderWidth: StyleSheet.hairlineWidth, alignItems: "center", justifyContent: "center" },
  headerTitles: { flex: 1, gap: 2 },
  headerTitle: { fontSize: 17, fontWeight: "700", letterSpacing: -0.25 },
  headerSubtitle: { fontSize: 11 },
  headerCount: { minWidth: 34, height: 30, paddingHorizontal: 9, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  headerCountText: { fontSize: 12, fontWeight: "800", fontVariant: ["tabular-nums"] },
  workspaceTabs: { flexDirection: "row", borderRadius: 15, padding: 4, gap: 4, marginHorizontal: 16, marginTop: 13 },
  workspaceTab: { flex: 1, minHeight: 40, borderRadius: 11, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 },
  recordContent: { flexGrow: 1, justifyContent: "center", paddingHorizontal: 24, paddingTop: 18, paddingBottom: 30 },
  recordCanvas: { width: "100%", alignItems: "center", paddingVertical: 12 },
  recordEyebrow: { flexDirection: "row", alignItems: "center", gap: 7, marginBottom: 7 },
  recordStatusDot: { width: 6, height: 6, borderRadius: 3 },
  recordEyebrowText: { fontSize: 9, fontWeight: "800", letterSpacing: 1.25 },
  recordHalo: { width: 148, height: 148, borderRadius: 74, borderWidth: 1, alignItems: "center", justifyContent: "center", marginTop: 5, marginBottom: 17 },
  recordOrb: { width: 118, height: 118, borderRadius: 59, alignItems: "center", justifyContent: "center" },
  recordOrbInner: { width: 78, height: 78, borderRadius: 39, alignItems: "center", justifyContent: "center" },
  recordHeadline: { fontSize: 21, fontWeight: "800", letterSpacing: -0.45 },
  recordSubhead: { fontSize: 12, lineHeight: 18, textAlign: "center", maxWidth: 300, marginTop: 5 },
  recordTitleInput: { width: "100%", height: 46, borderBottomWidth: StyleSheet.hairlineWidth, paddingHorizontal: 8, fontSize: 14, textAlign: "center", marginTop: 18 },
  timerText: { fontSize: 38, fontWeight: "700", fontVariant: ["tabular-nums"], letterSpacing: 1, marginTop: 17 },
  waveform: { width: "100%", height: 58, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 3, marginTop: 6, marginBottom: 18 },
  waveBar: { width: 4, borderRadius: 3 },
  errorBox: { width: "100%", flexDirection: "row", alignItems: "center", gap: 8, padding: 11, borderWidth: 1, borderRadius: 12, marginBottom: 12 },
  primaryAction: { minHeight: 48, borderRadius: 14, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9 },
  recordStartAction: { width: "100%", maxWidth: 360 },
  primaryActionText: { fontSize: 13, fontWeight: "700" },
  recordActions: { width: "100%", flexDirection: "row", alignItems: "center", gap: 8 },
  flexAction: { flex: 1 },
  secondaryAction: { minHeight: 48, borderRadius: 14, paddingHorizontal: 13, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderWidth: StyleSheet.hairlineWidth },
  secondaryActionText: { fontSize: 12, fontWeight: "700" },
  discardButton: { width: 46, height: 46, borderWidth: StyleSheet.hairlineWidth, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  privacyNote: { width: "100%", flexDirection: "row", alignItems: "center", gap: 8, marginTop: 16, paddingHorizontal: 2 },
  libraryContent: { paddingHorizontal: 16, paddingTop: 15, paddingBottom: 34 },
  libraryIntro: { flexDirection: "row", alignItems: "center", gap: 11, padding: 13, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth },
  libraryIcon: { width: 44, height: 44, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  libraryIntroTitle: { fontSize: 14, fontWeight: "800" },
  libraryIntroText: { fontSize: 10, lineHeight: 14 },
  quickRecordButton: { minHeight: 38, paddingHorizontal: 11, borderRadius: 12, flexDirection: "row", alignItems: "center", gap: 6 },
  quickRecordText: { fontSize: 11, fontWeight: "700" },
  linkMemoButton: { minHeight: 44, borderRadius: 13, borderWidth: StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", gap: 9, paddingHorizontal: 12, marginTop: 10 },
  linkMemoIcon: { width: 34, height: 34, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  statsRow: { flexDirection: "row", gap: 8, marginTop: 10, marginBottom: 14 },
  statTile: { flex: 1, minHeight: 68, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, alignItems: "center", justifyContent: "center", gap: 3 },
  statValue: { fontSize: 19, fontWeight: "800", fontVariant: ["tabular-nums"] },
  statLabel: { fontSize: 8, fontWeight: "800", letterSpacing: 0.6 },
  filterBar: { flexDirection: "row", borderRadius: 14, padding: 4, gap: 4, marginBottom: 12 },
  filterButton: { flex: 1, minHeight: 36, borderRadius: 10, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  searchBox: { minHeight: 45, borderRadius: 13, borderWidth: StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", paddingHorizontal: 12, gap: 9, marginBottom: 18 },
  searchInput: { flex: 1, fontSize: 13, paddingVertical: 8 },
  listHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10, marginHorizontal: 2 },
  listTitle: { fontSize: 10, fontWeight: "800", letterSpacing: 1 },
  listCount: { fontSize: 11, fontVariant: ["tabular-nums"] },
  memoCard: { borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, padding: 12 },
  memoTop: { flexDirection: "row", alignItems: "center", gap: 10 },
  playButton: { width: 43, height: 43, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  memoInfo: { flex: 1, minWidth: 0, gap: 3 },
  memoTitle: { fontSize: 13, fontWeight: "700" },
  memoSubtitle: { fontSize: 10 },
  memoType: { paddingHorizontal: 8, paddingVertical: 5, borderRadius: 8 },
  moreButton: { width: 28, height: 36, alignItems: "center", justifyContent: "center" },
  playbackArea: { marginTop: 10, paddingHorizontal: 2 },
  seekTouch: { height: 20, justifyContent: "center" },
  seekTrack: { height: 4, borderRadius: 3, overflow: "hidden" },
  seekFill: { height: "100%", borderRadius: 3 },
  playbackMeta: { flexDirection: "row", justifyContent: "space-between", marginTop: 2 },
  durationText: { fontSize: 10, fontVariant: ["tabular-nums"] },
  emptyState: { alignItems: "center", borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 22, paddingVertical: 28 },
  emptyIcon: { width: 54, height: 54, borderRadius: 18, alignItems: "center", justifyContent: "center", marginBottom: 13 },
  emptyTitle: { fontSize: 15, fontWeight: "700", textAlign: "center" },
  emptyDescription: { fontSize: 12, lineHeight: 18, textAlign: "center", marginTop: 6, maxWidth: 290 },
  emptyRecord: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11, marginTop: 16 },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.52)", justifyContent: "flex-end", padding: 12 },
  actionSheet: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 22, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 18 },
  sheetHandle: { width: 38, height: 4, borderRadius: 2, backgroundColor: "#88888866", alignSelf: "center", marginBottom: 14 },
  sheetTitle: { fontSize: 15, fontWeight: "800", marginBottom: 8 },
  actionRow: { minHeight: 48, borderTopWidth: StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", gap: 12 },
  dialog: { width: "100%", maxWidth: 440, alignSelf: "center", borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, padding: 18 },
  dialogTitle: { fontSize: 16, fontWeight: "800" },
  dialogSubtitle: { fontSize: 11, lineHeight: 16, marginTop: 5, marginBottom: 9 },
  noteOption: { minHeight: 54, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", gap: 10 },
  noteOptionTitle: { fontSize: 13, fontWeight: "700" },
  noteOptionSub: { fontSize: 10, marginTop: 3 },
  noNotesText: { fontSize: 12, lineHeight: 18, paddingVertical: 20 },
  dialogClose: { minHeight: 42, justifyContent: "center", alignItems: "center", paddingHorizontal: 13 },
  renameInput: { minHeight: 46, borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, paddingHorizontal: 12, fontSize: 14, marginTop: 14 },
  dialogActions: { flexDirection: "row", justifyContent: "flex-end", alignItems: "center", gap: 8, marginTop: 10 },
  saveRename: { minHeight: 40, borderRadius: 11, paddingHorizontal: 13, justifyContent: "center", alignItems: "center" },
});
