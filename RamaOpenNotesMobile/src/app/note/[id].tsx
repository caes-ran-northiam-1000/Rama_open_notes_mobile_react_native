import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { View, Text, TextInput, Pressable, StyleSheet, Alert, Modal, Share, Image, Keyboard, KeyboardAvoidingView, Platform, Animated, Linking, ActivityIndicator, Dimensions , AppState, BackHandler } from "react-native";
import { PillFlatList as FlatList, PillScrollView as ScrollView } from "../../components/PillScroll";
import { router, useLocalSearchParams, usePreventRemove } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import * as Clipboard from "expo-clipboard";
import * as ScreenCapture from "expo-screen-capture";
import { useStore } from "../../lib/useStore";
import { useTheme, useHeaderInset } from "../../lib/hooks";
import { NOTE_COLORS, NOTE_COLOR_KEYS } from "../../lib/noteColors";
import { MarkdownView } from "../../components/MarkdownText";
import { isTextKind, writeFileNote, KIND_ICONS, kindOf, isAudioKind, isImageKind, saveImageToDisk, downscaleImageUri, saveImageUriToDisk } from "../../lib/fileNotes";
import { MOODS, moodTag, JOURNAL_FOLDER, GUIDED_FLOWS, HABIT_TEMPLATE } from "../../lib/journal";
import { Note, NoteFile, NoteWidget } from "../../lib/types";
import { success, warn } from "../../lib/haptics";
import { uid } from "../../lib/id";
import { nowPlaying } from "../../lib/nowPlaying";
import { useAudioRecorder, RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync } from "expo-audio";
import { ensurePermission, scheduleReminder, cancelReminder } from "../../lib/notifications";
import { LockScreen } from "../../components/LockScreen";
import { hashPasscode, verifyPasscode, newPinSalt } from "../../lib/cryptoNotes";
import { lineDiff } from "../../lib/diff";
import { htmlToMarkdown, htmlToMarkdownWithImages, looksLikeHtml } from "../../lib/htmlMd";
import { createZip, b64ToBytes, bytesToB64 } from "../../lib/zip";
import { SketchCanvas, loadSketch, type Stroke } from "../sketch";
import { PressableScale } from "../../components/Animated";
import { EdgeFadeOverlay } from "../../components/EdgeFade";
import { StatusBar } from "expo-status-bar";
import { PendingAutosave } from "../../lib/autosave";
import { expandTemplate } from "../../lib/template";
import { normalizeTags } from "../../lib/tags";
import { isSafeImageUrl, isSafeLinkUrl } from "../../lib/safeUrl";
import { tokenizeCode, getTokenColor } from "../../lib/syntaxHighlight";
import { useSpeechToText } from "../../lib/speechToText";
import { extractNoteLinks, findBacklinks } from "../../lib/noteLinks";
import { BUILTIN_TEMPLATES } from "../../lib/templates";
import { extractInlineWidgets } from "../../lib/widgets";
import { projectMarkdownText, projectionOffsetFromSource, sourceOffsetFromProjection, replaceInlineText } from "../../lib/inlineImages";
import { EnrichedTextInput } from "react-native-enriched-html";
import type { EnrichedTextInputInstance } from "react-native-enriched-html";

export default function NoteEditorScreen() {
  const { id, record } = useLocalSearchParams<{ id: string; record?: string }>();
  const store = useStore();
  const t = useTheme();
  const headerInset = useHeaderInset();
  const note = store.note(id);
  const legacyWidgetMigration = React.useMemo(() => extractInlineWidgets(note?.body ?? "", uid), [note?.body]);
  const legacyHtmlMigration = React.useMemo(
    () => looksLikeHtml(legacyWidgetMigration.body)
      ? htmlToMarkdownWithImages(legacyWidgetMigration.body, note?.images ?? [])
      : null,
    [legacyWidgetMigration.body, note?.images],
  );
  const initialBody = legacyHtmlMigration?.body ?? legacyWidgetMigration.body;
  const [title, setTitle] = useState(note?.title ?? "");
  const [widgetDraft, setWidgetDraft] = useState<NoteWidget | null>(null);
  const [audioPreview, setAudioPreview] = useState<{ uri: string; name: string } | null>(null);
  const [fileOpts, setFileOpts] = useState<NoteFile | null>(null);
  const [renamingFile, setRenamingFile] = useState<NoteFile | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [renameError, setRenameError] = useState("");
  const [filePreview, setFilePreview] = useState<{ name: string; text: string } | null>(null);
  const [body, setBody] = useState(initialBody);
  const [widgets, setWidgets] = useState<NoteWidget[]>([...(note?.widgets ?? []), ...legacyWidgetMigration.widgets]);
  const [folder, setFolder] = useState(note?.folder ?? "");
  const [tags, setTags] = useState(note?.tags.join(", ") ?? "");
  const [color, setColor] = useState(note?.color ?? "");
  const [pinned, setPinned] = useState(note?.pinned ?? false);
  const [showMeta, setShowMeta] = useState(false);
  const [editorRevision, setEditorRevision] = useState(0);
  const [widgetsOpen, setWidgetsOpen] = useState(false);
  const [attachmentsOpen, setAttachmentsOpen] = useState(false);
  const [imagesOpen, setImagesOpen] = useState(false);
  const [recordingOpen, setRecordingOpen] = useState(false);
  const [paraFocus, setParaFocus] = useState(false);
  const [images, setImages] = useState<string[]>(note?.images ?? []);
  const [miniImageIndices, setMiniImageIndices] = useState<number[]>(() =>
    (note?.miniImageIndices ?? []).filter((imageIndex) =>
      Number.isSafeInteger(imageIndex) && imageIndex >= 0 && imageIndex < (note?.images.length ?? 0)),
  );
  const [files, setFiles] = useState<NoteFile[]>(note?.files ?? []);
  const [remindAt, setRemindAt] = useState<number | null>(note?.remindAt ?? null);
  const [reminderPreset, setReminderPreset] = useState<string | null>(null);
  const [folderModal, setFolderModal] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [diffRev, setDiffRev] = useState<any>(null);
  const [mergePicker, setMergePicker] = useState(false);
  const [noteUnlocked, setNoteUnlocked] = useState(false);
  const [lockModal, setLockModal] = useState<"lock" | "unlock" | null>(null);
  const [lockPin, setLockPin] = useState("");
  const [folderName, setFolderName] = useState("");
  const selectionRef = useRef({ start: initialBody.length, end: initialBody.length });
  const [slashSelection, setSlashSelection] = useState({ start: initialBody.length, end: initialBody.length });
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuQuery, setMenuQuery] = useState("");
  const [styleToolbarOpen, setStyleToolbarOpen] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [savingExit, setSavingExit] = useState(false);
  const [allowExit, setAllowExit] = useState(false);
  const [slashOpen, setSlashOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [findIdx, setFindIdx] = useState(0);
  const [dictationOpen, setDictationOpen] = useState(false);
  const [viewerImg, setViewerImg] = useState<string | null>(null);
  const [viewerIdx, setViewerIdx] = useState(0);
  const [viewerZoomed, setViewerZoomed] = useState(false);
  const [viewerMenu, setViewerMenu] = useState(false);
  const [fileMenu, setFileMenu] = useState(false);
  const [tplOpen, setTplOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recPaused, setRecPaused] = useState(false);
  const [recordingBusy, setRecordingBusy] = useState(false);
  const recordingBusyRef = useRef(false);
  const [recordingError, setRecordingError] = useState("");
  const [recSecs, setRecSecs] = useState(0);
  const [recWave, setRecWave] = useState<number[]>([]);
  const recTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const waveTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true });
  const [readingMode, setReadingMode] = useState(false);
  const [typewriter, setTypewriter] = useState(false);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [showExitBtn, setShowExitBtn] = useState(false);
  const [readZoom, setReadZoom] = useState(1);
  const [autosave] = useState(() => new PendingAutosave<Note>());
  const speechToText = useSpeechToText();
  const openWikiLink = (title: string) => {
    const want = title.trim().toLowerCase();
    const target = store.notes.find((n) => n.title.toLowerCase() === want);
    if (target && target.id !== id) router.push(`/note/${target.id}`);
  };
  useEffect(() => {
    if (!note) return;
    const bodyChanged = initialBody !== note.body;
    const widgetsChanged = legacyWidgetMigration.body !== note.body;
    const inlineImagesChanged = (note.inlineImages?.length ?? 0) > 0;
    if (!bodyChanged && !widgetsChanged && !inlineImagesChanged) return;
    store.updateNote(id, {
      ...(bodyChanged ? { body: initialBody } : {}),
      ...(widgetsChanged ? { widgets: [...(note.widgets ?? []), ...legacyWidgetMigration.widgets] } : {}),
      ...(bodyChanged || inlineImagesChanged ? { inlineImages: [] } : {}),
    });
  }, [id, note, initialBody, legacyWidgetMigration, legacyHtmlMigration, store]);
  const scrollRef = useRef<any>(null);
  const [keyboardInset, setKeyboardInset] = useState(0);
  const keyboardVisibleRef = useRef(false);
  const bodyEditorFocusedRef = useRef(false);
  const editorAtEndRef = useRef(true);
  const scrollPendingRef = useRef(false);
  const inlineInputRefs = useRef(new Map<string, EnrichedTextInputInstance>());
  function rememberSelection(start: number, end: number, syncSlashMenu = false) {
    const next = { start, end };
    selectionRef.current = next;
    if (syncSlashMenu) {
      setSlashSelection((current) =>
        current.start === start && current.end === end ? current : next,
      );
    }
  }
  const scrollBodyEndIntoView = useCallback(() => {
    if (scrollPendingRef.current) return;
    scrollPendingRef.current = true;
    requestAnimationFrame(() => {
      scrollPendingRef.current = false;
      if (keyboardVisibleRef.current && bodyEditorFocusedRef.current && editorAtEndRef.current) {
        scrollRef.current?.scrollToEnd({ animated: false });
      }
    });
  }, []);
  useEffect(() => {
    const showSubscription = Keyboard.addListener("keyboardDidShow", (event) => {
      const inset = Platform.OS === "android" ? event.endCoordinates.height : 0;
      keyboardVisibleRef.current = true;
      setKeyboardInset(inset);
      if (bodyEditorFocusedRef.current && editorAtEndRef.current) scrollBodyEndIntoView();
    });
    const hideSubscription = Keyboard.addListener("keyboardDidHide", () => {
      keyboardVisibleRef.current = false;
      setKeyboardInset(0);
    });
    return () => {
      showSubscription.remove();
      hideSubscription.remove();
    };
  }, [scrollBodyEndIntoView]);
  const bodyRef = useRef(body);
  const imagesRef = useRef(images);
  const registerInlineEditor = useCallback((key: string, editor: EnrichedTextInputInstance | null) => {
    if (editor) inlineInputRefs.current.set(key, editor);
    else inlineInputRefs.current.delete(key);
  }, []);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exitSave = useRef(false);
  const persistAllRef = useRef<() => Promise<void>>(() => Promise.resolve());
  const disablePreventionRef = useRef<() => void>(() => {});
  const fileWriteVersion = useRef(0);
  const mounted = useRef(true);
  const recorderRef = useRef(recorder);
  const lastTap = useRef<number>(0);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pinchDist = useRef(0);
  const viewerZoom = useRef(1);
  const viewerScale = useRef(new Animated.Value(1)).current;
  const viewerTranslateX = useRef(new Animated.Value(0)).current;
  const viewerTranslateY = useRef(new Animated.Value(0)).current;
  const viewerPan = useRef({ x: 0, y: 0 });
  const viewerPinchStart = useRef({ distance: 0, scale: 1 });
  const viewerPanStart = useRef<{ pageX: number; pageY: number; x: number; y: number } | null>(null);
  const imageLastTap = useRef(0);
  const [exitAnim] = useState(() => new Animated.Value(0));

  const updateViewerZoom = (next: number) => {
    const scale = Math.min(4, Math.max(1, next));
    viewerZoom.current = scale;
    viewerScale.setValue(scale);
    setViewerZoomed(scale > 1.001);
    if (scale === 1) {
      viewerPan.current = { x: 0, y: 0 };
      viewerTranslateX.setValue(0);
      viewerTranslateY.setValue(0);
    }
  };
  const resetViewerZoom = () => {
    viewerPinchStart.current = { distance: 0, scale: 1 };
    viewerPanStart.current = null;
    updateViewerZoom(1);
  };
  const closeImageViewer = () => {
    setViewerImg(null);
    setViewerMenu(false);
    imageLastTap.current = 0;
    resetViewerZoom();
  };
  const panViewerImage = (x: number, y: number) => {
    const scale = viewerZoom.current;
    const maxX = (Dimensions.get("window").width * 0.92 * (scale - 1)) / 2;
    const maxY = (Dimensions.get("window").height * 0.72 * (scale - 1)) / 2;
    const offset = {
      x: Math.max(-maxX, Math.min(maxX, x)),
      y: Math.max(-maxY, Math.min(maxY, y)),
    };
    viewerPan.current = offset;
    viewerTranslateX.setValue(offset.x);
    viewerTranslateY.setValue(offset.y);
  };

  const clearSaveTimer = () => {
    if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null; }
  };
  const commitPending = async (touch = false) => {
    do {
      await autosave.flush((patch) => {
        store.updateNote(id, patch, { touch });
        return store.flushPersist();
      });
    } while (autosave.hasPending);
  };
  const flushPending = async (touch = false) => {
    clearSaveTimer();
    try {
      await commitPending(touch);
      if (!mounted.current) return;
    } catch (error) {
      if (mounted.current) {
            // Keep the failed patch queued and retry without interrupting typing.
        // A newer edit may already have scheduled an earlier debounce retry.
        if (!saveTimer.current) {
          saveTimer.current = setTimeout(() => {
            saveTimer.current = null;
            if (!mounted.current) return;
            void flushPending(false).catch(() => {});
          }, 1000);
        }
      }
      throw error;
    }
  };
  const writeBackingText = (content: string) => {
    const path = note?.filePath;
    if (!path || !isTextKind(note.fileKind ?? kindOf(note.fileName ?? ""))) return;
    const version = ++fileWriteVersion.current;
    void writeFileNote(path, content).catch(() => {
      if (mounted.current && version === fileWriteVersion.current) void writeFileNote(path, content).catch(() => {});
    });
  };
  const persistAll = async () => {
    let savedBody = bodyRef.current;
    const currentImages = imagesRef.current;
    const editor = inlineInputRefs.current.get("body");
    if (editor) {
      const html = await editor.getHTML();
      savedBody = htmlToMarkdown(html, { preserveEdgeWhitespace: true });
      bodyRef.current = savedBody;
      setBody(savedBody);
    }
    autosave.enqueue({
      title, body: savedBody, widgets, folder, tags: parseTags(tags), color, pinned,
      images: currentImages, inlineImages: [], files, remindAt,
    });
    await flushPending(true);
    writeBackingText(savedBody);
  };
  useLayoutEffect(() => {
    recorderRef.current = recorder;
    persistAllRef.current = persistAll;
  });

  const hasExitContent = !!(
    title.trim() || body.trim() || widgets.length || tags.trim() || color || pinned || images.length || files.length || remindAt != null
  );
  const saveBeforeExit = React.useCallback((repeat: () => void) => {
    if (exitSave.current) return;
    exitSave.current = true;
    setSavingExit(true);
    void persistAllRef.current().then(() => {
      if (!mounted.current) return;
      setAllowExit(true);
      setSavingExit(false);
      disablePreventionRef.current();
      repeat();
    }).catch(() => {
      if (!mounted.current) return;
      exitSave.current = false;
      setSavingExit(false);
      Alert.alert("Couldn't save note", "Keep the note open and try again.");
    });
  }, []);
  const disablePreventRemove = usePreventRemove((hasExitContent || savingExit) && !allowExit, ({ repeat }) => {
    saveBeforeExit(repeat);
  });
  useLayoutEffect(() => {
    disablePreventionRef.current = disablePreventRemove;
  }, [disablePreventRemove]);
  const overlayOpen = !!(folderModal || showHistory || mergePicker || tplOpen || lockModal || outlineOpen || menuOpen || widgetsOpen || attachmentsOpen || imagesOpen || recordingOpen || recording || showMeta || viewerImg || fileMenu || findOpen || dictationOpen || widgetDraft || audioPreview || fileOpts || renamingFile || filePreview);
  useEffect(() => {
    if (Platform.OS !== "android" || allowExit || overlayOpen || !(hasExitContent || savingExit)) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (exitSave.current) return true;
      saveBeforeExit(() => router.back());
      return true;
    });
    return () => sub.remove();
  }, [allowExit, overlayOpen, hasExitContent, savingExit, saveBeforeExit]);


  const stepNote = async (dir: number) => {
    const act = store.activeNotes();
    const idx = act.findIndex((n) => n.id === id);
    const next = act[idx + dir];
    if (!next) return;
    try {
      await persistAll();
      router.replace(`/note/${next.id}`);
    } catch {
      Alert.alert("Couldn't save note", "Keep the note open and try again.");
    }
  };

  const findMatches = React.useMemo(() => {
    if (!findQuery.trim()) return [] as number[];
    const out: number[] = []; const q = findQuery.toLowerCase(); const b = body.toLowerCase();
    let p = 0; while ((p = b.indexOf(q, p)) >= 0) { out.push(p); p += q.length; }
    return out;
     
  }, [findQuery, body]);

  const jumpToMatch = (i: number) => {
    const pos = findMatches[i % Math.max(1, findMatches.length)];
    if (pos == null) return;
    setFindIdx(i);
    rememberSelection(pos, pos + findQuery.length);
    const start = projectionOffsetFromSource(editorProjection, pos);
    const end = projectionOffsetFromSource(editorProjection, pos + findQuery.length);
    inlineInputRefs.current.get("body")?.focus();
    inlineInputRefs.current.get("body")?.setSelection(start, end);
  };

  useEffect(() => {
    Animated.spring(exitAnim, { toValue: showExitBtn ? 1 : 0, speed: 14, bounciness: 8, useNativeDriver: true }).start();
  }, [showExitBtn, exitAnim]);

  // immersive bars while in reading mode (native module now bundled)
  useEffect(() => {
    if (!readingMode || Platform.OS !== "android") return;
    try {  
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- Load the bundled native module only on Android.
      const NB = require("expo-navigation-bar");
      NB.setVisibilityAsync("hidden").catch(() => {});
    } catch {}
    return () => {
      try {  
        // eslint-disable-next-line @typescript-eslint/no-require-imports -- Restore the bundled native module only on Android.
        require("expo-navigation-bar").setVisibilityAsync("visible").catch(() => {});
      } catch {}
    };
  }, [readingMode]);

  const stopRecTimer = () => {
    if (recTimer.current) { clearInterval(recTimer.current); recTimer.current = null; }
    if (waveTimer.current) { clearInterval(waveTimer.current); waveTimer.current = null; }
  };
  const startRecTimer = () => {
    stopRecTimer();
    recTimer.current = setInterval(() => setRecSecs((seconds) => seconds + 1), 1000);
    waveTimer.current = setInterval(() => {
      try {
        const meter = recorder.getStatus?.().metering;
        if (typeof meter === "number") {
          setRecWave((values) => [...values.slice(-47), Math.max(0.08, Math.min(1, (meter + 60) / 60))]);
        }
      } catch { /* metering is best-effort; recording must continue */ }
    }, 120);
  };

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  // clear pending timers on unmount
  useEffect(() => {
    const sub = ScreenCapture.addScreenshotListener(() => { warn(); });
    return () => { sub?.remove?.(); };
  }, []);
  useEffect(() => () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    stopRecTimer();
    void Promise.resolve().then(() => recorderRef.current.stop()).catch(() => {});
    void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
  }, []);

  const toggleRecording = async (): Promise<boolean> => {
    if (recordingBusyRef.current) return false;
    recordingBusyRef.current = true;
    setRecordingBusy(true);
    setRecordingError("");
    let destination: string | null = null;

    try {
      if (recording) {
        stopRecTimer();
        await recorder.stop();
        const uri = recorder.uri;
        if (!uri) throw new Error("The recorder did not produce an audio file.");

        destination = `${FileSystem.documentDirectory}files/voice_${uid()}_${Date.now()}.m4a`;
        await FileSystem.makeDirectoryAsync(`${FileSystem.documentDirectory}files/`, { intermediates: true }).catch(() => {});
        await FileSystem.copyAsync({ from: uri, to: destination });
        const info = await FileSystem.getInfoAsync(destination);
        const nextFile = {
          id: uid(),
          name: `Voice memo ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.m4a`,
          path: destination,
          mime: "audio/m4a",
          size: (info as any).size ?? 0,
        };
        const nextFiles = [...files, nextFile];
        setFiles(nextFiles);
        store.updateNote(id, { files: nextFiles });
        setRecording(false);
        setRecPaused(false);
        setRecSecs(0);
        setRecWave([]);
        void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
        success();
        return true;
      }

      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        setRecordingError("Microphone access is needed to record a voice memo.");
        return false;
      }

      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      await recorder.record();
      setRecording(true);
      setRecPaused(false);
      setRecSecs(0);
      setRecWave([]);
      startRecTimer();
      success();
      return true;
    } catch {
      if (destination) await FileSystem.deleteAsync(destination, { idempotent: true }).catch(() => {});
      if (recording) {
        setRecording(false);
        setRecPaused(false);
        setRecSecs(0);
        setRecWave([]);
        stopRecTimer();
        void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
        setRecordingError("The memo could not be saved. Please try recording again.");
        Alert.alert("Couldn't save voice memo", "The recording could not be attached to this note.");
      } else {
        void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
        setRecordingError("Recording couldn't start. Check microphone access and try again.");
        Alert.alert("Recording unavailable", "Check microphone access and try again.");
      }
      return false;
    } finally {
      recordingBusyRef.current = false;
      setRecordingBusy(false);
    }
  };

  const toggleRecPause = async () => {
    if (recordingBusyRef.current) return;
    try {
      if (recPaused) {
        await (recorder as any).record?.();
        setRecPaused(false);
        startRecTimer();
      } else {
        await (recorder as any).pause?.();
        stopRecTimer();
        setRecPaused(true);
      }
      setRecordingError("");
    } catch {
      setRecordingError("The recording could not be paused. It is still safe to stop and save it.");
    }
  };

  const cancelRecording = async () => {
    if (recordingBusyRef.current) return;
    const temporaryUri = recorder.uri;
    try { await recorder.stop(); } catch {}
    if (temporaryUri) await FileSystem.deleteAsync(temporaryUri, { idempotent: true }).catch(() => {});
    stopRecTimer();
    setRecording(false);
    setRecPaused(false);
    setRecSecs(0);
    setRecWave([]);
    setRecordingError("");
    void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
  };

  const autoRecorded = useRef(false);
  useEffect(() => {
    if (record === "1" && !autoRecorded.current) { autoRecorded.current = true; toggleRecording(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [record]);


  async function exportFileNote() {
    if (!note?.filePath) return;
    try {
      const dest = `${FileSystem.cacheDirectory}${note.fileName ?? "file"}`;
      await FileSystem.copyAsync({ from: note.filePath, to: dest });
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(dest, { dialogTitle: note.fileName });
    } catch {}
  }

  async function shareImage(uri: string) {
    try {
      let path = uri;
      if (uri.startsWith("data:")) {
        const b64 = uri.split(",")[1] ?? "";
        path = await saveImageToDisk(b64);
      }
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(path);
    } catch {}
  }

  const wordStats = React.useMemo(() => {
    if (!showMeta && store.prefs.wordGoal <= 0) return { words: 0, mins: 1 };
    const whitespace = /\s/;
    let words = 0;
    let inWord = false;
    for (let index = 0; index < body.length; index++) {
      if (whitespace.test(body[index])) {
        inWord = false;
      } else if (!inWord) {
        words++;
        inWord = true;
      }
    }
    return { words, mins: Math.max(1, Math.ceil(words / 200)) };
  }, [body, showMeta, store.prefs.wordGoal]);

  // Cursor events reuse this projection until the source body changes.
  // eslint-disable-next-line react-hooks/preserve-manual-memoization -- The imported projection helper is opaque to the React Compiler.
  const editorProjection = React.useMemo(() => projectMarkdownText(body), [body]);
  const outlineEntries = React.useMemo(() => {
    if (!outlineOpen) return [];
    const entries: { key: number; start: number; level: number; title: string }[] = [];
    let start = 0;
    for (const [key, line] of body.split("\n").entries()) {
      const match = /^(#{1,4})\s+(.*)$/.exec(line.trim());
      if (match) entries.push({ key, start, level: match[1].length, title: match[2] });
      start += line.length + 1;
    }
    return entries;
  }, [body, outlineOpen]);

  useEffect(() => {
    if (store.loaded && !note) router.back();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, store.loaded]);

  // Persist latest field values if the screen unmounts without the Back button
  // (swipe-back gesture, Android hardware back, etc.).
  const latest = useRef({ title: "", body: "", widgets: [] as NoteWidget[], folder: "", tags: "", color: "", pinned: false, images: [] as string[], files: [] as NoteFile[], remindAt: null as number | null });
  useEffect(() => {
    bodyRef.current = body;
    imagesRef.current = images;
    latest.current = { title, body, widgets, folder, tags, color, pinned, images, files, remindAt };
  });
  const noteId = useRef(id).current;
  useEffect(() => () => {
    clearSaveTimer();
    const v = latest.current;
    const patch: Partial<Note> = {
      title: v.title, body: bodyRef.current, widgets: v.widgets, folder: v.folder,
      tags: parseTags(v.tags), color: v.color, pinned: v.pinned,
      images: imagesRef.current, inlineImages: [], files: v.files, remindAt: v.remindAt,
      ...autosave.snapshot,
    };
    autosave.enqueue(patch);
    store.updateNote(noteId, patch);
    const n = store.note(noteId);
    if (n?.filePath && isTextKind(n.fileKind ?? kindOf(n.fileName ?? ""))) {
      writeFileNote(n.filePath, patch.body ?? v.body).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const sub = AppState.addEventListener("change", async (state) => {
      if (state === "active") return;
      try {
        // AppState does not await listeners; persistAll owns the durability
        // promise, retains failed patches, and schedules its own retry.
        await persistAllRef.current();
      } catch { /* Save status and retry are handled by flushPending. */ }
    });
    return () => sub.remove();
  }, []);

  const scheduleSave = (patch: Partial<Note>) => {
    autosave.enqueue(patch);
    clearSaveTimer();
    saveTimer.current = setTimeout(() => {
      saveTimer.current = null;
      void flushPending(false).catch(() => {});
    }, 400);
  };

  if (!note) return null;
  if (note.locked && !noteUnlocked) {
    return (
      <View style={{ flex: 1, backgroundColor: t.bg }}>
        <LockScreen expectedHash={note.pinHash || store.prefs.passcodeHash} salt={note.pinSalt || store.prefs.pinSalt}
          lockScope={`note:${id}`} onUnlock={() => setNoteUnlocked(true)} />
      </View>
    );
  }



  const copyAssets = async (sourceFiles: NoteFile[], sourceImages: string[]) => {
    const base = FileSystem.documentDirectory;
    if (!base) throw new Error("Document directory unavailable");
    const created: string[] = [];
    const copyAsset = async (source: string, name: string, subdir: "files" | "images") => {
      if (!source || !(source.startsWith("file:") || source.startsWith("content:") || source.startsWith("/"))) {
        throw new Error("Attachment unavailable");
      }
      const dir = `${base}${subdir}/`;
      const dirInfo = await FileSystem.getInfoAsync(dir);
      if (!dirInfo.exists) await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
      if (dirInfo.exists && !dirInfo.isDirectory) throw new Error("Attachment directory unavailable");
      const safeName = (name.split(/[\\/]/).pop() || "attachment").replace(/[^\w.-]/g, "_") || "attachment";
      const dest = `${dir}${uid()}_${safeName}`;
      try {
        await FileSystem.copyAsync({ from: source, to: dest });
        const info = await FileSystem.getInfoAsync(dest);
        if (!info.exists || info.isDirectory) throw new Error("Copied attachment unavailable");
        created.push(dest);
        return { path: dest, size: info.size ?? 0 };
      } catch (error) {
        await FileSystem.deleteAsync(dest, { idempotent: true }).catch(() => {});
        throw error;
      }
    };
    try {
      const nextFiles: NoteFile[] = [];
      for (const file of sourceFiles) {
        const asset = await copyAsset(file.path, file.name || "file", "files");
        nextFiles.push({ ...file, id: uid(), path: asset.path, size: asset.size });
      }
      const nextImages: string[] = [];
      for (const uri of sourceImages) {
        if (typeof uri !== "string") throw new Error("Attachment unavailable");
        const name = uri.split(/[\\/]/).pop()?.split("?")[0] || "image";
        nextImages.push((await copyAsset(uri, name, "images")).path);
      }
      return {
        files: nextFiles,
        images: nextImages,
        cleanup: () => Promise.all(created.map((path) => FileSystem.deleteAsync(path, { idempotent: true }).catch(() => {}))),
      };
    } catch (error) {
      await Promise.all(created.map((path) => FileSystem.deleteAsync(path, { idempotent: true }).catch(() => {})));
      throw error;
    }
  };

  type MenuGroup = "Capture & insert" | "Writing tools" | "Navigate & view" | "Organize" | "Share & export" | "Protect & manage";
  const menuItems: { group: MenuGroup; icon: string; label: string; danger?: boolean; selected?: boolean; onPress: () => void }[] = [
    { group: "Capture & insert", icon: "grid-outline", label: "Widgets", onPress: () => setWidgetsOpen(true) },
    { group: "Capture & insert", icon: "attach-outline", label: "Attachments", onPress: () => setAttachmentsOpen(true) },
    { group: "Capture & insert", icon: "images-outline", label: "Photos", onPress: () => setImagesOpen(true) },
    { group: "Capture & insert", icon: recording ? "stop-circle-outline" : "mic-outline", label: recording ? "Stop recording" : "Record voice memo", onPress: () => {
      if (recording) {
        void toggleRecording().then((saved) => { if (saved) setRecordingOpen(false); });
      } else {
        setRecordingOpen(true);
      }
    } },
    ...(Platform.OS === "web" ? [{ group: "Capture & insert" as const, icon: "mic-outline", label: "Dictate", onPress: () => setDictationOpen(true) }] : []),
    { group: "Navigate & view", icon: "scan-outline", label: paraFocus ? "Paragraph focus: on" : "Paragraph focus", selected: paraFocus, onPress: () => setParaFocus((v) => !v) },
    { group: "Organize", icon: showMeta ? "information-circle" : "information-circle-outline", label: "Details", selected: showMeta, onPress: () => setShowMeta((v) => !v) },
    { group: "Navigate & view", icon: "play-circle-outline", label: "Go to player", onPress: () => { setMenuOpen(false); router.push("/voice"); } },
    { group: "Organize", icon: pinned ? "pin" : "pin-outline", label: pinned ? "Unpin" : "Pin", selected: pinned, onPress: () => { const nv = !pinned; setPinned(nv); store.updateNote(id, { pinned: nv }); } },
    { group: "Organize", icon: note?.favorite ? "star" : "star-outline", label: note?.favorite ? "Unfavourite" : "Favourite", selected: !!note?.favorite, onPress: () => store.updateNote(id, { favorite: !note?.favorite }) },
    { group: "Writing tools", icon: "albums-outline", label: "Insert template", onPress: () => setTplOpen(true) },
    { group: "Writing tools", icon: "copy-outline", label: "Duplicate", onPress: () => {
      void (async () => {
        let copied: Awaited<ReturnType<typeof copyAssets>> | undefined;
        try {
          copied = await copyAssets(files, images);
          const copiedWidgets = widgets.map((widget) => widget.type === "tasks"
            ? { ...widget, id: uid(), items: widget.items.map((task) => ({ ...task, id: uid() })) }
            : { ...widget, id: uid() });
          const n = store.createNote({ title: (title || "Untitled") + " copy", body, widgets: copiedWidgets, folder, tags: parseTags(tags), color, images: copied.images, inlineImages: [], miniImageIndices: [...miniImageIndices], files: copied.files });
          success(); router.push(`/note/${n.id}`);
        } catch {
          await copied?.cleanup();
          Alert.alert("Couldn't duplicate note", "One or more attachments couldn't be copied. No note was created.");
        }
      })();
    } },
    { group: "Writing tools", icon: "git-merge-outline", label: "Merge another note…", onPress: () => setMergePicker(true) },
    { group: "Writing tools", icon: "cut-outline", label: "Split at cursor", onPress: () => {
      const { start } = selectionRef.current;
      if (start <= 0 || start >= body.length) { warn(); Alert.alert("Split", "Place the cursor where you want to split"); return; }
      const before = body.slice(0, start).replace(/\s+$/, "");
      const after = body.slice(start).replace(/^\s+/, "");
      if (!before.trim() || !after.trim()) { warn(); Alert.alert("Split", "Nothing to split — cursor must be between text"); return; }
      const n = store.createNote({ title: `${title || "Untitled"} (part 2)`, body: after, folder, tags: parseTags(tags), color });
      replaceWholeBody(before);
      success(); router.push(`/note/${n.id}`);
    } },
    { group: "Protect & manage", icon: note.locked ? "lock-closed" : "lock-open-outline", label: note.locked ? "Unlock note" : "Lock note", onPress: () => { setLockPin(""); setLockModal(note.locked ? "unlock" : "lock"); } },
    { group: "Share & export", icon: "share-outline", label: "Share", onPress: () => Share.share({ message: `# ${title || "Untitled"}\n\n${body}` }).catch(() => {}) },
    { group: "Share & export", icon: "document-text-outline", label: "Export Markdown", onPress: exportMarkdown },
    { group: "Navigate & view", icon: "book-outline", label: readingMode ? "Exit reading" : "Reading mode", selected: readingMode, onPress: () => { setReadingMode((v) => !v); setReadZoom(1); } },
    { group: "Navigate & view", icon: typewriter ? "contract" : "contract-outline", label: typewriter ? "Exit typewriter" : "Typewriter mode", selected: typewriter, onPress: () => setTypewriter((v) => !v) },
    { group: "Navigate & view", icon: "list", label: "Note outline", onPress: () => setOutlineOpen(true) },
    { group: "Organize", icon: "color-palette-outline", label: "Page color", onPress: () => setShowMeta(true) },
    { group: "Share & export", icon: "document-outline", label: "Copy as plain text", onPress: () => { Clipboard.setStringAsync(`# ${title || "Untitled"}\n\n${body}`).catch(() => {}); success(); } },
    { group: "Share & export", icon: "clipboard-outline", label: "Paste as Markdown", onPress: async () => {
      try {
        const clip = await Clipboard.getStringAsync();
        if (!clip) return;
        const md = looksLikeHtml(clip) ? htmlToMarkdown(clip) : clip;
        const { start, end } = selectionRef.current;
        updateInlineText(start, end, md);
        success();
      } catch { /* clipboard unavailable */ }
    } },
    { group: "Share & export", icon: "code-slash-outline", label: "Copy as HTML", onPress: () => {
      Clipboard.setStringAsync(noteToHtml(title || "Untitled", body)).catch(() => {});
      success();
    } },
    { group: "Share & export", icon: "document-outline", label: "Export HTML", onPress: () => exportHtml() },
    { group: "Share & export", icon: "logo-markdown", label: "Export Obsidian (.md)", onPress: () => exportObsidian() },
    ...(images.length > 0 ? [{ group: "Share & export" as const, icon: "archive-outline", label: "Export images (.zip)", onPress: () => exportImagesZip() }] : []),
    { group: "Writing tools", icon: "time-outline", label: "Revision history", onPress: () => setShowHistory((v) => !v) },
    { group: "Navigate & view", icon: focusMode ? "scan-outline" : "scan", label: focusMode ? "Exit focus" : "Focus mode", selected: focusMode, onPress: () => setFocusMode((v) => !v) },
    { group: "Navigate & view", icon: "search", label: "Find in note", onPress: () => setFindOpen((v) => !v) },
    { group: "Navigate & view", icon: "arrow-back", label: "Previous note", onPress: () => stepNote(-1) },
    { group: "Navigate & view", icon: "arrow-forward", label: "Next note", onPress: () => stepNote(1) },
    { group: "Protect & manage", icon: note?.archivedAt ? "archive" : "archive-outline", label: note?.archivedAt ? "Unarchive" : "Archive", selected: !!note?.archivedAt, onPress: () => { store.archiveNote(id, !note?.archivedAt); success(); router.back(); } },
    { group: "Protect & manage", icon: note?.incognito ? "eye-off" : "eye-outline", label: note?.incognito ? "Incognito: on" : "Make incognito", selected: !!note?.incognito, onPress: () => { store.updateNote(id, { incognito: !note?.incognito }); success(); } },
    { group: "Protect & manage", icon: "trash-outline", label: "Move to Trash", danger: true, onPress: () => Alert.alert("Move to Trash?", "You can restore it later.", [
      { text: "Cancel", style: "cancel" },
      { text: "Trash", style: "destructive", onPress: () => { void persistAll().catch(() => {}); store.trashNote(id); success(); router.back(); } },
    ]) },
  ];
  const menuGroups: MenuGroup[] = [
    "Capture & insert",
    "Writing tools",
    "Navigate & view",
    "Organize",
    "Share & export",
    "Protect & manage",
  ];
  const query = menuQuery.trim().toLowerCase();
  const visibleMenuItems: typeof menuItems = [];
  for (const item of menuItems) {
    if (!query || item.label.toLowerCase().includes(query) || item.group.toLowerCase().includes(query)) visibleMenuItems.push(item);
  }
  const closeMenu = () => {
    setMenuOpen(false);
    setMenuQuery("");
  };

  const fileEditable = !!(note?.filePath && isTextKind(note.fileKind ?? kindOf(note.fileName ?? "")));
  if (note?.filePath && !fileEditable) {
    return (
      <View style={[styles.root, { backgroundColor: t.bg }]}>
        <View style={[styles.header, { backgroundColor: t.sidebar, borderBottomColor: t.border, paddingTop: headerInset }]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Save and go back" accessibilityState={{ busy: savingExit }} disabled={savingExit} onPress={() => router.back()} hitSlop={8} style={styles.hbtn}>
            <Ionicons name="chevron-back" size={22} color={t.accent} />
          </Pressable>
          <Text style={[styles.headerTitle, { color: t.sub }]} numberOfLines={1}>{note.fileName}</Text>
        </View>
        <View style={{ flex: 1 }}>
        <Pressable onPress={() => setFileMenu((v) => !v)} style={{ position: "absolute", top: 8, right: 12, zIndex: 10, backgroundColor: t.card, borderRadius: 16, padding: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border }} hitSlop={8}>
          <Ionicons name="ellipsis-vertical" size={17} color={t.text} />
        </Pressable>
        {fileMenu && (
          <View style={{ position: "absolute", top: 52, right: 12, zIndex: 10, backgroundColor: t.card, borderRadius: 12, padding: 6, minWidth: 170, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border }}>
            {([
              { icon: "share-outline", label: "Share file", fn: () => { if (note.filePath) Sharing.shareAsync(note.filePath!, { dialogTitle: note.fileName }).catch(() => {}); } },
              { icon: "open-outline", label: "Open externally", fn: () => { if (note.filePath) Linking.openURL(note.filePath!).catch(() => {}); } },
              { icon: "document-outline", label: "Export copy", fn: () => exportFileNote() },
              { icon: "trash-outline", label: "Move to Trash", danger: true, fn: () => { store.trashNote(id); router.back(); } },
            ] as any[]).map((a) => (
              <PressableScale key={a.label} onPress={() => { setFileMenu(false); a.fn(); }} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 11, borderRadius: 8 }}>
                <Ionicons name={a.icon} size={16} color={a.danger ? t.danger : t.text} />
                <Text style={{ color: a.danger ? t.danger : t.text, fontSize: 14 }}>{a.label}</Text>
              </PressableScale>
            ))}
          </View>
        )}
        {note.filePath && /\.(csv)$/i.test(note.fileName ?? "") ? (
          <CsvViewer uri={note.filePath} />
        ) : note.filePath && /\.json$/i.test(note.fileName ?? "") && !/\.sketch\.json$/i.test(note.fileName ?? "") ? (
          <JsonViewer uri={note.filePath} />
        ) : note.filePath && /\.(js|jsx|ts|tsx|py|rb|go|rs|java|c|cpp|h|css|html|sh|yml|yaml|xml|sql)$/i.test(note.fileName ?? "") ? (
          <CodeViewer uri={note.filePath} kind={note.fileKind ?? kindOf(note.fileName ?? "")} />
        ) : (note.fileName ?? "").endsWith(".sketch.json") && note.filePath ? (
          <SketchFileViewer uri={note.filePath} />
        ) : note.fileKind === "pdf" ? (
          <PdfViewer uri={note.filePath!} />
        ) : isAudioKind(note.fileKind ?? kindOf(note.fileName ?? "")) ? (
          <AudioNotePlayer uri={note.filePath!} />
        ) : isImageKind(note.fileKind ?? kindOf(note.fileName ?? "")) ? (
          <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 16 }}>
            <Image source={{ uri: note.filePath }} style={{ width: "100%", height: "80%", borderRadius: 12 }} resizeMode="contain" />
          </View>
        ) : (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 32 }}>
          <Ionicons name={(KIND_ICONS[note.fileKind ?? kindOf(note.fileName ?? "")] ?? "attach") as any} size={72} color={t.accent} />
          <Text style={{ color: t.text, fontSize: 18, fontWeight: "700", marginTop: 16, textAlign: "center" }}>{note.fileName}</Text>
          <Text style={{ color: t.sub, fontSize: 13, marginTop: 6, textTransform: "uppercase" }}>{note.fileKind || "file"} · view only</Text>
          <Text style={{ color: t.sub, fontSize: 12, marginTop: 14, textAlign: "center" }}>This file type can’t be previewed inside Rama Notes. Open it in another app to view or edit.</Text>
          <View style={{ flexDirection: "row", gap: 12, marginTop: 24 }}>
            <Pressable onPress={() => Linking.openURL(note.filePath!).catch(() => {})} style={[styles.chip, { borderColor: t.accent, paddingHorizontal: 18, paddingVertical: 10 }]}>
              <Text style={{ color: t.accent, fontWeight: "600" }}>Open externally</Text>
            </Pressable>
            <Pressable onPress={() => Sharing.shareAsync(note.filePath!, { mimeType: "*/*", dialogTitle: note.fileName }).catch(() => {})} style={[styles.chip, { borderColor: t.border, paddingHorizontal: 18, paddingVertical: 10 }]}>
              <Text style={{ color: t.text }}>Share</Text>
            </Pressable>
          </View>
        </View>
        )}
        </View>
      </View>
    );
  }

  if (readingMode) {
    return (
      <View style={[styles.root, { backgroundColor: t.bg }]}>
        <StatusBar hidden />
        <Pressable accessible={false} style={{ flex: 1 }} onPress={() => {
          const now = Date.now();
          if (now - (lastTap.current ?? 0) < 350) {
            setShowExitBtn((v) => {
              if (!v) { if (hideTimer.current) clearTimeout(hideTimer.current); hideTimer.current = setTimeout(() => setShowExitBtn(false), 3000); }
              return !v;
            });
          }
          lastTap.current = now;
        }}>
        <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 60 }} showsVerticalScrollIndicator={false}
          onTouchStart={(e) => { const t = e.nativeEvent.touches; if (t.length === 2) pinchDist.current = Math.hypot(t[0].pageX - t[1].pageX, t[0].pageY - t[1].pageY); }}
          onTouchMove={(e) => { const t = e.nativeEvent.touches; if (t.length === 2 && pinchDist.current) { const d = Math.hypot(t[0].pageX - t[1].pageX, t[0].pageY - t[1].pageY); setReadZoom((z) => Math.min(1.6, Math.max(0.7, z * (d / pinchDist.current)))); pinchDist.current = d; } }}>
          <Text style={{ color: t.text, fontSize: 26, fontWeight: "800", fontFamily: "RamaDefault", marginBottom: 4 }}>{title || "Untitled"}</Text>
          {!!folder && <Text style={{ color: t.sub, fontSize: 12, marginBottom: 16 }}>{folder}{tags.trim() ? " · " + tags : ""}</Text>}
          <View style={{ transform: [{ scale: readZoom }], transformOrigin: "top left" }}><MarkdownView body={body} fontSize={17} onWikiLink={openWikiLink} /></View>
        </ScrollView>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Show reading controls"
          onPress={() => { setShowExitBtn(true); if (hideTimer.current) clearTimeout(hideTimer.current); hideTimer.current = setTimeout(() => setShowExitBtn(false), 5000); }}
          style={{ position: "absolute", bottom: 24, left: 14, minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center", backgroundColor: t.card, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border }}
        ><Ionicons name="ellipsis-horizontal" size={18} color={t.text} /></Pressable>
        <Animated.View accessibilityElementsHidden={!showExitBtn} style={{ position: "absolute", top: 50, right: 14, flexDirection: "row", gap: 6, opacity: exitAnim, transform: [{ scale: exitAnim.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }], pointerEvents: showExitBtn ? "auto" : "none" }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Decrease reading text size" onPress={() => setReadZoom((z) => Math.max(0.7, z - 0.1))} style={{ minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center", backgroundColor: t.card, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border }}>
            <Ionicons name="remove" size={18} color={t.text} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Increase reading text size" onPress={() => setReadZoom((z) => Math.min(1.6, z + 0.1))} style={{ minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center", backgroundColor: t.card, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border }}>
            <Ionicons name="add" size={18} color={t.text} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Exit reading mode" onPress={() => { void persistAll().catch(() => {}); setReadingMode(false); }} style={{ minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center", backgroundColor: t.card, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border }}>
            <Ionicons name="contract-outline" size={18} color={t.text} />
          </Pressable>
        </Animated.View>
      </View>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: t.bg }]}>
      {!focusMode && (
        <View style={[styles.modeBar, { backgroundColor: t.bg, paddingTop: headerInset }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Save and go back"
            accessibilityState={{ busy: savingExit }}
            disabled={savingExit}
            onPress={() => { Keyboard.dismiss(); router.back(); }}
            hitSlop={11}
            style={styles.compactButton}
          >
            <Ionicons name="chevron-back" size={18} color={t.accent} />
          </Pressable>
          <View style={styles.modeActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Text styles"
              accessibilityState={{ expanded: styleToolbarOpen }}
              onPress={() => setStyleToolbarOpen((open) => !open)}
              hitSlop={8}
              style={{ minHeight: 32, justifyContent: "center", paddingHorizontal: 4 }}
            >
              <View style={[styles.formatToggle, { backgroundColor: styleToolbarOpen ? t.accent + "16" : t.card, borderColor: t.border }]}>
                <Ionicons name="text-outline" size={14} color={styleToolbarOpen ? t.accent : t.text} />
                <Text style={{ color: styleToolbarOpen ? t.accent : t.text, fontSize: 12, fontWeight: "700" }}>Format</Text>
              </View>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Note options"
              accessibilityState={{ expanded: menuOpen }}
              onPress={() => { Keyboard.dismiss(); setMenuQuery(""); setMenuOpen(true); }}
              hitSlop={11}
              style={styles.toolToggle}
            >
              <Ionicons name="ellipsis-vertical" size={16} color={menuOpen ? t.accent : t.text} />
            </Pressable>
          </View>
        </View>
      )}

      {!focusMode && styleToolbarOpen && (
        <View style={[styles.formatToolbar, { backgroundColor: t.bg, borderBottomColor: t.border }]}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ alignItems: "center", gap: 5, paddingHorizontal: 12 }}
          >
            {styleToolbarItemsFor("body").map((item, index, items) => (
              <React.Fragment key={item.label}>
                {index > 0 && item.group !== items[index - 1].group && (
                  <View style={[styles.formatDivider, { backgroundColor: t.border }]} />
                )}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={item.label}
                  accessibilityHint={item.label === "Highlight" ? "Highlights the selected text" : undefined}
                  onPress={item.onPress}
                  hitSlop={4}
                  style={({ pressed }) => [
                    styles.formatButton,
                    { backgroundColor: pressed ? t.accent + "18" : t.card, borderColor: t.border },
                  ]}
                >
                  {item.icon
                    ? <Ionicons name={item.icon as any} size={16} color={item.label.includes("highlight") || item.label === "Highlight" ? t.accent : t.text} />
                    : <Text style={{ color: t.text, fontSize: 12, fontWeight: item.label === "Bold" ? "800" : "600" }}>{item.mark}</Text>}
                </Pressable>
              </React.Fragment>
            ))}
          </ScrollView>
        </View>
      )}

      {focusMode && (
        <Pressable accessibilityRole="button" accessibilityLabel="Exit focus mode" onPress={() => setFocusMode(false)} hitSlop={10} style={{ position: "absolute", top: headerInset + 4, right: 12, zIndex: 20, minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" }}>
          <Ionicons name="contract-outline" size={20} color={t.sub} />
        </Pressable>
      )}

      <View style={{ flex: 1 }}>
      <ScrollView
        ref={scrollRef}
        nestedScrollEnabled
        automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
        onContentSizeChange={() => {
          if (keyboardVisibleRef.current && bodyEditorFocusedRef.current && editorAtEndRef.current) scrollBodyEndIntoView();
        }}
        contentContainerStyle={{ padding: 16, paddingBottom: keyboardInset > 0 ? keyboardInset + 24 : 60, ...(typewriter ? { flexGrow: 1 } : {}) }}
        keyboardShouldPersistTaps="always"
        keyboardDismissMode="on-drag"
      >
      {/* slash command popup — "/" prefix on current line, filters as you type */}
      {slashOpen && !focusMode && (() => {
        const lineStart = body.lastIndexOf("\n", slashSelection.start - 1) + 1;
        const curLine = body.slice(lineStart, slashSelection.start);
        const q = curLine.startsWith("/") ? curLine.slice(1).toLowerCase() : "";
        const cmds = ([["H1","# "],["H2","## "],["H3","### "],["• List","- "],["1. List","1. "],["☐ Task","- [ ] "],["> Quote","> "],["— Rule","---\n"],["⊞ Table","__TABLE__"]] as const)
          .filter(([label]) => !q || label.toLowerCase().includes(q));
        return cmds.length === 0 ? null : (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, paddingHorizontal: 12, paddingVertical: 6, marginHorizontal: -16, backgroundColor: t.sidebar, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }}>
          {cmds.map(([label, syntax]) => (
            <PressableScale key={label} accessibilityRole="button" accessibilityLabel={`Insert ${label} block`} onPress={() => {
              const cursor = slashSelection.start;
              const lineStart = body.lastIndexOf("\n", cursor - 1) + 1;
              const lineEnd = body.indexOf("\n", cursor); const end = lineEnd < 0 ? body.length : lineEnd;
              const next = body.slice(0, lineStart) + syntax + body.slice(end).replace(/^\s*/, "");
              replaceWholeBody(next); setSlashOpen(false);
            }} style={[styles.chip, { borderColor: t.border }]}>
              <Text style={{ color: t.text, fontSize: 12 }}>{label}</Text>
            </PressableScale>
          ))}
        </View>
        );
      })()}

      {/* find bar */}
      {findOpen && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 6, marginHorizontal: -16, backgroundColor: t.sidebar, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }}>
          <TextInput accessibilityLabel="Find in note" value={findQuery} onChangeText={(v) => { setFindQuery(v); setFindIdx(0); }} placeholder="Find in note" placeholderTextColor={t.sub}
            style={{ flex: 1, color: t.text, fontSize: 14, paddingVertical: 4 }} autoFocus />
          <Text style={{ color: t.sub, fontSize: 12 }}>{findMatches.length ? `${(findIdx % findMatches.length) + 1}/${findMatches.length}` : "0"}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Previous match" onPress={() => jumpToMatch(findIdx - 1)} hitSlop={8} style={{ minWidth: 44, minHeight: 40, alignItems: "center", justifyContent: "center" }}><Ionicons name="chevron-up" size={18} color={t.text} /></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Next match" onPress={() => jumpToMatch(findIdx + 1)} hitSlop={8} style={{ minWidth: 44, minHeight: 40, alignItems: "center", justifyContent: "center" }}><Ionicons name="chevron-down" size={18} color={t.text} /></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Close find" onPress={() => setFindOpen(false)} hitSlop={8} style={{ minWidth: 44, minHeight: 40, alignItems: "center", justifyContent: "center" }}><Ionicons name="close" size={18} color={t.sub} /></Pressable>
        </View>
      )}

        <View style={typewriter ? { flexGrow: 1, justifyContent: "center" } : undefined}>
        <View style={styles.page}>
          <TextInput
            accessibilityLabel="Note title"
            style={[styles.documentTitle, { color: t.text }]}
            contextMenuHidden
            placeholder="Untitled"
            placeholderTextColor={t.sub}
            onFocus={() => {
              bodyEditorFocusedRef.current = false;
              setSlashOpen(false);
            }}
            value={title}
            onChangeText={(v) => { setTitle(v); scheduleSave({ title: v }); }}
            multiline
            scrollEnabled={false}
            textAlignVertical="top"
          />
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7, marginBottom: 14, alignItems: "center" }}>
            {folder ? (
              <View style={[styles.metaPill, { backgroundColor: t.accent + "14" }]}>
                <Ionicons name="folder-outline" size={12} color={t.accent} />
                <Text style={{ color: t.accent, fontSize: 11, fontWeight: "600" }}>{folder}</Text>
              </View>
            ) : null}
            {color ? <View accessibilityLabel={`${color} page color`} style={{ width: 13, height: 13, borderRadius: 7, backgroundColor: NOTE_COLORS[color] ?? t.sub, borderWidth: 1, borderColor: t.border }} /> : null}
            {tags.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 4).map((tag) => (
              <Text key={tag} style={{ color: t.sub, fontSize: 11 }}>#{tag}</Text>
            ))}
            {store.prefs.wordGoal > 0 && (
              <Text accessibilityRole="text" style={{ color: wordStats.words >= store.prefs.wordGoal ? t.accent : t.sub, fontSize: 11, fontVariant: ["tabular-nums"] }}>
                {wordStats.words}/{store.prefs.wordGoal} words
              </Text>
            )}
            <Pressable accessibilityRole="button" accessibilityLabel="Open note details" onPress={() => { Keyboard.dismiss(); setShowMeta(true); }} style={[styles.metaPill, { borderColor: t.border, backgroundColor: t.card }]}>
              <Ionicons name="options-outline" size={13} color={t.sub} />
              <Text style={{ color: t.sub, fontSize: 11, fontWeight: "600" }}>Details</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={`Open note images, ${images.length} photos`} onPress={() => { Keyboard.dismiss(); setImagesOpen(true); }} style={[styles.metaPill, { borderColor: t.border, backgroundColor: t.card }]}>
              <Ionicons name="images-outline" size={13} color={images.length ? t.accent : t.sub} />
              <Text style={{ color: images.length ? t.accent : t.sub, fontSize: 11, fontWeight: "600" }}>
                Images{images.length ? ` · ${images.length}` : ""}
              </Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Open note attachments" onPress={() => { Keyboard.dismiss(); setAttachmentsOpen(true); }} style={[styles.metaPill, { borderColor: t.border, backgroundColor: t.card }]}>
              <Ionicons name="attach-outline" size={13} color={t.sub} />
              <Text style={{ color: t.sub, fontSize: 11, fontWeight: "600" }}>Attachments</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Open note widgets" onPress={() => { Keyboard.dismiss(); setWidgetsOpen(true); }} style={[styles.metaPill, { borderColor: t.border, backgroundColor: t.card }]}>
              <Ionicons name="grid-outline" size={13} color={t.sub} />
              <Text style={{ color: t.sub, fontSize: 11, fontWeight: "600" }}>Widgets</Text>
            </Pressable>
          </View>
          <View style={{ marginBottom: 14 }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 7 }}>
              <Text accessibilityRole="header" style={{ color: t.text, fontSize: 14, fontWeight: "700" }}>Images</Text>
              <Text style={{ color: t.sub, fontSize: 11 }}>{images.length} photo{images.length === 1 ? "" : "s"}</Text>
            </View>
            <View style={{ borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, backgroundColor: t.card, padding: 9 }}>
              {images.length === 0 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Add photos to this note"
                  onPress={() => { Keyboard.dismiss(); void pickImages(); }}
                  style={{ minHeight: 72, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 }}
                >
                  <Ionicons name="add-circle-outline" size={20} color={t.accent} />
                  <Text style={{ color: t.sub, fontSize: 12 }}>Add photos to this note</Text>
                </Pressable>
              ) : (
                <View style={{ flexDirection: "row", gap: 7 }}>
                  {images.slice(0, 4).map((uri, index) => {
                    const isViewMore = index === 3;
                    return (
                      <Pressable
                        key={`${uri}-${index}`}
                        accessibilityRole="button"
                        accessibilityLabel={isViewMore ? `View all ${images.length} photos` : `View photo ${index + 1} of ${images.length}`}
                        onPress={() => {
                          Keyboard.dismiss();
                          if (isViewMore) {
                            setImagesOpen(true);
                          } else {
                            setViewerIdx(index);
                            setViewerImg(uri);
                          }
                        }}
                        style={{ flex: 1, aspectRatio: 1, borderRadius: 9, overflow: "hidden", backgroundColor: t.sidebar }}
                      >
                        <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                        {isViewMore && (
                          <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.52)", alignItems: "center", justifyContent: "center", gap: 3 }]}>
                            <Ionicons name="images-outline" size={17} color="#FFFFFF" />
                            <Text style={{ color: "#FFFFFF", fontSize: 10, fontWeight: "700" }}>View More</Text>
                          </View>
                        )}
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </View>
          </View>
          {folder === "Journal" && !body.trim() && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 8 }}>
              {GUIDED_FLOWS.map((f) => (
                <PressableScale key={f.title} onPress={() => { const b = f.steps.map((st) => `## ${st}\n\n`).join(""); replaceWholeBody(b); success(); }}
                  style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, borderWidth: 1, borderColor: t.border, backgroundColor: t.card }}>
                  <Text style={{ color: t.accent, fontSize: 12, fontWeight: "600" }}>{f.title}</Text>
                </PressableScale>
              ))}
              <PressableScale onPress={() => { const b = `## Today\n\n${HABIT_TEMPLATE}`; replaceWholeBody(b); success(); }}
                style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, borderWidth: 1, borderColor: t.border, backgroundColor: t.card }}>
                <Text style={{ color: t.accent, fontSize: 12, fontWeight: "600" }}>Habit tracker</Text>
              </PressableScale>
            </ScrollView>
          )}
          <NoteRichEditor
            key={`body-${editorRevision}`}
            itemKey="body"
            body={body}
            accessibilityLabel="Note body"
            placeholder="Start writing…"
            t={t}
            autoCorrect={store.prefs.autoCorrect}
            registerEditor={registerInlineEditor}
            onFocus={() => {
              bodyEditorFocusedRef.current = true;
              setSlashOpen(false);
            }}
            onBlur={() => { bodyEditorFocusedRef.current = false; }}
            onHtmlChange={updateBodyFromEditor}
            onSelectionChange={(start, end) => {
              const toSource = (editorOffset: number) => sourceOffsetFromProjection(editorProjection, editorOffset);
              const sourceStart = toSource(start);
              const sourceEnd = toSource(end);
              editorAtEndRef.current = sourceEnd >= bodyRef.current.trimEnd().length;
              const lineStart = bodyRef.current.lastIndexOf("\n", sourceStart - 1) + 1;
              const shouldShowSlash = bodyRef.current.slice(lineStart, sourceStart).startsWith("/");
              rememberSelection(sourceStart, sourceEnd, shouldShowSlash);
              if (shouldShowSlash !== slashOpen) setSlashOpen(shouldShowSlash);
              if (keyboardVisibleRef.current && bodyEditorFocusedRef.current && editorAtEndRef.current) scrollBodyEndIntoView();
            }}
            onEscape={() => {
              if (focusMode) setFocusMode(false);
              if (findOpen) setFindOpen(false);
            }}
          />
        </View>
        </View>

        {/* revision history sheet */}
        <Modal accessibilityViewIsModal visible={showHistory} transparent animationType="fade" onRequestClose={() => setShowHistory(false)}>
          <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "center", padding: 32 }} onPress={() => setShowHistory(false)}>
            <Pressable style={{ backgroundColor: t.card, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, padding: 8, maxHeight: "60%" }} onPress={(e) => e.stopPropagation()}>
              <Text style={{ color: t.sub, fontSize: 11, fontWeight: "700", letterSpacing: 1, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 4 }}>REVISION HISTORY</Text>
              <ScrollView>
                {(store.revisionsFor(note?.id ?? "")).length === 0 && <Text style={{ color: t.sub, fontSize: 13, padding: 12 }}>No revisions yet — they&apos;re saved automatically as you edit.</Text>}
                {(store.revisionsFor(note?.id ?? "")).map((r) => (
                  <View key={r.ts}>
                    <View style={{ flexDirection: "row", alignItems: "center" }}>
                      <PressableScale accessibilityRole="button" accessibilityLabel={`Restore revision from ${new Date(r.ts).toLocaleString()}`} onPress={() => {
                        Alert.alert("Restore revision?", new Date(r.ts).toLocaleString(), [
                          { text: "Cancel", style: "cancel" },
                          { text: "Restore", onPress: () => {
                            const restoredWidgets = r.widgets ?? widgets;
                            setTitle(r.title); replaceWholeBody(r.body); setWidgets(restoredWidgets); scheduleSave({ title: r.title, widgets: restoredWidgets }); setShowHistory(false); success();
                          }},
                        ]);
                      }} style={{ flex: 1, paddingHorizontal: 12, paddingVertical: 11, borderRadius: 10 }}>
                        <Text style={{ color: t.text, fontSize: 13, fontWeight: "600" }}>{r.pinned ? "📌 " : ""}{r.title || "Untitled"}</Text>
                        <Text style={{ color: t.sub, fontSize: 11, marginTop: 2 }}>{new Date(r.ts).toLocaleString()} · {r.body.length} chars</Text>
                      </PressableScale>
                      <Pressable accessibilityRole="button" accessibilityLabel={diffRev?.ts === r.ts ? "Hide revision difference" : "Show revision difference"} accessibilityState={{ expanded: diffRev?.ts === r.ts }} onPress={() => setDiffRev(diffRev?.ts === r.ts ? null : r)} hitSlop={8} style={{ minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" }}>
                        <Ionicons name="git-compare-outline" size={15} color={diffRev?.ts === r.ts ? t.accent : t.sub} />
                      </Pressable>
                      <Pressable accessibilityRole="button" accessibilityLabel={r.pinned ? "Unpin revision" : "Pin revision"} accessibilityState={{ selected: r.pinned }} onPress={() => store.pinRevision(note?.id ?? "", r.ts)} hitSlop={8} style={{ minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" }}>
                        <Ionicons name={r.pinned ? "pin" : "pin-outline"} size={15} color={r.pinned ? t.accent : t.sub} />
                      </Pressable>
                    </View>
                    {diffRev?.ts === r.ts && (
                      <ScrollView style={{ maxHeight: 220, marginHorizontal: 8, marginBottom: 6, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, backgroundColor: t.bg }}>
                        {lineDiff(r.body, body).map((d, di) => (
                          <Text key={di} style={{ fontSize: 11, fontFamily: "Menlo", paddingHorizontal: 8, paddingVertical: 1,
                            color: d.type === "add" ? "#22C55E" : d.type === "del" ? "#EF4444" : t.sub,
                            backgroundColor: d.type === "add" ? "rgba(34,197,94,0.08)" : d.type === "del" ? "rgba(239,68,68,0.08)" : "transparent" }}>
                            {d.type === "add" ? "+ " : d.type === "del" ? "− " : "  "}{d.text}
                          </Text>
                        ))}
                      </ScrollView>
                    )}
                  </View>
                ))}
              </ScrollView>
            </Pressable>
          </Pressable>
        </Modal>

        {/* merge-into-this-note picker */}
        <Modal accessibilityViewIsModal visible={mergePicker} transparent animationType="fade" onRequestClose={() => setMergePicker(false)}>
          <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "center", padding: 32 }} onPress={() => setMergePicker(false)}>
            <Pressable style={{ backgroundColor: t.card, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, padding: 8, maxHeight: "60%" }} onPress={(e) => e.stopPropagation()}>
              <Text style={{ color: t.sub, fontSize: 11, fontWeight: "700", letterSpacing: 1, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 4 }}>MERGE NOTE INTO THIS ONE</Text>
              <ScrollView>
                {store.activeNotes().filter((n) => n.id !== id && !n.deletedAt && !n.fileName && !n.incognito).slice(0, 50).map((n) => (
                  <PressableScale accessibilityRole="button" key={n.id} onPress={() => {
                    Alert.alert("Merge note", `Append "${n.title || "Untitled"}" into this note? Attachments are copied; the source moves to Trash.`, [
                      { text: "Cancel", style: "cancel" },
                      { text: "Merge", onPress: () => { void (async () => {
                        let copied: Awaited<ReturnType<typeof copyAssets>> | undefined;
                        try {
                          copied = await copyAssets(n.files ?? [], (n.images ?? []).filter((uri): uri is string => typeof uri === "string"));
                          if (!store.note(id) || store.note(n.id)?.deletedAt !== null) throw new Error("Note unavailable");
                          const newFiles = [...files, ...copied.files];
                          const newImages = [...images, ...copied.images];
                          const mergedPrefix = `${body.trim()}\n\n---\n\n`;
                          const merged = `${mergedPrefix}${n.body}`;
                          const newMiniImageIndices = [
                            ...miniImageIndices,
                            ...(n.miniImageIndices ?? [])
                              .filter((imageIndex) => imageIndex >= 0 && imageIndex < (n.images ?? []).length)
                              .map((imageIndex) => imageIndex + images.length),
                          ];
                          const mergedTags = [...new Set([...parseTags(tags), ...n.tags])].slice(0, 10).join(", ");
                          setBody(merged); bodyRef.current = merged;
                          rememberSelection(merged.length, merged.length);
                          setTags(mergedTags); setFiles(newFiles); setImages(newImages); imagesRef.current = newImages;
                          setEditorRevision((revision) => revision + 1); setMiniImageIndices(newMiniImageIndices);
                          scheduleSave({ body: merged, tags: parseTags(mergedTags), files: newFiles, images: newImages, inlineImages: [], miniImageIndices: newMiniImageIndices });
                          store.trashNote(n.id); setMergePicker(false); success();
                        } catch {
                          await copied?.cleanup();
                          Alert.alert("Couldn't merge note", "One or more attachments couldn't be copied. No notes were changed.");
                        }
                      })(); } },
                    ]);
                  }} style={{ paddingHorizontal: 12, paddingVertical: 11, borderRadius: 10 }}>
                    <Text style={{ color: t.text, fontSize: 13, fontWeight: "600" }}>{n.title || "Untitled"}</Text>
                    <Text style={{ color: t.sub, fontSize: 11, marginTop: 2 }}>{n.folder || ""} · {n.body.length} chars</Text>
                  </PressableScale>
                ))}
              </ScrollView>
            </Pressable>
          </Pressable>
        </Modal>

        {/* insert template sheet */}
        <Modal accessibilityViewIsModal visible={tplOpen} transparent animationType="fade" onRequestClose={() => setTplOpen(false)}>
          <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "center", padding: 32 }} onPress={() => setTplOpen(false)}>
            <Pressable style={{ backgroundColor: t.card, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, padding: 8, maxHeight: "60%" }} onPress={(e) => e.stopPropagation()}>
              <Text style={{ color: t.sub, fontSize: 11, fontWeight: "700", letterSpacing: 1, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 4 }}>INSERT TEMPLATE</Text>
              <ScrollView>
                {[...TEMPLATES_ED, ...BUILTIN_TEMPLATES.filter((bt) => !TEMPLATES_ED.some((e) => e.name === bt.name)).map((bt) => ({ name: bt.name, icon: bt.icon, body: bt.body })), ...store.prefs.customTemplates.map((ct) => ({ name: ct.name, icon: "star-outline", body: ct.body }))].map((tp) => (
                  <PressableScale accessibilityRole="button" key={tp.name} onPress={() => {
                    setTplOpen(false);
                    const expanded = expandTemplate(tp.body);
                    const next = body ? body.replace(/\s+$/, "\n\n") + expanded : expanded;
                    replaceWholeBody(next); success();
                  }} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 11, borderRadius: 10 }}>
                    <Ionicons name={tp.icon as any} size={16} color={t.accent} />
                    <Text style={{ color: t.text, fontSize: 14, flex: 1 }}>{tp.name}</Text>
                  </PressableScale>
                ))}
              </ScrollView>
            </Pressable>
          </Pressable>
        </Modal>

        {/* note lock modal */}
        <Modal accessibilityViewIsModal visible={lockModal !== null} transparent animationType="fade" onRequestClose={() => setLockModal(null)}>
          <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)", alignItems: "center", justifyContent: "center", padding: 24 }} onPress={() => setLockModal(null)}>
            <Pressable style={{ width: "100%", borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, backgroundColor: t.card, padding: 20 }} onPress={(e) => e.stopPropagation()}>
              <Text style={{ color: t.text, fontSize: 16, fontWeight: "600", marginBottom: 12 }}>
                {lockModal === "unlock" ? "Unlock note" : "Lock note"}
              </Text>
              <TextInput accessibilityLabel="Note PIN" style={{ borderWidth: 1, borderRadius: 10, borderColor: t.border, paddingHorizontal: 12, paddingVertical: 10, color: t.text, fontSize: 16, letterSpacing: 4 }}
                value={lockPin} onChangeText={(v) => setLockPin(v.replace(/[^0-9]/g, "").slice(0, 8))}
                keyboardType="number-pad" secureTextEntry placeholder="PIN (4-8 digits)" placeholderTextColor={t.sub} />
              <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 10, marginTop: 14 }}>
                <Pressable accessibilityRole="button" accessibilityLabel="Cancel lock change" onPress={() => setLockModal(null)} style={{ minHeight: 44, justifyContent: "center", paddingVertical: 8, paddingHorizontal: 14 }}><Text style={{ color: t.sub }}>Cancel</Text></Pressable>
                <Pressable onPress={async () => {
                  if (lockModal === "lock") {
                    if (lockPin.length < 4) { return; }
                    const salt = newPinSalt();
                    store.updateNote(id, { locked: true, pinHash: await hashPasscode(lockPin, salt), pinSalt: salt });
                    setNoteUnlocked(true); setLockModal(null); success();
                  } else {
                    const target = note.pinHash || store.prefs.passcodeHash;
                    const res = await verifyPasscode(lockPin, note.pinSalt || store.prefs.pinSalt, target);
                    if (res.ok) {
                      store.updateNote(id, { locked: false, pinHash: "", pinSalt: "" });
                      setNoteUnlocked(true); setLockModal(null); success();
                    }
                  }
                }} style={{ minHeight: 44, justifyContent: "center", paddingVertical: 8, paddingHorizontal: 14 }}><Text style={{ color: t.accent, fontWeight: "600" }}>Save</Text></Pressable>
              </View>
            </Pressable>
          </Pressable>
        </Modal>

        {/* note outline sheet */}
      <Modal accessibilityViewIsModal visible={outlineOpen} transparent animationType="slide" onRequestClose={() => setOutlineOpen(false)}>
        <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "flex-end" }} onPress={() => setOutlineOpen(false)}>
          <Pressable style={{ backgroundColor: t.bg, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, height: Dimensions.get("window").height * 0.9, maxHeight: Dimensions.get("window").height * 0.9 }} onPress={(e) => e.stopPropagation()}>
            <Text style={{ color: t.sub, fontSize: 11, fontWeight: "700", letterSpacing: 1, marginBottom: 10 }}>OUTLINE</Text>
            <ScrollView>
              {outlineEntries.map((entry) => (
                <Pressable accessibilityRole="button" key={entry.key} onPress={() => {
                  setOutlineOpen(false);
                  rememberSelection(entry.start, entry.start);
                  const offset = projectionOffsetFromSource(editorProjection, entry.start);
                  const editor = inlineInputRefs.current.get("body");
                  editor?.focus();
                  editor?.setSelection(offset, offset);
                }} style={{ minHeight: 44, justifyContent: "center", paddingVertical: 8, paddingLeft: (entry.level - 1) * 14 }}>
                  <Text style={{ color: entry.level <= 2 ? t.text : t.sub, fontSize: entry.level === 1 ? 16 : 14, fontWeight: entry.level <= 2 ? "700" : "500" }}>{entry.title}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {/* voice dictation modal */}
      {/* file options — themed bottom sheet */}
      <Modal accessibilityViewIsModal visible={fileOpts !== null} transparent animationType="fade" onRequestClose={() => setFileOpts(null)}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close file options"
          style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "flex-end" }}
          onPress={() => setFileOpts(null)}
        >
          <Pressable
            accessible={false}
            accessibilityViewIsModal
            style={{ backgroundColor: t.bg, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 32 }}
            onPress={(e) => e.stopPropagation()}
          >
            <Text accessibilityRole="header" style={{ color: t.sub, fontSize: 11, fontWeight: "700", letterSpacing: 1, marginBottom: 10 }} numberOfLines={1}>
              {(fileOpts?.name ?? "FILE").toUpperCase()}
            </Text>
            {fileOpts && (() => {
              const fm = fileOpts;
              const mime = fm.mime ?? "";
              const kind = kindOf(fm.name);
              const isAudio = isAudioKind(mime) || mime.startsWith("audio/") || isAudioKind(kind);
              const isText = isTextKind(kind) || mime.startsWith("text/") || ["application/json","application/xml","application/javascript"].includes(mime);
              const share = async () => { try { if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(fm.path); } catch {} setFileOpts(null); };
              const importFileNote = () => {
                const n = store.createNote({ title: (fm.name ?? "file").replace(/\.[^.]+$/, ""), fileName: fm.name, filePath: fm.path, fileKind: kind, folder: folder ?? undefined });
                setFileOpts(null); router.push(`/note/${n.id}`);
              };
              const importTextNote = async () => {
                try {
                  const txt = await FileSystem.readAsStringAsync(fm.path);
                  const n = store.createNote({ title: (fm.name ?? "note").replace(/\.[^.]+$/, ""), body: txt.slice(0, 200000), folder: folder ?? undefined });
                  setFileOpts(null); router.push(`/note/${n.id}`);
                } catch { setFileOpts(null); }
              };
              const previewText = async () => {
                try {
                  const txt = await FileSystem.readAsStringAsync(fm.path);
                  setFilePreview({ name: fm.name ?? "Preview", text: txt.slice(0, 100000) });
                } catch { /* unreadable */ }
                setFileOpts(null);
              };
              const opts: { icon: string; label: string; danger?: boolean; fn: () => void }[] = [
                ...(isAudio ? [
                  { icon: "play-circle-outline", label: "Preview", fn: () => { router.push(`/voice?note=${id}&uri=${encodeURIComponent(fm.path)}`); setFileOpts(null); } },
                  { icon: "musical-notes-outline", label: "Open player", fn: () => { router.push(`/voice?uri=${encodeURIComponent(fm.path)}`); setFileOpts(null); } },
                ] : isText ? [
                  { icon: "eye-outline", label: "Preview", fn: () => { void previewText(); } },
                  { icon: "document-text-outline", label: "Import as Textual Note", fn: () => { void importTextNote(); } },
                ] : []),
                { icon: "create-outline", label: "Rename", fn: () => { setRenamingFile(fm); setRenameValue(fm.name); setRenameError(""); setFileOpts(null); } },
                { icon: "share-outline", label: "Share", fn: () => { void share(); } },
                { icon: "document-outline", label: "Import as File Note", fn: importFileNote },
                { icon: "trash-outline", label: "Remove from note", danger: true, fn: () => { removeFile(fm.id); setFileOpts(null); } },
              ];
              return opts.map((a) => (
                <Pressable
                  key={a.label}
                  accessibilityRole="button"
                  accessibilityLabel={a.label}
                  onPress={a.fn}
                  style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 13 }}
                >
                  <Ionicons name={a.icon as any} size={19} color={a.danger ? t.danger : t.accent} />
                  <Text style={{ color: a.danger ? t.danger : t.text, fontSize: 15, flex: 1 }}>{a.label}</Text>
                  <Ionicons name="chevron-forward" size={15} color={t.sub} />
                </Pressable>
              ));
            })()}
          </Pressable>
        </Pressable>
      </Modal>

      <Modal accessibilityViewIsModal visible={renamingFile !== null} transparent animationType="fade" onRequestClose={() => setRenamingFile(null)}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close rename attachment dialog"
          style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.48)", alignItems: "center", justifyContent: "center", padding: 24 }}
          onPress={() => setRenamingFile(null)}
        >
          <Pressable
            accessible={false}
            accessibilityViewIsModal
            onPress={(e) => e.stopPropagation()}
            style={{ width: "100%", maxWidth: 420, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, backgroundColor: t.card, padding: 20 }}
          >
            <Text accessibilityRole="header" style={{ color: t.text, fontSize: 17, fontWeight: "700", marginBottom: 14 }}>Rename attachment</Text>
            <TextInput
              accessibilityLabel="Attachment name"
              autoCapitalize="sentences"
              autoCorrect={false}
              value={renameValue}
              onChangeText={(value) => { setRenameValue(value); setRenameError(""); }}
              onSubmitEditing={() => saveFileRename()}
              returnKeyType="done"
              selectTextOnFocus
              style={{ minHeight: 48, color: t.text, backgroundColor: t.sidebar, borderRadius: 10, paddingHorizontal: 12, fontSize: 15 }}
            />
            {!!renameError && <Text style={{ color: t.danger, fontSize: 12, marginTop: 8 }}>{renameError}</Text>}
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 12, marginTop: 16 }}>
              <Pressable accessibilityRole="button" accessibilityLabel="Cancel renaming attachment" onPress={() => setRenamingFile(null)} style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 10 }}>
                <Text style={{ color: t.sub, fontWeight: "600" }}>Cancel</Text>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Save attachment name" onPress={() => saveFileRename()} style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 10 }}>
                <Text style={{ color: t.accent, fontWeight: "700" }}>Save</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* text file preview */}
      <Modal accessibilityViewIsModal visible={filePreview != null} transparent animationType="fade" onRequestClose={() => setFilePreview(null)}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close file preview"
          style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center", padding: 24 }}
          onPress={() => setFilePreview(null)}
        >
          <Pressable accessible={false} accessibilityViewIsModal style={{ width: "100%", maxWidth: 480, maxHeight: "80%", backgroundColor: t.bg, borderRadius: 16, padding: 16 }} onPress={(e) => e.stopPropagation()}>
            <Text accessibilityRole="header" style={{ color: t.text, fontSize: 15, fontWeight: "700", marginBottom: 10 }} numberOfLines={1}>{filePreview?.name}</Text>
            <ScrollView style={{ maxHeight: 420 }}>
              <Text style={{ color: t.text, fontSize: 13, fontFamily: "Menlo", lineHeight: 19 }}>{filePreview?.text}</Text>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {/* inline audio preview */}
      <Modal accessibilityViewIsModal visible={audioPreview != null} transparent animationType="slide" onRequestClose={() => setAudioPreview(null)}>
        <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: headerInset + 10, paddingHorizontal: 20, paddingBottom: 30 }}>
          <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 16 }}>
            <Pressable accessibilityRole="button" accessibilityLabel="Close audio preview" onPress={() => setAudioPreview(null)} hitSlop={8} style={{ minWidth: 34, minHeight: 32, alignItems: "center", justifyContent: "center" }}>
              <Ionicons name="chevron-down" size={22} color={t.text} />
            </Pressable>
            <Text style={{ color: t.text, fontSize: 15, fontWeight: "700", flex: 1 }} numberOfLines={1}>{audioPreview?.name}</Text>
          </View>
          {audioPreview && <AudioNotePlayer uri={audioPreview.uri} name={audioPreview.name} />}
        </View>
      </Modal>

      <Modal accessibilityViewIsModal visible={widgetDraft != null} transparent animationType="slide" onRequestClose={() => setWidgetDraft(null)}>
        <Pressable style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.5)" }} onPress={() => setWidgetDraft(null)}>
          <Pressable
            accessible={false}
            accessibilityViewIsModal
            onPress={(e) => e.stopPropagation()}
            style={{ height: Dimensions.get("window").height * 0.9, maxHeight: Dimensions.get("window").height * 0.9, backgroundColor: t.card, borderTopLeftRadius: 22, borderTopRightRadius: 22, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, padding: 18, paddingBottom: 28 }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 14 }}>
              <Text style={{ flex: 1, color: t.text, fontSize: 17, fontWeight: "700" }}>
                Edit {widgetDraft?.type === "tasks" ? "task list" : widgetDraft?.type ?? "widget"}
              </Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Close widget editor" onPress={() => setWidgetDraft(null)} hitSlop={8}>
                <Ionicons name="close" size={22} color={t.sub} />
              </Pressable>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12 }}>
              {widgetDraft?.type === "date" && (
                <View>
                  <Text style={{ color: t.sub, fontSize: 13, marginBottom: 8 }}>Date display format</Text>
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    {(["long", "short", "iso"] as const).map((format) => (
                      <Pressable
                        key={format}
                        accessibilityRole="button"
                        accessibilityState={{ selected: (widgetDraft.format ?? "long") === format }}
                        onPress={() => setWidgetDraft({ ...widgetDraft, format })}
                        style={{ borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: (widgetDraft.format ?? "long") === format ? t.accent + "22" : t.sidebar }}
                      >
                        <Text style={{ color: (widgetDraft.format ?? "long") === format ? t.accent : t.text, fontSize: 13, fontWeight: "600" }}>
                          {format === "long" ? "Long" : format === "short" ? "Short" : "ISO"}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              )}
              {widgetDraft?.type === "tasks" && (
                <View style={{ gap: 8 }}>
                  {widgetDraft.items.map((task) => (
                    <View key={task.id} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <Pressable
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: task.done }}
                        accessibilityLabel={`Mark task ${task.text || "untitled"}`}
                        onPress={() => setWidgetDraft((current) => current?.type === "tasks"
                          ? { ...current, items: current.items.map((item) => item.id === task.id ? { ...item, done: !item.done } : item) }
                          : current)}
                      >
                        <Ionicons name={task.done ? "checkbox" : "square-outline"} size={20} color={task.done ? t.accent : t.sub} />
                      </Pressable>
                      <TextInput
                        accessibilityLabel="Task text"
                        value={task.text}
                        onChangeText={(text) => setWidgetDraft((current) => current?.type === "tasks"
                          ? { ...current, items: current.items.map((item) => item.id === task.id ? { ...item, text } : item) }
                          : current)}
                        placeholder="Task"
                        placeholderTextColor={t.sub}
                        style={{ flex: 1, color: t.text, backgroundColor: t.sidebar, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, fontSize: 14 }}
                      />
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Remove task"
                        onPress={() => setWidgetDraft((current) => current?.type === "tasks"
                          ? { ...current, items: current.items.filter((item) => item.id !== task.id) }
                          : current)}
                        hitSlop={6}
                      >
                        <Ionicons name="trash-outline" size={18} color={t.danger} />
                      </Pressable>
                    </View>
                  ))}
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setWidgetDraft((current) => current?.type === "tasks"
                      ? { ...current, items: [...current.items, { id: uid(), text: "", done: false }] }
                      : current)}
                    style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 6 }}
                  >
                    <Ionicons name="add" size={17} color={t.accent} />
                    <Text style={{ color: t.accent, fontSize: 13, fontWeight: "600" }}>Add task</Text>
                  </Pressable>
                </View>
              )}
              {widgetDraft?.type === "link" && (
                <TextInput
                  accessibilityLabel="Widget URL"
                  value={widgetDraft.url}
                  onChangeText={(url) => setWidgetDraft({ ...widgetDraft, url })}
                  placeholder="https://example.com"
                  placeholderTextColor={t.sub}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                  style={{ color: t.text, backgroundColor: t.sidebar, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 }}
                />
              )}
              {widgetDraft?.type === "code" && (
                <>
                  <TextInput
                    accessibilityLabel="Code language"
                    value={widgetDraft.lang}
                    onChangeText={(lang) => setWidgetDraft({ ...widgetDraft, lang })}
                    placeholder="Language (optional)"
                    placeholderTextColor={t.sub}
                    autoCapitalize="none"
                    style={{ color: t.text, backgroundColor: t.sidebar, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 }}
                  />
                  <TextInput
                    accessibilityLabel="Code widget content"
                    value={widgetDraft.code}
                    onChangeText={(code) => setWidgetDraft({ ...widgetDraft, code })}
                    placeholder="Enter code"
                    placeholderTextColor={t.sub}
                    multiline
                    textAlignVertical="top"
                    style={{ minHeight: 150, color: t.text, backgroundColor: t.sidebar, borderRadius: 10, padding: 12, fontSize: 13, fontFamily: "Menlo" }}
                  />
                </>
              )}
            </ScrollView>
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 10, marginTop: 16 }}>
              <Pressable accessibilityRole="button" onPress={() => setWidgetDraft(null)} style={{ paddingHorizontal: 14, paddingVertical: 9, borderRadius: 12, backgroundColor: t.sidebar }}>
                <Text style={{ color: t.text, fontSize: 13, fontWeight: "600" }}>Cancel</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={saveWidgetDraft} style={{ paddingHorizontal: 16, paddingVertical: 9, borderRadius: 12, backgroundColor: t.accent }}>
                <Text style={{ color: "#fff", fontSize: 13, fontWeight: "700" }}>Save</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal accessibilityViewIsModal visible={dictationOpen} transparent animationType="fade" onRequestClose={() => { setDictationOpen(false); speechToText.stopListening(); }}>
        <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)", alignItems: "center", justifyContent: "center", padding: 24 }} onPress={() => { setDictationOpen(false); speechToText.stopListening(); }}>
          <Pressable style={{ width: "100%", borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, backgroundColor: t.card, padding: 20 }} onPress={(e) => e.stopPropagation()}>
            <Text style={{ color: t.text, fontSize: 16, fontWeight: "600", marginBottom: 12 }}>Voice Dictation</Text>
            {!speechToText.isAvailable && <Text style={{ color: t.sub, fontSize: 13, marginBottom: 12 }}>Speech recognition not available on this device</Text>}
            <View style={{ minHeight: 80, backgroundColor: t.sidebar, borderRadius: 8, padding: 12, marginBottom: 12 }}>
              <Text style={{ color: t.text, fontSize: 14 }}>
                {speechToText.transcript || (speechToText.isListening ? "Listening..." : "Tap microphone to start")}
              </Text>
            </View>
            {speechToText.error && <Text style={{ color: t.danger, fontSize: 12, marginBottom: 8 }}>{speechToText.error}</Text>}
            <View style={{ flexDirection: "row", justifyContent: "center", gap: 12, marginBottom: 14 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={speechToText.isListening ? "Stop dictation" : "Start dictation"}
                onPress={async () => {
                  if (speechToText.isListening) {
                    speechToText.stopListening();
                  } else {
                    await speechToText.startListening();
                  }
                }}
                hitSlop={8}
                style={{ padding: 12, borderRadius: 24, backgroundColor: speechToText.isListening ? t.danger : t.accent }}
              >
                <Ionicons name={speechToText.isListening ? "stop" : "mic"} size={24} color="#fff" />
              </Pressable>
            </View>
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 10 }}>
              <Pressable accessibilityRole="button" accessibilityLabel="Cancel dictation" onPress={() => { setDictationOpen(false); speechToText.stopListening(); }} style={{ minHeight: 44, justifyContent: "center", paddingVertical: 8, paddingHorizontal: 14 }}><Text style={{ color: t.sub }}>Cancel</Text></Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Insert transcribed text"
                onPress={() => {
                  if (speechToText.transcript) {
                    const { start, end } = selectionRef.current;
                    updateInlineText(start, end, speechToText.transcript);
                    speechToText.resetTranscript();
                  }
                  setDictationOpen(false);
                  speechToText.stopListening();
                }}
                style={{ minHeight: 44, justifyContent: "center", paddingVertical: 8, paddingHorizontal: 14 }}
              >
                <Text style={{ color: t.accent, fontWeight: "600" }}>Insert</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* fullscreen image viewer */}
      <Modal accessibilityViewIsModal visible={viewerImg !== null} transparent animationType="fade" onRequestClose={closeImageViewer}>
        <Pressable style={{ flex: 1, backgroundColor: t.dark ? "#000000" : "#FFFFFF" }} onPress={closeImageViewer}>
          <FlatList
            horizontal pagingEnabled showsHorizontalScrollIndicator={false}
            scrollEnabled={!viewerZoomed}
            data={images} keyExtractor={(u, i) => i + u.slice(0, 24)}
            initialScrollIndex={viewerIdx}
            getItemLayout={(_, i) => ({ length: Dimensions.get("window").width, offset: Dimensions.get("window").width * i, index: i })}
            onMomentumScrollEnd={(e) => { const i = Math.round(e.nativeEvent.contentOffset.x / Dimensions.get("window").width); setViewerIdx(i); imageLastTap.current = 0; resetViewerZoom(); }}
            renderItem={({ item, index }) => (
              <Pressable
                style={{ width: Dimensions.get("window").width, height: "100%", alignItems: "center", justifyContent: "center" }}
                onPress={(e) => {
                  e.stopPropagation();
                  const now = Date.now();
                  if (now - imageLastTap.current < 300) updateViewerZoom(viewerZoom.current > 1 ? 1 : 2);
                  imageLastTap.current = now;
                }}
                onTouchStart={(e) => {
                  const touches = e.nativeEvent.touches;
                  if (touches.length >= 2) {
                    const [a, b] = touches;
                    viewerPinchStart.current = {
                      distance: Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY),
                      scale: viewerZoom.current,
                    };
                    viewerPanStart.current = null;
                  } else if (touches.length === 1 && viewerZoom.current > 1) {
                    viewerPanStart.current = { pageX: touches[0].pageX, pageY: touches[0].pageY, ...viewerPan.current };
                  }
                }}
                onTouchMove={(e) => {
                  const touches = e.nativeEvent.touches;
                  if (touches.length >= 2) {
                    const [a, b] = touches;
                    const distance = Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY);
                    if (viewerPinchStart.current.distance > 0) {
                      updateViewerZoom(viewerPinchStart.current.scale * distance / viewerPinchStart.current.distance);
                    }
                  } else if (touches.length === 1 && viewerZoom.current > 1 && viewerPanStart.current) {
                    panViewerImage(
                      viewerPanStart.current.x + touches[0].pageX - viewerPanStart.current.pageX,
                      viewerPanStart.current.y + touches[0].pageY - viewerPanStart.current.pageY,
                    );
                  }
                }}
                onTouchEnd={(e) => {
                  const touches = e.nativeEvent.touches;
                  if (touches.length < 2) viewerPinchStart.current.distance = 0;
                  if (touches.length === 1 && viewerZoom.current > 1) {
                    viewerPanStart.current = { pageX: touches[0].pageX, pageY: touches[0].pageY, ...viewerPan.current };
                  } else if (touches.length === 0) {
                    viewerPanStart.current = null;
                  }
                }}
              >
                <Animated.Image
                  accessibilityLabel={`Photo ${index + 1} of ${images.length}`}
                  accessibilityHint="Pinch to zoom, double-tap to zoom, and drag to pan when enlarged."
                  source={{ uri: item }}
                  style={{ width: "92%", height: "72%", transform: [{ translateX: viewerTranslateX }, { translateY: viewerTranslateY }, { scale: viewerScale }] }}
                  resizeMode="contain"
                />
              </Pressable>
            )}
          />
          <View style={{ position: "absolute", top: 48, left: 16, flexDirection: "row", alignItems: "center", gap: 4, padding: 4, backgroundColor: "rgba(0,0,0,0.58)", borderRadius: 22 }}>
            <Pressable accessibilityRole="button" accessibilityLabel="Zoom out" accessibilityState={{ disabled: !viewerZoomed }} disabled={!viewerZoomed} onPress={(e) => { e.stopPropagation(); updateViewerZoom(viewerZoom.current - 0.5); }} style={{ width: 40, height: 40, alignItems: "center", justifyContent: "center", opacity: viewerZoomed ? 1 : 0.5 }}>
              <Ionicons name="remove" size={20} color="#fff" />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Reset image zoom" accessibilityState={{ disabled: !viewerZoomed }} disabled={!viewerZoomed} onPress={(e) => { e.stopPropagation(); resetViewerZoom(); }} style={{ width: 40, height: 40, alignItems: "center", justifyContent: "center", opacity: viewerZoomed ? 1 : 0.5 }}>
              <Ionicons name="scan-outline" size={18} color="#fff" />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Zoom in" onPress={(e) => { e.stopPropagation(); updateViewerZoom(viewerZoom.current + 0.5); }} style={{ width: 40, height: 40, alignItems: "center", justifyContent: "center" }}>
              <Ionicons name="add" size={20} color="#fff" />
            </Pressable>
          </View>
          <Text style={{ position: "absolute", bottom: 30, alignSelf: "center", color: "#fff", fontSize: 12, backgroundColor: "rgba(0,0,0,0.5)", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 }}>{viewerIdx + 1} / {images.length}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Photo actions" accessibilityState={{ expanded: viewerMenu }} onPress={(e) => { e.stopPropagation(); setViewerMenu((v) => !v); }} style={{ position: "absolute", top: 48, right: 16, minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.55)", borderRadius: 20 }} hitSlop={8}>
            <Ionicons name="ellipsis-vertical" size={20} color="#fff" />
          </Pressable>
          {viewerMenu && (
            <View style={{ position: "absolute", top: 90, right: 16, backgroundColor: "rgba(30,30,30,0.95)", borderRadius: 12, padding: 6, minWidth: 160 }}>
              <PressableScale onPress={() => { setViewerMenu(false); const uri = images[viewerIdx]; if (uri) shareImage(uri); }} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 11, borderRadius: 8 }}>
                <Ionicons name="share-outline" size={16} color="#E2E8F0" />
                <Text style={{ color: "#E2E8F0", fontSize: 14 }}>Share photo</Text>
              </PressableScale>
              <PressableScale onPress={() => { setViewerMenu(false); const uri = images[viewerIdx]; if (uri?.startsWith("data:")) Clipboard.setStringAsync(uri).catch(() => {}); }} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 11, borderRadius: 8 }}>
                <Ionicons name="copy-outline" size={16} color="#E2E8F0" />
                <Text style={{ color: "#E2E8F0", fontSize: 14 }}>Copy image</Text>
              </PressableScale>
              <PressableScale onPress={() => { setViewerMenu(false); removeImage(viewerIdx); closeImageViewer(); }} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 11, borderRadius: 8 }}>
                <Ionicons name="trash-outline" size={16} color="#F87171" />
                <Text style={{ color: "#F87171", fontSize: 14 }}>Delete photo</Text>
              </PressableScale>
            </View>
          )}
        </Pressable>
      </Modal>

      {/* side options panel */}
      <Modal accessibilityViewIsModal visible={menuOpen} transparent animationType="fade" onRequestClose={closeMenu}>
        <View style={{ flex: 1, flexDirection: "row", justifyContent: "flex-end" }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close note options" style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.48)" }]} onPress={closeMenu} />
          <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={[styles.sideOptionsPanel, { backgroundColor: t.bg, borderColor: t.border, paddingTop: headerInset + 12 }]}>
            <View style={styles.sheetHeader}>
              <View style={{ flex: 1 }}>
                <Text accessibilityRole="header" style={{ color: t.text, fontSize: 20, fontWeight: "700" }}>Note options</Text>
                <Text style={{ color: t.sub, fontSize: 12, marginTop: 3 }} numberOfLines={1}>{title || "Untitled"}</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Close note options" onPress={closeMenu} style={[styles.sheetClose, { backgroundColor: t.sidebar }]}>
                <Ionicons name="close" size={20} color={t.text} />
              </Pressable>
            </View>
            <View style={[styles.actionSearch, { backgroundColor: t.sidebar, borderColor: t.border }]}>
              <Ionicons name="search-outline" size={17} color={t.sub} />
              <TextInput
                accessibilityLabel="Search note actions"
                value={menuQuery}
                onChangeText={setMenuQuery}
                placeholder="Search actions"
                placeholderTextColor={t.sub}
                returnKeyType="search"
                style={{ flex: 1, color: t.text, fontSize: 14, paddingVertical: 8 }}
              />
              {!!menuQuery && (
                <Pressable accessibilityRole="button" accessibilityLabel="Clear action search" onPress={() => setMenuQuery("")} hitSlop={8}>
                  <Ionicons name="close-circle" size={18} color={t.sub} />
                </Pressable>
              )}
            </View>
            <ScrollView key={menuOpen ? "actions-open" : "actions-closed"} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 26 }}>
              {menuGroups.map((group) => {
                const actions = visibleMenuItems.filter((item) => item.group === group);
                if (!actions.length) return null;
                return (
                  <View key={group} style={{ marginTop: 10 }}>
                    <Text style={[styles.actionGroupLabel, { color: t.sub }]}>{group.toUpperCase()}</Text>
                    {actions.map((action) => {
                      const tint = action.danger ? t.danger : action.selected ? t.accent : t.text;
                      return (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityState={{ selected: !!action.selected }}
                          key={action.label}
                          onPress={() => { closeMenu(); action.onPress(); }}
                          style={({ pressed }) => [styles.actionRow, { backgroundColor: pressed ? t.sidebar : "transparent" }]}
                        >
                          <View style={[styles.actionIcon, { backgroundColor: action.danger ? t.danger + "14" : action.selected ? t.accent + "16" : t.sidebar }]}>
                            <Ionicons name={action.icon as any} size={18} color={tint} />
                          </View>
                          <Text style={{ color: tint, fontSize: 14, fontWeight: action.selected ? "600" : "500", flex: 1 }}>{action.label}</Text>
                          {action.selected && <Ionicons name="checkmark" size={17} color={t.accent} />}
                        </Pressable>
                      );
                    })}
                  </View>
                );
              })}
              {visibleMenuItems.length === 0 && (
                <View style={{ alignItems: "center", paddingVertical: 36 }}>
                  <Ionicons name="search-outline" size={24} color={t.sub} />
                  <Text style={{ color: t.sub, fontSize: 13, marginTop: 10 }}>No actions found</Text>
                </View>
              )}
            </ScrollView>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      {/* note widgets sheet */}
      <Modal accessibilityViewIsModal visible={widgetsOpen} transparent animationType="slide" onRequestClose={() => setWidgetsOpen(false)}>
        <View style={{ flex: 1, justifyContent: "flex-end" }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close widgets panel" style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.48)" }]} onPress={() => setWidgetsOpen(false)} />
          <View style={[styles.insertSheet, { backgroundColor: t.bg, borderColor: t.border, height: Dimensions.get("window").height * 0.9, maxHeight: Dimensions.get("window").height * 0.9 }]}>
            <View style={[styles.sheetHandle, { backgroundColor: t.sub + "66" }]} />
            <View style={styles.sheetHeader}>
              <View style={{ flex: 1 }}>
                <Text accessibilityRole="header" style={{ color: t.text, fontSize: 20, fontWeight: "700" }}>Widgets</Text>
                <Text style={{ color: t.sub, fontSize: 12, marginTop: 3 }}>Widgets stay separate from note text</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Close widgets panel" onPress={() => setWidgetsOpen(false)} style={[styles.sheetClose, { backgroundColor: t.sidebar }]}>
                <Ionicons name="close" size={20} color={t.text} />
              </Pressable>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}>
              <Text style={[styles.actionGroupLabel, { color: t.sub, marginTop: 8 }]}>ADD WIDGET</Text>
              <View style={styles.insertGrid}>
                {([
                  { type: "date", icon: "calendar-outline", label: "Date" },
                  { type: "tasks", icon: "checkbox-outline", label: "Tasks" },
                  { type: "code", icon: "code-slash-outline", label: "Code" },
                  { type: "link", icon: "link-outline", label: "Link" },
                ] as const).map((item) => (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Add ${item.label.toLowerCase()} widget`}
                    key={item.type}
                    onPress={() => { setWidgetsOpen(false); addWidget(item.type); }}
                    style={({ pressed }) => [styles.insertOption, { backgroundColor: pressed ? t.accent + "18" : t.card, borderColor: t.border }]}
                  >
                    <Ionicons name={item.icon} size={20} color={t.accent} />
                    <Text style={{ color: t.text, fontSize: 13, fontWeight: "600" }}>{item.label}</Text>
                  </Pressable>
                ))}
              </View>
              <Text style={[styles.actionGroupLabel, { color: t.sub, marginTop: 22 }]}>ON THIS NOTE</Text>
              {widgets.length === 0 ? (
                <Text style={{ color: t.sub, fontSize: 13, paddingVertical: 16 }}>No widgets yet. Add one above.</Text>
              ) : widgets.map((widget) => (
                <View key={widget.id} style={{ marginBottom: 14 }}>
                  <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 16, paddingBottom: 4 }}>
                    <Pressable accessibilityRole="button" accessibilityLabel={`Edit ${widget.type} widget`} onPress={() => editWidget(widget)} hitSlop={6} style={{ paddingVertical: 4 }}>
                      <Text style={{ color: t.accent, fontSize: 12, fontWeight: "600" }}>Edit</Text>
                    </Pressable>
                    <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${widget.type} widget`} onPress={() => confirmDeleteWidget(widget.id)} hitSlop={6} style={{ paddingVertical: 4 }}>
                      <Text style={{ color: t.danger, fontSize: 12, fontWeight: "600" }}>Remove</Text>
                    </Pressable>
                  </View>
                  {widget.type === "date" ? <DateCard t={t} format={widget.format} /> :
                    widget.type === "tasks" ? <TaskCard
                      items={widget.items}
                      t={t}
                      onToggle={(taskId) => toggleWidgetTask(widget.id, taskId)}
                      onAdd={() => editWidget({ ...widget, items: [...widget.items, { id: uid(), text: "", done: false }] })}
                    /> :
                    widget.type === "link" ? <LinkCard url={widget.url} t={t} /> :
                    <CodeCard code={widget.code} lang={widget.lang} t={t} />}
                </View>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* file-only attachments sheet */}
      <Modal accessibilityViewIsModal visible={attachmentsOpen} transparent animationType="slide" onRequestClose={() => setAttachmentsOpen(false)}>
        <View style={{ flex: 1, justifyContent: "flex-end" }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close attachments panel" style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.48)" }]} onPress={() => setAttachmentsOpen(false)} />
          <View style={[styles.insertSheet, { backgroundColor: t.bg, borderColor: t.border, height: Dimensions.get("window").height * 0.9, maxHeight: Dimensions.get("window").height * 0.9 }]}>
            <View style={[styles.sheetHandle, { backgroundColor: t.sub + "66" }]} />
            <View style={styles.sheetHeader}>
              <View style={{ flex: 1 }}>
                <Text accessibilityRole="header" style={{ color: t.text, fontSize: 20, fontWeight: "700" }}>Attachments</Text>
                <Text style={{ color: t.sub, fontSize: 12, marginTop: 3 }}>Files attached to this note</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Close attachments panel" onPress={() => setAttachmentsOpen(false)} style={[styles.sheetClose, { backgroundColor: t.sidebar }]}>
                <Ionicons name="close" size={20} color={t.text} />
              </Pressable>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}>
              <Pressable accessibilityRole="button" accessibilityLabel="Attach files" onPress={() => { setAttachmentsOpen(false); void attachFile(); }} style={[styles.insertOption, { width: "100%", backgroundColor: t.card, borderColor: t.border, marginBottom: 18 }]}>
                <Ionicons name="folder-open-outline" size={20} color={t.accent} />
                <Text style={{ color: t.text, fontSize: 13, fontWeight: "600" }}>Add files</Text>
              </Pressable>
              <Text style={[styles.actionGroupLabel, { color: t.sub }]}>FILES ({files.length})</Text>
              {files.length === 0 ? (
                <Text style={{ color: t.sub, fontSize: 13, paddingVertical: 16 }}>No files attached yet.</Text>
              ) : (
                <View style={{ gap: 6 }}>
                  {files.map((file) => (
                    <View key={file.id} style={[styles.fileRow, { backgroundColor: t.sidebar, borderColor: t.border }]}>
                      <Ionicons name="document-outline" size={16} color={t.accent} />
                      <Text style={{ color: t.text, fontSize: 13, flex: 1 }} numberOfLines={1}>{file.name}</Text>
                      {isAudioKind(file.mime ?? kindOf(file.name)) && <FileAudioPlay uri={file.path} t={t} />}
                      <Pressable accessibilityRole="button" accessibilityLabel={`Options for ${file.name}`} onPress={() => setFileOpts(file)} hitSlop={6} style={styles.mdBtn}>
                        <Ionicons name="ellipsis-horizontal" size={16} color={t.sub} />
                      </Pressable>
                    </View>
                  ))}
                </View>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Photo library sheet */}
      <Modal accessibilityViewIsModal visible={imagesOpen} transparent animationType="slide" onRequestClose={() => setImagesOpen(false)}>
        <View style={{ flex: 1, justifyContent: "flex-end" }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close images panel" style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.5)" }]} onPress={() => setImagesOpen(false)} />
          <View style={[styles.insertSheet, { backgroundColor: t.bg, borderColor: t.border, height: Dimensions.get("window").height * 0.86, maxHeight: Dimensions.get("window").height * 0.9 }]}>
            <View style={[styles.sheetHandle, { backgroundColor: t.sub + "66" }]} />
            <View style={styles.sheetHeader}>
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={[styles.sheetEyebrow, { color: t.accent }]}>NOTE LIBRARY</Text>
                <Text accessibilityRole="header" style={{ color: t.text, fontSize: 21, fontWeight: "800", letterSpacing: -0.35 }}>Images</Text>
                <Text style={{ color: t.sub, fontSize: 12 }}>{images.length} photo{images.length === 1 ? "" : "s"} saved with this note</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Close images panel" onPress={() => setImagesOpen(false)} style={[styles.sheetClose, { backgroundColor: t.sidebar }]}>
                <Ionicons name="close" size={20} color={t.text} />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 28 }} keyboardShouldPersistTaps="handled">
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel="Add photos"
                onPress={() => { setImagesOpen(false); void pickImages(); }}
                style={[styles.imageAddCard, { backgroundColor: t.accent + "12", borderColor: t.accent + "55" }]}
              >
                <View style={[styles.imageAddIcon, { backgroundColor: t.accent + "20" }]}>
                  <Ionicons name="add" size={22} color={t.accent} />
                </View>
                <View style={{ flex: 1, gap: 3 }}>
                  <Text style={{ color: t.text, fontSize: 14, fontWeight: "700" }}>Add to this collection</Text>
                  <Text style={{ color: t.sub, fontSize: 11 }}>Choose photos from your library</Text>
                </View>
                <Ionicons name="arrow-forward" size={17} color={t.accent} />
                </PressableScale>
              {images.length === 0 ? (
                <View style={[styles.imageEmpty, { backgroundColor: t.card, borderColor: t.border }]}>
                  <View style={[styles.imageEmptyIcon, { backgroundColor: t.sidebar }]}>
                    <Ionicons name="images-outline" size={25} color={t.sub} />
                  </View>
                  <Text style={{ color: t.text, fontSize: 15, fontWeight: "700" }}>A little more visual</Text>
                  <Text style={{ color: t.sub, fontSize: 12, lineHeight: 18, textAlign: "center", maxWidth: 260 }}>
                    Add reference photos, snapshots or inspiration. They will stay attached to this note.
                  </Text>
                </View>
              ) : (
                <>
                  <View style={styles.imageLibraryHeading}>
                    <Text style={[styles.actionGroupLabel, { color: t.sub }]}>YOUR PHOTOS</Text>
                    <Text style={{ color: t.sub, fontSize: 10, fontVariant: ["tabular-nums"] }}>{images.length} ITEMS</Text>
                  </View>
                  <View style={styles.imageGrid}>
                    {images.map((uri, index) => (
                      <View key={`${uri}-${index}`} style={[styles.imageCard, { backgroundColor: t.card, borderColor: t.border }]}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Preview photo ${index + 1} of ${images.length}`}
                          onPress={() => { setViewerIdx(index); setViewerImg(uri); }}
                          style={styles.imageCardPreview}
                        >
                          <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                          <View style={[styles.imageNumber, { backgroundColor: "rgba(15,23,42,0.72)" }]}>
                            <Text style={styles.imageNumberText}>{String(index + 1).padStart(2, "0")}</Text>
                          </View>
                          <View style={styles.imagePreviewHint}>
                            <Ionicons name="expand-outline" size={13} color="#FFFFFF" />
                          </View>
                        </Pressable>
                        <View style={styles.imageCardFooter}>
                          <View style={{ flex: 1, gap: 2 }}>
                            <Text numberOfLines={1} style={{ color: t.text, fontSize: 12, fontWeight: "700" }}>Photo {index + 1}</Text>
                            <Text style={{ color: t.sub, fontSize: 10 }}>Tap to preview</Text>
                          </View>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Remove photo ${index + 1}`}
                            hitSlop={7}
                            onPress={() => removeImage(index)}
                            style={[styles.imageDelete, { backgroundColor: t.sidebar }]}
                          >
                            <Ionicons name="trash-outline" size={14} color={t.danger} />
                          </Pressable>
                        </View>
                      </View>
                    ))}
                  </View>
                </>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Voice memo studio */}
      <Modal
        accessibilityViewIsModal
        visible={recordingOpen || recording}
        transparent
        animationType="slide"
        onRequestClose={() => { if (!recording && !recordingBusy) setRecordingOpen(false); }}
      >
        <View style={{ flex: 1, justifyContent: "flex-end" }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close voice memo panel"
            disabled={recording || recordingBusy}
            style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.52)" }]}
            onPress={() => setRecordingOpen(false)}
          />
          <View style={[styles.recordingSheet, { backgroundColor: t.bg, borderColor: t.border, height: Math.min(Dimensions.get("window").height * 0.78, 620) }]}>
            <View style={[styles.sheetHandle, { backgroundColor: t.sub + "66" }]} />
            <View style={styles.sheetHeader}>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={[styles.sheetEyebrow, { color: recording ? t.danger : t.accent }]}>VOICE CAPTURE</Text>
                <Text accessibilityRole="header" style={{ color: t.text, fontSize: 21, fontWeight: "800", letterSpacing: -0.35 }}>Voice memo</Text>
                <Text style={{ color: t.sub, fontSize: 12 }}>
                  {recording ? "A new thought is being captured" : "Save a moment directly to this note"}
                </Text>
              </View>
              {!recording && !recordingBusy && (
                <Pressable accessibilityRole="button" accessibilityLabel="Close voice memo panel" onPress={() => setRecordingOpen(false)} style={[styles.sheetClose, { backgroundColor: t.sidebar }]}>
                  <Ionicons name="close" size={20} color={t.text} />
                </Pressable>
              )}
            </View>

            <View style={styles.recordingHero}>
              <View style={[styles.recordingHalo, { borderColor: (recording ? t.danger : t.accent) + "35" }]}>
                <View style={[styles.recordingOrb, { backgroundColor: (recording ? t.danger : t.accent) + "16" }]}>
                  <View style={[styles.recordingOrbInner, { backgroundColor: recording ? t.danger : t.accent }]}>
                    <Ionicons name={recording ? "radio-button-on" : "mic"} size={27} color="#FFFFFF" />
                  </View>
                </View>
              </View>
              <Text style={[styles.recordingHeadline, { color: t.text }]}>
                {recording ? (recPaused ? "Take a breath" : "We're listening") : "A thought worth keeping"}
              </Text>
              <Text style={[styles.recordingSubhead, { color: t.sub }]}>
                {recording
                  ? (recPaused ? "Your memo is safely paused." : "Speak naturally. Your recording stays attached to this note.")
                  : "Capture a quick idea, reflection or reminder without leaving your writing."}
              </Text>
            </View>

            {!recording ? (
              <View style={styles.recordingIdleActions}>
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel="Start voice memo recording"
                  disabled={recordingBusy}
                  onPress={() => { void toggleRecording(); }}
                  style={[styles.recordStartButton, { backgroundColor: t.accent, opacity: recordingBusy ? 0.72 : 1 }]}
                >
                  {recordingBusy
                    ? <ActivityIndicator size="small" color="#FFFFFF" />
                    : <Ionicons name="mic-outline" size={19} color="#FFFFFF" />}
                  <Text style={styles.recordStartText}>{recordingBusy ? "Preparing microphone…" : "Start recording"}</Text>
                  {!recordingBusy && <Ionicons name="arrow-forward" size={17} color="#FFFFFF" />}
                </PressableScale>
                {recordingError ? (
                  <View style={[styles.recordingError, { backgroundColor: t.danger + "12", borderColor: t.danger + "44" }]}>
                    <Ionicons name="alert-circle-outline" size={16} color={t.danger} />
                    <Text style={{ color: t.danger, fontSize: 12, flex: 1, lineHeight: 17 }}>{recordingError}</Text>
                  </View>
                ) : null}
                <View style={styles.recordingPrivacyHint}>
                  <Ionicons name="shield-checkmark-outline" size={15} color={t.sub} />
                  <Text style={{ color: t.sub, fontSize: 10, lineHeight: 15, flex: 1 }}>
                    Saved as an audio attachment in this note. Nothing is uploaded.
                  </Text>
                </View>
              </View>
            ) : (
              <View style={styles.recordingLivePanel}>
                <View style={styles.recordingLiveTop}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
                    <View style={[styles.recordingLiveDot, { backgroundColor: recPaused ? t.sub : t.danger }]} />
                    <Text style={{ color: recPaused ? t.sub : t.danger, fontSize: 10, fontWeight: "800", letterSpacing: 1 }}>
                      {recPaused ? "PAUSED" : "RECORDING"}
                    </Text>
                  </View>
                  <Text style={[styles.recordingTimer, { color: t.text }]}>
                    {String(Math.floor(recSecs / 60)).padStart(2, "0")}:{String(recSecs % 60).padStart(2, "0")}
                  </Text>
                </View>
                <View style={[styles.recordingWavePanel, { backgroundColor: t.sidebar, borderColor: t.border }]}>
                  {Array.from({ length: 34 }, (_, index) => recWave.slice(-34)[index] ?? 0.12).map((value, index) => (
                    <View
                      key={index}
                      style={{
                        width: 3,
                        height: 5 + value * 34,
                        borderRadius: 3,
                        backgroundColor: recPaused ? t.sub : t.danger,
                        opacity: recWave.length ? 0.45 + value * 0.55 : 0.28,
                      }}
                    />
                  ))}
                </View>
                {recordingError ? (
                  <Text style={{ color: t.danger, fontSize: 11, marginTop: 9 }}>{recordingError}</Text>
                ) : null}
                <View style={styles.recordingButtons}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={recPaused ? "Resume voice memo recording" : "Pause voice memo recording"}
                    disabled={recordingBusy}
                    onPress={() => { void toggleRecPause(); }}
                    style={[styles.recordPauseButton, { backgroundColor: t.card, borderColor: t.border, opacity: recordingBusy ? 0.55 : 1 }]}
                  >
                    <Ionicons name={recPaused ? "play" : "pause"} size={17} color={t.text} />
                    <Text style={{ color: t.text, fontSize: 12, fontWeight: "700" }}>{recPaused ? "Resume" : "Pause"}</Text>
                  </Pressable>
                  <PressableScale
                    accessibilityRole="button"
                    accessibilityLabel="Save voice memo"
                    disabled={recordingBusy}
                    onPress={async () => {
                      const saved = await toggleRecording();
                      if (saved) setRecordingOpen(false);
                    }}
                    style={[styles.recordSaveButton, { backgroundColor: t.accent, opacity: recordingBusy ? 0.65 : 1 }]}
                  >
                    {recordingBusy
                      ? <ActivityIndicator size="small" color="#FFFFFF" />
                      : <Ionicons name="checkmark-circle-outline" size={18} color="#FFFFFF" />}
                    <Text style={styles.recordStartText}>{recordingBusy ? "Saving…" : "Save memo"}</Text>
                  </PressableScale>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Discard voice memo recording"
                  disabled={recordingBusy}
                  onPress={() => Alert.alert("Discard this memo?", "This recording will be deleted and not attached to the note.", [
                    { text: "Keep recording", style: "cancel" },
                    { text: "Discard memo", style: "destructive", onPress: () => { void cancelRecording(); setRecordingOpen(false); } },
                  ])}
                  style={styles.recordDiscardButton}
                >
                  <Ionicons name="trash-outline" size={14} color={t.danger} />
                  <Text style={{ color: t.danger, fontSize: 11, fontWeight: "700" }}>Discard recording</Text>
                </Pressable>
              </View>
            )}
          </View>
        </View>
      </Modal>

      {/* new folder modal */}
        <Modal accessibilityViewIsModal visible={folderModal} transparent animationType="fade" onRequestClose={() => setFolderModal(false)}>
          <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)", alignItems: "center", justifyContent: "center", padding: 24 }} onPress={() => setFolderModal(false)}>
            <Pressable style={{ width: "100%", borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, backgroundColor: t.card, padding: 18 }} onPress={(e) => e.stopPropagation()}>
              <Text style={{ color: t.text, fontSize: 16, fontWeight: "600", marginBottom: 10 }}>New Folder</Text>
              <TextInput accessibilityLabel="Folder name" style={{ borderWidth: 1, borderRadius: 10, borderColor: t.border, paddingHorizontal: 12, paddingVertical: 10, color: t.text, fontSize: 15 }}
                placeholder="Folder name" placeholderTextColor={t.sub} value={folderName} onChangeText={setFolderName} autoFocus />
              <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 10, marginTop: 14 }}>
                <Pressable accessibilityRole="button" accessibilityLabel="Cancel new folder" onPress={() => setFolderModal(false)} style={{ minHeight: 44, justifyContent: "center", paddingVertical: 8, paddingHorizontal: 14 }}><Text style={{ color: t.sub }}>Cancel</Text></Pressable>
                <Pressable onPress={() => {
                  const name = folderName.trim();
                  if (!name) return;
                  store.addFolder(name);
                  setFolder(name); store.updateNote(id, { folder: name });
                  setFolderName(""); setFolderModal(false);
                }} style={{ minHeight: 44, justifyContent: "center", paddingVertical: 8, paddingHorizontal: 14 }}><Text style={{ color: t.accent, fontWeight: "600" }}>Create</Text></Pressable>
              </View>
            </Pressable>
          </Pressable>
        </Modal>

        <Modal accessibilityViewIsModal visible={showMeta} transparent animationType="slide" onRequestClose={() => setShowMeta(false)}>
          <View style={{ flex: 1, justifyContent: "flex-end" }}>
            <Pressable accessibilityRole="button" accessibilityLabel="Close note details" style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.48)" }]} onPress={() => setShowMeta(false)} />
            <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={[styles.detailSheet, { backgroundColor: t.bg, borderColor: t.border, height: Dimensions.get("window").height * 0.9, maxHeight: Dimensions.get("window").height * 0.9 }]}>
              <View style={[styles.sheetHandle, { backgroundColor: t.sub + "66" }]} />
              <View style={styles.sheetHeader}>
                <View style={{ flex: 1 }}>
                  <Text accessibilityRole="header" style={{ color: t.text, fontSize: 20, fontWeight: "700" }}>Note details</Text>
                  <Text style={{ color: t.sub, fontSize: 12, marginTop: 3 }}>Organization, reminders, and appearance</Text>
                </View>
                <Pressable accessibilityRole="button" accessibilityLabel="Close note details" onPress={() => setShowMeta(false)} style={[styles.sheetClose, { backgroundColor: t.sidebar }]}>
                  <Ionicons name="chevron-down" size={20} color={t.text} />
                </Pressable>
              </View>
              <ScrollView key={showMeta ? "details-open" : "details-closed"} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 26 }}>
          <View style={[styles.meta, { backgroundColor: t.card, borderColor: t.border }]}>
            <Text style={[styles.metaLabel, { color: t.sub }]}>FOLDER</Text>
            <View style={styles.chipRow}>
              {["", ...store.folderNames()].map((f) => (
                <Pressable accessibilityRole="button" accessibilityState={{ selected: f === folder }} key={f || "none"} onPress={() => { setFolder(f); store.updateNote(id, { folder: f }); }}
                  style={[styles.chip, { borderColor: f === folder ? t.accent : t.border, backgroundColor: f === folder ? t.accent + "22" : "transparent" }]}>
                  <Text style={{ color: folder === f ? t.accent : t.text, fontSize: 13 }}>{f || "None"}</Text>
                </Pressable>
              ))}
              <Pressable accessibilityRole="button" accessibilityLabel="Create a new folder" onPress={() => { setShowMeta(false); setFolderModal(true); }} style={[styles.chip, { borderColor: t.border, borderStyle: "dashed" }]}>
                <Text style={{ color: t.sub, fontSize: 13 }}>+ New</Text>
              </Pressable>
            </View>

            <Text style={[styles.metaLabel, { color: t.sub, marginTop: 14 }]}>TAGS (comma separated)</Text>
            <TextInput
              accessibilityLabel="Note tags"
              style={[styles.metaInput, { color: t.text, borderColor: t.border }]}
              value={tags}
              onChangeText={(v) => { setTags(v); scheduleSave({ tags: parseTags(v) }); }}
              placeholder="e.g. work, ideas"
              placeholderTextColor={t.sub}
            />
            {(() => {
              const used = new Set(parseTags(tags).map((x) => x.toLowerCase()));
              const suggestions = [...new Set(store.activeNotes().flatMap((n) => n.tags))]
                .filter((tg) => !used.has(tg.toLowerCase())).slice(0, 12);
              if (!suggestions.length) return null;
              return (
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
                  {suggestions.map((tg) => (
                    <Pressable accessibilityRole="button" key={tg} onPress={() => {
                      const cur = parseTags(tags);
                      const next = [...cur, tg].slice(0, 10);
                      const v = next.join(", ");
                      setTags(v); scheduleSave({ tags: next }); success();
                    }} style={[styles.chip, { borderColor: t.border }]}>
                      <Text style={{ color: t.accent, fontSize: 12 }}>+ {tg}</Text>
                    </Pressable>
                  ))}
                </View>
              );
            })()}

            {(() => {
              const backlinks = findBacklinks(id, store.notes.filter((n) => !n.deletedAt));
              const outgoing = extractNoteLinks(body);
              if (!backlinks.length && !outgoing.length) return null;
              return (
                <>
                  <Text style={[styles.metaLabel, { color: t.sub, marginTop: 14 }]}>LINKS</Text>
                  {backlinks.length > 0 && (
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
                      {backlinks.slice(0, 12).map((n) => (
                        <Pressable accessibilityRole="button" key={n.id} onPress={() => router.push(`/note/${n.id}`)} style={[styles.chip, { borderColor: t.border }]}>
                          <Text style={{ color: t.accent, fontSize: 12 }}>{n.title || "Untitled"}</Text>
                        </Pressable>
                      ))}
                    </View>
                  )}
                  {outgoing.length > 0 && (
                    <Text style={{ color: t.sub, fontSize: 12, marginTop: 6 }}>{outgoing.length} outgoing link{outgoing.length === 1 ? "" : "s"}</Text>
                  )}
                </>
              );
            })()}
            <Pressable onPress={() => {
              Alert.alert("Save as template", "Save current body as a reusable template?", [
                { text: "Cancel", style: "cancel" },
                { text: "Save", onPress: () => {
                  const name = (title || "Template").slice(0, 30);
                  const tpls = [...store.prefs.customTemplates.filter((x) => x.name !== name), { name, body }];
                  store.setPrefs({ customTemplates: tpls.slice(-10) });
                } },
              ]);
            }} style={{ marginTop: 14, alignSelf: "flex-start", minHeight: 44, justifyContent: "center" }}>
              <Text style={{ color: t.accent, fontSize: 13, fontWeight: "600" }}>+ Save body as template</Text>
            </Pressable>
            <Text style={[styles.metaLabel, { color: t.sub, marginTop: 14 }]}>REMINDER</Text>
            {note?.remindAt != null && (
              <View style={{ flexDirection: "row", gap: 8, marginTop: 6 }}>
                {([["daily","Daily"],["weekly","Weekly"]] as const).map(([v,label]) => (
                  <Pressable accessibilityRole="button" accessibilityState={{ selected: note?.remindRepeat === v }} key={v} onPress={async () => {
                    const rep = note?.remindRepeat === v ? null : v;
                    store.updateNote(id, { remindRepeat: rep });
                    await cancelReminder(note!.id); await scheduleReminder({ ...note!, remindRepeat: rep });
                  }} style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, borderWidth: 1, borderColor: note?.remindRepeat === v ? t.accent : t.border }}>
                    <Text style={{ color: note?.remindRepeat === v ? t.accent : t.sub, fontSize: 11, fontWeight: "600" }}>{label}</Text>
                  </Pressable>
                ))}
              </View>
            )}
            <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: !!note?.remindSilent }} onPress={async () => { const nn = !note?.remindSilent; store.updateNote(id, { remindSilent: nn }); if (note?.remindAt) { await cancelReminder(note.id); await scheduleReminder({ ...note, remindSilent: nn }); } }} style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 6, minHeight: 44 }}>
              <Ionicons name={note?.remindSilent ? "checkmark-circle" : "ellipse-outline"} size={16} color={note?.remindSilent ? t.accent : t.sub} />
              <Text style={{ color: t.sub, fontSize: 13 }}>Silent notification</Text>
            </Pressable>
            <View style={styles.chipRow}>
              {REMINDER_PRESETS.map((r) => (
                <Pressable accessibilityRole="button" accessibilityState={{ selected: reminderPreset === r.label }} key={r.label} onPress={async () => {
                  const ts = r.at();
                  setRemindAt(ts);
                  setReminderPreset(r.label);
                  store.updateNote(id, { remindAt: ts });
                  if (ts) {
                    if (await ensurePermission()) {
                      const n = { ...store.note(id)!, remindAt: ts };
                      await scheduleReminder(n);
                    }
                  } else {
                    await cancelReminder(id);
                  }
                }} style={[styles.chip, { borderColor: reminderPreset === r.label ? t.accent : t.border, backgroundColor: reminderPreset === r.label ? t.accent + "22" : "transparent" }]}>
                  <Text style={{ color: reminderPreset === r.label ? t.accent : t.text, fontSize: 13 }}>{r.label}</Text>
                </Pressable>
              ))}
            </View>
            {/* eslint-disable-next-line react-hooks/purity */}
            {remindAt && remindAt > Date.now() && (
              <Text style={{ color: t.sub, fontSize: 12, marginTop: 6 }}>
                <Ionicons name="alarm-outline" size={12} color={t.sub} /> { }{new Date(remindAt).toLocaleString()}
              </Text>
            )}

            <Text style={[styles.metaLabel, { color: t.sub, marginTop: 14 }]}>STATS</Text>
            <Text style={{ color: t.sub, fontSize: 13 }}>
              {wordStats.words.toLocaleString()} words · {wordStats.mins} min read
            </Text>

            <Text style={[styles.metaLabel, { color: t.sub, marginTop: 14 }]}>MOOD</Text>
            <View style={styles.chipRow}>
              {MOODS.map((m) => {
                const tag = moodTag(m);
                const active = parseTags(tags).includes(tag);
                return (
                  <Pressable accessibilityRole="button" accessibilityLabel={`${m} mood`} accessibilityState={{ selected: active }} key={m} onPress={() => {
                    const cur = parseTags(tags).filter((x) => !x.startsWith("mood:"));
                    const next = active ? cur : [...cur, tag];
                    const v = next.join(", ");
                    setTags(v); scheduleSave({ tags: next }); success();
                  }} style={[styles.chip, { borderColor: active ? t.accent : t.border, backgroundColor: active ? t.accent + "22" : "transparent", paddingHorizontal: 8 }]}>
                    <Text style={{ fontSize: 15 }}>{m}</Text>
                  </Pressable>
                );
              })}
            </View>

            {/* auto-title suggestion */}
            {!title.trim() && (() => {
              const first = body.split("\n").map((l) => l.replace(/^[#>*\-\[\]\s]+/, "").trim()).find(Boolean) ?? "";
              const words = first.split(/\s+/).filter(Boolean).length;
              if (words < 3 || words > 20) return null;
              return (
                <Pressable onPress={() => applyTitleSuggestion(first)}
                  style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 8, backgroundColor: t.accent + "11", marginTop: 10 }}>
                  <Ionicons name="sparkles-outline" size={14} color={t.accent} />
                  <Text style={{ color: t.accent, fontSize: 12, flex: 1 }} numberOfLines={1}>Use &quot;{first.slice(0, 40)}{first.length > 40 ? "…" : ""}&quot; as title</Text>
                </Pressable>
              );
            })()}
            {/* backlinks: notes that wikilink or mention this title */}
            {(() => {
              const ttl = (title || "").trim();
              if (ttl.length < 3) return null;
              const links = store.activeNotes().filter((n) => n.id !== id && !n.deletedAt && (
                n.body.includes(`[[${ttl}]]`) || (ttl.length >= 4 && n.body.toLowerCase().includes(ttl.toLowerCase()))
              )).slice(0, 8);
              if (!links.length) return null;
              return (
                <>
                  <Text style={[styles.metaLabel, { color: t.sub, marginTop: 14 }]}>LINKED MENTIONS ({links.length})</Text>
                  {links.map((n) => (
                    <Pressable accessibilityRole="button" key={n.id} onPress={() => { setShowMeta(false); router.push(`/note/${n.id}`); }}
                      style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 }}>
                      <Ionicons name="link-outline" size={13} color={t.accent} />
                      <Text style={{ color: t.accent, fontSize: 13, flex: 1 }} numberOfLines={1}>{n.title || "Untitled"}</Text>
                    </Pressable>
                  ))}
                </>
              );
            })()}
            <Text style={[styles.metaLabel, { color: t.sub, marginTop: 14 }]}>PAGE COLOR</Text>
            <View style={styles.chipRow}>
              {NOTE_COLOR_KEYS.map((k) => (
                <Pressable accessibilityRole="button" accessibilityLabel={`Set ${k} page color`} accessibilityState={{ selected: color === k }} key={k} onPress={() => { setColor(k); store.updateNote(id, { color: k }); }}
                  style={[styles.swatch, { backgroundColor: NOTE_COLORS[k], borderColor: color === k ? t.accent : t.border, borderWidth: color === k ? 2 : 1 }]} />
              ))}
            </View>
          </View>
              </ScrollView>
            </KeyboardAvoidingView>
          </View>
        </Modal>
      </ScrollView>
      <EdgeFadeOverlay edges={["top", "bottom"]} />
      </View>
    </View>
  );

  async function attachFile() {
    const res = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: true });
    if (res.canceled || !res.assets?.length) return;
    const dir = `${FileSystem.documentDirectory}attachments/`;
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
    const next = [...files];
    const isJournal = folder === JOURNAL_FOLDER;
    const MAXB = 2 * 1024 * 1024;
    let skipped = 0;
    for (const a of res.assets.slice(0, 10 - files.length)) {
      if (isJournal && (a.size ?? 0) > MAXB) { skipped++; continue; }
      try {
        const dest = `${dir}${Date.now()}-${uid()}_${a.name.replace(/[^\w.-]/g, "_")}`;
        await FileSystem.copyAsync({ from: a.uri, to: dest });
        const info = await FileSystem.getInfoAsync(dest);
        next.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name: a.name, path: dest, mime: a.mimeType ?? "application/octet-stream", size: info.exists ? (info as any).size ?? 0 : 0 });
      } catch { /* skip unreadable file */ }
    }
    setFiles(next);
    store.updateNote(id, { files: next });
    if (skipped) Alert.alert("Journal limit", `${skipped} file${skipped === 1 ? "" : "s"} skipped — journal attachments must be under 2 MB.`);
  }
  async function removeFile(fid: string) {
    const f = files.find((x) => x.id === fid);
    const next = files.filter((x) => x.id !== fid);
    setFiles(next);
    store.updateNote(id, { files: next });
    if (f) await store.releaseArtifacts([f.path]);
  }
  function saveFileRename() {
    if (!renamingFile) return;
    const name = renameValue.trim();
    if (!name || name === "." || name === ".." || /[\/\\\u0000-\u001f\u007f]/.test(name)) {
      setRenameError("Enter a file name without slashes.");
      return;
    }
    const next = files.map((file) => file.id === renamingFile.id ? { ...file, name } : file);
    setFiles(next);
    store.updateNote(id, { files: next });
    setRenamingFile(null);
    setRenameError("");
  }

  async function exportMarkdown() {
    try {
      const fname = `${(title || "note").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-").toLowerCase() || "note"}.md`;
      const path = `${FileSystem.cacheDirectory}${fname}`;
      await FileSystem.writeAsStringAsync(path, `# ${title || "Untitled"}\n\n${body}`);
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(path, { mimeType: "text/markdown", dialogTitle: "Export note" });
    } catch { /* ignore */ }
  }

  async function exportObsidian() {
    try {
      const tagList = parseTags(tags).map((x) => `  - ${x}`).join("\n");
      const fm = ["---", `created: ${new Date(note?.createdAt ?? Date.now()).toISOString().slice(0, 10)}`, `updated: ${new Date().toISOString().slice(0, 10)}`, folder ? `folder: "${folder}"` : "", tagList ? "tags:\n" + tagList : "", "---", ""].filter(Boolean).join("\n");
      const fname = `${(title || "note").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-").toLowerCase() || "note"}.md`;
      const path = `${FileSystem.cacheDirectory}${fname}`;
      await FileSystem.writeAsStringAsync(path, fm + (title ? `# ${title}\n\n` : "") + body);
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(path, { mimeType: "text/markdown", dialogTitle: "Export Obsidian note" });
      success();
    } catch { /* ignore */ }
  }

  async function exportImagesZip() {
    try {
      const entries = [];
      for (let i = 0; i < images.length; i++) {
        const uri = images[i];
        try {
          let bytes: Uint8Array;
          if (uri.startsWith("file") || uri.startsWith("content")) {
            const b64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
            bytes = b64ToBytes(b64);
          } else if (uri.startsWith("data:")) {
            bytes = b64ToBytes(uri.split(",")[1] ?? "");
          } else continue;
          const ext = /\.(png|jpe?g|gif|webp|heic)$/i.exec(uri)?.[1] ?? "jpg";
          entries.push({ name: `image_${i + 1}.${ext}`, data: bytes });
        } catch { /* skip unreadable image */ }
      }
      if (!entries.length) return;
      const zip = createZip(entries);
      const b64 = bytesToB64(zip);
      const path = `${FileSystem.cacheDirectory}${(title || "images").replace(/[^\w-]/g, "_")}.zip`;
      await FileSystem.writeAsStringAsync(path, b64, { encoding: FileSystem.EncodingType.Base64 });
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(path, { mimeType: "application/zip", dialogTitle: "Export images" });
      success();
    } catch { /* ignore */ }
  }

  async function exportHtml() {
    try {
      const fname = `${(title || "note").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-").toLowerCase() || "note"}.html`;
      const path = `${FileSystem.cacheDirectory}${fname}`;
      // embed local images as base64 so the HTML works fully offline
      let htmlBody = body;
      const imgRefs = [...body.matchAll(/!\[[^\]]*\]\(([^)\s]+)[^)]*\)/g)].map((m) => m[1]).filter((u) => u.startsWith("file") || u.startsWith("/"));
      for (const uri of [...new Set(imgRefs)]) {
        try {
          const b64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
          const ext = /\.(png|jpe?g|gif|webp|svg)/i.exec(uri)?.[1] ?? "png";
          htmlBody = htmlBody.split(uri).join(`data:image/${ext === "jpg" ? "jpeg" : ext};base64,${b64}`);
        } catch { /* keep original uri */ }
      }
      await FileSystem.writeAsStringAsync(path, noteToHtml(title || "Untitled", htmlBody));
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(path, { mimeType: "text/html", dialogTitle: "Export note" });
    } catch { /* ignore */ }
  }


  async function pickImages() {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.9, base64: false, allowsMultipleSelection: true, selectionLimit: 30 });
    if (res.canceled || !res.assets?.length) return;
    const isJournal = folder === JOURNAL_FOLDER;
    const MAXB = 2 * 1024 * 1024;
    const uris: string[] = [];
    let skipped = 0;
    let failed = 0;
    const currentImages = imagesRef.current;
    for (const asset of res.assets.slice(0, 30 - currentImages.length)) {
      let resized: string | null = null;
      try {
        resized = await downscaleImageUri(asset.uri);
        const path = await saveImageUriToDisk(resized);
        const info = await FileSystem.getInfoAsync(path);
        const size = info.exists ? (info as any).size ?? 0 : 0;
        if (isJournal && size > MAXB) {
          await FileSystem.deleteAsync(path, { idempotent: true });
          skipped++;
        } else uris.push(path);
      } catch { failed++; }
      finally {
        if (resized && resized !== asset.uri) await FileSystem.deleteAsync(resized, { idempotent: true }).catch(() => {});
      }
    }
    const added = uris.slice(0, 30 - currentImages.length);
    if (added.length) {
      const next = [...currentImages, ...added];
      imagesRef.current = next;
      setImages(next);
      scheduleSave({ images: next, inlineImages: [] });
    }
    if (skipped) Alert.alert("Journal limit", `${skipped} photo${skipped === 1 ? "" : "s"} skipped — journal attachments must be under 2 MB after resizing.`);
    if (failed) Alert.alert("Some photos could not be imported", `${failed} photo${failed === 1 ? "" : "s"} skipped. You can try again.`);
  }
  function updateBodyFromEditor(html: string) {
    const convertedBody = htmlToMarkdown(html, { preserveEdgeWhitespace: true });
    bodyRef.current = convertedBody;
    setBody(convertedBody);
    scheduleSave({ body: convertedBody, inlineImages: [] });
    const cursor = Math.max(0, Math.min(convertedBody.length, selectionRef.current.start));
    const lineStart = convertedBody.lastIndexOf("\n", cursor - 1) + 1;
    const shouldShowSlash = convertedBody.slice(lineStart, cursor).startsWith("/");
    if (shouldShowSlash) rememberSelection(selectionRef.current.start, selectionRef.current.end, true);
    setSlashOpen(shouldShowSlash);
  }
  function updateInlineText(start: number, end: number, replacement: string) {
    const currentBody = bodyRef.current;
    const next = replaceInlineText(currentBody, [], start, end, replacement);
    bodyRef.current = next.body;
    setBody(next.body);
    const safeStart = Math.max(0, Math.min(currentBody.length, start));
    const caret = safeStart + replacement.length;
    rememberSelection(caret, caret);
    setSlashOpen(false);
    setEditorRevision((revision) => revision + 1);
    scheduleSave({ body: next.body, inlineImages: [] });
  }
  function replaceWholeBody(nextBody: string) {
    const currentBody = bodyRef.current;
    let prefix = 0;
    while (prefix < currentBody.length && prefix < nextBody.length && currentBody[prefix] === nextBody[prefix]) prefix++;
    let suffix = 0;
    while (
      suffix < currentBody.length - prefix &&
      suffix < nextBody.length - prefix &&
      currentBody[currentBody.length - suffix - 1] === nextBody[nextBody.length - suffix - 1]
    ) suffix++;
    const replaced = replaceInlineText(
      currentBody,
      [],
      prefix,
      currentBody.length - suffix,
      nextBody.slice(prefix, nextBody.length - suffix),
    );
    bodyRef.current = replaced.body;
    setBody(replaced.body);
    rememberSelection(replaced.body.length, replaced.body.length);
    setSlashOpen(false);
    setEditorRevision((revision) => revision + 1);
    scheduleSave({ body: replaced.body, inlineImages: [] });
  }
  function applyTitleSuggestion(suggested: string) {
    const nextTitle = suggested.slice(0, 60);
    setTitle(nextTitle);
    scheduleSave({ title: nextTitle });
    success();
  }
  function styleToolbarItemsFor(key: string) {
    const editor = () => inlineInputRefs.current.get(key);
    return [
      { group: "Text", label: "Bold", mark: "B", onPress: () => editor()?.toggleBold() },
      { group: "Text", label: "Italic", mark: "I", onPress: () => editor()?.toggleItalic() },
      { group: "Text", label: "Underline", mark: "U", onPress: () => editor()?.toggleUnderline() },
      { group: "Text", label: "Strikethrough", mark: "S", onPress: () => editor()?.toggleStrikeThrough() },
      { group: "Text", label: "Inline code", mark: "</>", onPress: () => editor()?.toggleInlineCode() },
      { group: "Text", label: "Highlight", icon: "color-fill-outline", mark: "", onPress: () => editor()?.setStyle({ backgroundColor: t.accent + "40" }) },
      { group: "Text", label: "Clear highlight", icon: "remove-circle-outline", mark: "", onPress: () => editor()?.setStyle({ backgroundColor: null }) },
      { group: "Blocks", label: "Heading 1", mark: "H1", onPress: () => editor()?.toggleH1() },
      { group: "Blocks", label: "Heading 2", mark: "H2", onPress: () => editor()?.toggleH2() },
      { group: "Blocks", label: "Heading 3", mark: "H3", onPress: () => editor()?.toggleH3() },
      { group: "Blocks", label: "Bullet list", mark: "•", onPress: () => editor()?.toggleUnorderedList() },
      { group: "Blocks", label: "Numbered list", mark: "1.", onPress: () => editor()?.toggleOrderedList() },
      { group: "Blocks", label: "Checklist", mark: "☑", onPress: () => editor()?.toggleCheckboxList(false) },
      { group: "Blocks", label: "Quote", mark: "❝", onPress: () => editor()?.toggleBlockQuote() },
      { group: "Blocks", label: "Code block", mark: "{ }", onPress: () => editor()?.toggleCodeBlock() },
    ];
  }
  function removeImage(i: number) {
    const currentImages = imagesRef.current;
    const removed = currentImages[i];
    const next = currentImages.filter((_, x) => x !== i);
    const nextMiniImageIndices = miniImageIndices
      .filter((imageIndex) => imageIndex !== i)
      .map((imageIndex) => imageIndex > i ? imageIndex - 1 : imageIndex);
    imagesRef.current = next;
    setImages(next);
    setMiniImageIndices(nextMiniImageIndices);
    store.updateNote(id, { images: next, inlineImages: [], miniImageIndices: nextMiniImageIndices, files });
    if (removed) void store.releaseArtifacts([removed]);
  }

  function saveWidgets(next: NoteWidget[]) {
    setWidgets(next);
    scheduleSave({ widgets: next });
  }
  function addWidget(type: NoteWidget["type"]) {
    const widget: NoteWidget = type === "date"
      ? { id: uid(), type, format: "long" }
      : type === "tasks"
        ? { id: uid(), type, items: [] }
        : type === "code"
          ? { id: uid(), type, code: "", lang: "" }
          : { id: uid(), type, url: "" };
    setWidgetDraft(widget);
  }
  function editWidget(widget: NoteWidget) {
    setWidgetDraft(widget.type === "tasks"
      ? { ...widget, items: widget.items.map((task) => ({ ...task })) }
      : { ...widget });
  }
  function saveWidgetDraft() {
    if (!widgetDraft) return;
    const next = widgets.some((widget) => widget.id === widgetDraft.id)
      ? widgets.map((widget) => widget.id === widgetDraft.id ? widgetDraft : widget)
      : [...widgets, widgetDraft];
    saveWidgets(next);
    setWidgetDraft(null);
    success();
  }
  function toggleWidgetTask(widgetId: string, taskId: string) {
    saveWidgets(widgets.map((widget) => widget.id === widgetId && widget.type === "tasks"
      ? { ...widget, items: widget.items.map((task) => task.id === taskId ? { ...task, done: !task.done } : task) }
      : widget));
    success();
  }
  function confirmDeleteWidget(widgetId: string) {
    Alert.alert("Remove widget?", "This only removes the widget from this note.", [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: () => {
        saveWidgets(widgets.filter((widget) => widget.id !== widgetId));
        success();
      } },
    ]);
  }
}

const REMINDER_PRESETS = [
  { label: "None", at: () => null as number | null },
  { label: "In 1 hour", at: () => Date.now() + 3600_000 },
  { label: "Tonight 6 PM", at: tonight },
  { label: "Tomorrow 9 AM", at: tomorrow },
];

function tonight(): number {
  const d = new Date(); d.setHours(18, 0, 0, 0);
  if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
  return d.getTime();
}
function tomorrow(): number {
  const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0);
  return d.getTime();
}

function parseTags(s: string): string[] {
  return normalizeTags(s.split(","));
}

/** Markdown-lite → semantic HTML (inline formatting, headings, lists, quotes, code, tables, images, links). */
export function noteToHtml(title: string, body: string): string {
  const esc = (x: string) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const safeUrl = (url: string): string => isSafeLinkUrl(url) ? esc(url) : "";
  const safeImageUrl = (url: string): string => isSafeImageUrl(url) ? esc(url) : "";
  const inline = (x: string): string => esc(x)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/~~([^~]+)~~/g, "<del>$1</del>")
    .replace(/==([^=]+)==/g, "<mark>$1</mark>")
    .replace(/\+\+([^+]+)\+\+/g, "<u>$1</u>")
    .replace(/\*([^*\n]+)\*/g, "<em>$1</em>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\[([^\]]+)\]\(([^)\s]+)[^)]*\)/g, (_match, label: string, url: string) => {
      const href = safeUrl(url);
      return href ? `<a href="${href}" rel="noopener noreferrer">${label}</a>` : label;
    });
  const lines = body.split("\n");
  const out: string[] = [`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title></head><body>`];
  if (title) out.push(`<h1>${esc(title)}</h1>`);
  let i = 0, inCode = false, codeBuf: string[] = [], inUl = false, inOl = false, inTaskList = false;
  const closeLists = () => {
    if (inUl) { out.push("</ul>"); inUl = false; }
    if (inOl) { out.push("</ol>"); inOl = false; }
    if (inTaskList) { out.push("</ul>"); inTaskList = false; }
  };
  while (i < lines.length) {
    const l = lines[i], t = l.trim();
    if (t.startsWith("```")) {
      if (inCode) { out.push(`<pre><code>${esc(codeBuf.join("\n"))}</code></pre>`); codeBuf = []; inCode = false; }
      else { closeLists(); inCode = true; }
      i++; continue;
    }
    if (inCode) { codeBuf.push(l); i++; continue; }
    const img = /^!\[([^\]]*)\]\(([^)\s]+)[^)]*\)$/.exec(t);
    if (img) {
      closeLists();
      const src = safeImageUrl(img[2]);
      if (src) out.push(`<figure><img src="${src}" alt="${esc(img[1])}"/></figure>`);
      else out.push(`<p>${esc(img[1])}</p>`);
      i++; continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(t);
    if (h) { closeLists(); const lvl = Math.min(6, h[1].length); out.push(`<h${lvl}>${inline(h[2])}</h${lvl}>`); i++; continue; }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(t)) { closeLists(); out.push("<hr/>"); i++; continue; }
    if (t.startsWith(">")) {
      closeLists(); const buf: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) { buf.push(lines[i].trim().slice(1).trim()); i++; }
      out.push(`<blockquote><p>${buf.map(inline).join("<br/>")}</p></blockquote>`); continue;
    }
    const task = /^[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(t);
    const ul = /^[-*•]\s+(.*)$/.exec(t);
    const ol = /^\d+[.)]\s+(.*)$/.exec(t);
    if (task || ul || ol) {
      if (task) {
        if (inUl || inOl) closeLists();
        if (!inTaskList) { out.push('<ul data-type="checkbox">'); inTaskList = true; }
        out.push(`<li${task[1].toLowerCase() === "x" ? " checked" : ""}>${inline(task[2])}</li>`);
      } else if (ul) {
        if (inTaskList || inOl) closeLists();
        if (!inUl) { out.push("<ul>"); inUl = true; }
        out.push(`<li>${inline(ul[1])}</li>`);
      } else {
        if (inTaskList || inUl) closeLists();
        if (!inOl) { out.push("<ol>"); inOl = true; }
        out.push(`<li>${inline(ol![1])}</li>`);
      }
      i++; continue;
    }
    if (t.startsWith("|") && i + 1 < lines.length && /^\|[\s:-]+\|/.test(lines[i + 1].trim())) {
      closeLists();
      const header = t.slice(1, -1).split("|").map((c) => c.trim());
      i += 2; const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|") && lines[i].trim().endsWith("|")) {
        rows.push(lines[i].trim().slice(1, -1).split("|").map((c) => c.trim())); i++;
      }
      out.push("<table><thead><tr>" + header.map((c) => `<th>${inline(c)}</th>`).join("") + "</tr></thead><tbody>" +
        rows.map((r) => "<tr>" + header.map((_, ci) => `<td>${r[ci] ? inline(r[ci]) : ""}</td>`).join("") + "</tr>").join("") + "</tbody></table>");
      continue;
    }
    if (!t) { closeLists(); i++; continue; }
    closeLists();
    const buf: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|[-*+]\s|\d+[.)]\s|>|```)/.test(lines[i].trim()) && !lines[i].trim().startsWith("|")) { buf.push(lines[i]); i++; }
    out.push(`<p>${buf.map(inline).join("<br/>")}</p>`);
  }
  if (inCode) out.push(`<pre><code>${esc(codeBuf.join("\n"))}</code></pre>`);
  closeLists();
  out.push("</body></html>");
  return out.join("\n");
}

function markdownToEditorHtml(body: string): string {
  const source = looksLikeHtml(body)
    ? htmlToMarkdown(body, { preserveEdgeWhitespace: true })
    : body;
  const textOnly = source
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/<img\b[^>]*>/gi, "");
  const document = noteToHtml("", textOnly);
  const content = /<body>([\s\S]*?)<\/body>/i.exec(document)?.[1] ?? "";
  return `<html><body>${content}</body></html>`;
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 10, paddingTop: 0, paddingBottom: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  hbtn: { width: 42, height: 42, alignItems: "center", justifyContent: "center", borderRadius: 14 },
  compactButton: { width: 22, height: 22, alignItems: "center", justifyContent: "center" },
  headerTitle: { flex: 1, fontSize: 14, marginLeft: 6 },
  modeBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, paddingHorizontal: 12, paddingBottom: 6 },
  modeActions: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 8, marginLeft: "auto" },
  toolToggle: { width: 38, height: 38, alignItems: "center", justifyContent: "center", borderRadius: 13, borderWidth: StyleSheet.hairlineWidth, borderColor: "transparent" },
  formatToggle: { minHeight: 36, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: 11, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth },
  formatToolbar: { paddingVertical: 7, borderBottomWidth: StyleSheet.hairlineWidth },
  formatButton: { width: 40, height: 38, alignItems: "center", justifyContent: "center", borderRadius: 11, borderWidth: StyleSheet.hairlineWidth },
  formatDivider: { width: 1, height: 23, marginHorizontal: 4 },
  sideOptionsPanel: { width: "86%", maxWidth: 420, height: "100%", borderLeftWidth: StyleSheet.hairlineWidth, borderRadius: 28, borderCurve: "continuous", paddingBottom: 16, overflow: "hidden" },
  insertSheet: { width: "100%", flexShrink: 1, borderTopLeftRadius: 26, borderTopRightRadius: 26, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10, paddingBottom: 24, overflow: "hidden" },
  detailSheet: { flex: 1, width: "100%", borderTopLeftRadius: 26, borderTopRightRadius: 26, borderTopWidth: StyleSheet.hairlineWidth, borderLeftWidth: StyleSheet.hairlineWidth, borderRightWidth: StyleSheet.hairlineWidth, paddingTop: 10, paddingBottom: 16, overflow: "hidden" },
  sheetHandle: { width: 38, height: 4, borderRadius: 2, alignSelf: "center", marginBottom: 12 },
  sheetHeader: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 18, paddingBottom: 12 },
  sheetClose: { width: 42, height: 42, alignItems: "center", justifyContent: "center", borderRadius: 14 },
  actionSearch: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 46, marginHorizontal: 16, marginBottom: 6, paddingHorizontal: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 14 },
  actionGroupLabel: { fontSize: 10, fontWeight: "700", letterSpacing: 0.9, marginBottom: 6, marginLeft: 4 },
  actionRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 54, paddingHorizontal: 8, borderRadius: 14 },
  actionIcon: { width: 38, height: 38, alignItems: "center", justifyContent: "center", borderRadius: 13 },
  page: { padding: 4, minHeight: 320 },
  documentTitle: { fontSize: 29, lineHeight: 36, fontWeight: "700", marginTop: 6, marginBottom: 7, paddingVertical: 0, minHeight: 42, fontFamily: "RamaDefault" },
  bodyInput: { fontSize: 16, lineHeight: 24, minHeight: 220, fontFamily: "RamaDefault" },
  meta: { marginTop: 0, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, padding: 16 },
  metaPill: { flexDirection: "row", alignItems: "center", gap: 5, borderRadius: 12, paddingHorizontal: 9, paddingVertical: 6 },
  metaLabel: { fontSize: 11, fontWeight: "700", letterSpacing: 0.8, marginBottom: 6 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { borderWidth: 1, borderRadius: 14, minHeight: 36, justifyContent: "center", paddingHorizontal: 10, paddingVertical: 5 },
  metaInput: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, fontSize: 14 },
  swatch: { width: 28, height: 28, borderRadius: 14 },
  mdBtn: { minWidth: 42, minHeight: 42, alignItems: "center", justifyContent: "center", paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12 },
  insertGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  insertOption: { width: "48%", minHeight: 56, flexDirection: "row", alignItems: "center", gap: 10, borderWidth: StyleSheet.hairlineWidth, borderRadius: 14, paddingHorizontal: 12 },
  sheetEyebrow: { fontSize: 9, fontWeight: "800", letterSpacing: 1.15 },
  imageAddCard: { minHeight: 76, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, marginBottom: 18 },
  imageAddIcon: { width: 40, height: 40, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  imageEmpty: { minHeight: 240, alignItems: "center", justifyContent: "center", gap: 10, padding: 24, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth },
  imageEmptyIcon: { width: 58, height: 58, borderRadius: 19, alignItems: "center", justifyContent: "center", marginBottom: 3 },
  imageLibraryHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10, marginHorizontal: 2 },
  imageGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 12 },
  imageCard: { width: "48.5%", borderRadius: 17, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  imageCardPreview: { width: "100%", height: 132, overflow: "hidden", backgroundColor: "#CBD5E1" },
  imageNumber: { position: "absolute", top: 8, left: 8, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  imageNumberText: { color: "#FFFFFF", fontSize: 9, fontWeight: "800", fontVariant: ["tabular-nums"] },
  imagePreviewHint: { position: "absolute", right: 8, bottom: 8, width: 27, height: 27, borderRadius: 10, backgroundColor: "rgba(15,23,42,0.64)", alignItems: "center", justifyContent: "center" },
  imageCardFooter: { minHeight: 58, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 10, paddingVertical: 8 },
  imageDelete: { width: 32, height: 32, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  recordingSheet: { width: "100%", borderTopLeftRadius: 28, borderTopRightRadius: 28, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10, paddingBottom: 28, overflow: "hidden" },
  recordingHero: { alignItems: "center", paddingHorizontal: 26, paddingTop: 14, paddingBottom: 20, gap: 8 },
  recordingHalo: { width: 118, height: 118, borderRadius: 42, borderWidth: 1, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  recordingOrb: { width: 92, height: 92, borderRadius: 32, alignItems: "center", justifyContent: "center" },
  recordingOrbInner: { width: 64, height: 64, borderRadius: 23, alignItems: "center", justifyContent: "center", shadowColor: "#000000", shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.16, shadowRadius: 10, elevation: 4 },
  recordingHeadline: { fontSize: 18, fontWeight: "800", letterSpacing: -0.35, textAlign: "center" },
  recordingSubhead: { fontSize: 12, lineHeight: 18, textAlign: "center", maxWidth: 300 },
  recordingIdleActions: { paddingHorizontal: 18, gap: 12 },
  recordStartButton: { minHeight: 52, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, borderRadius: 16, paddingHorizontal: 16 },
  recordStartText: { color: "#FFFFFF", fontSize: 13, fontWeight: "800" },
  recordingError: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 8 },
  recordingPrivacyHint: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 4, paddingTop: 3 },
  recordingLivePanel: { paddingHorizontal: 18, paddingTop: 2, gap: 12 },
  recordingLiveTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  recordingLiveDot: { width: 7, height: 7, borderRadius: 4 },
  recordingTimer: { fontSize: 31, fontWeight: "800", letterSpacing: 1.1, fontVariant: ["tabular-nums"] },
  recordingWavePanel: { minHeight: 86, borderRadius: 17, borderWidth: StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 3, paddingHorizontal: 10, paddingVertical: 12 },
  recordingButtons: { flexDirection: "row", alignItems: "center", gap: 9 },
  recordPauseButton: { minHeight: 50, minWidth: 102, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 15, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 13 },
  recordSaveButton: { flex: 1, minHeight: 50, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 15, paddingHorizontal: 12 },
  recordDiscardButton: { alignSelf: "center", minHeight: 35, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, paddingHorizontal: 12 },
  recordingControls: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 58, marginTop: 14, padding: 8, borderWidth: StyleSheet.hairlineWidth, borderRadius: 14 },
  recordingAction: { minWidth: 40, minHeight: 40, alignItems: "center", justifyContent: "center", borderRadius: 12 },
  fileRow: { height: 106, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 10, paddingVertical: 8 },
});


let PdfLib: any = null;
try {  
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- Keep the native PDF viewer optional at module load.
  PdfLib = require("react-native-pdf").default;
} catch {}

async function readText(uri: string): Promise<string> { try { return await FileSystem.readAsStringAsync(uri); } catch { return ""; } }

function CsvViewer({ uri }: { uri: string }) {
  const t = useTheme();
  const [rows, setRows] = useState<string[][] | null>(null);
  useEffect(() => { readText(uri).then((txt) => {
    const parse = (line: string) => { const out: string[] = []; let cur = "", q = false; for (let i = 0; i < line.length; i++) { const c = line[i]; if (c === '"') { if (q && line[i+1] === '"') { cur += '"'; i++; } else q = !q; } else if (c === "," && !q) { out.push(cur); cur = ""; } else cur += c; } out.push(cur); return out; };
    setRows(txt.split("\n").filter((l) => l.trim()).map(parse));
  }); }, [uri]);
  if (!rows) return <ActivityIndicator color="#64748B" />;
  return <ScrollView horizontal contentContainerStyle={{ padding: 12 }}><View>
    {rows.map((r, i) => <View key={i} style={{ flexDirection: "row", borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }}>
      {r.map((c, j) => <Text key={j} style={{ color: i === 0 ? t.accent : t.text, fontSize: 12, fontFamily: "Menlo", padding: 6, minWidth: 90, borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: t.border, fontWeight: i === 0 ? "700" : "400" }} numberOfLines={1}>{c}</Text>)}
    </View>)}
  </View></ScrollView>;
}

function JsonViewer({ uri }: { uri: string }) {
  const t = useTheme();
  const [txt, setTxt] = useState<string | null>(null);
  useEffect(() => { readText(uri).then((raw) => { try { setTxt(JSON.stringify(JSON.parse(raw), null, 2)); } catch { setTxt(raw); } }); }, [uri]);
  if (txt === null) return <ActivityIndicator color="#64748B" />;
  return <ScrollView horizontal contentContainerStyle={{ padding: 12 }}><Text style={{ color: t.text, fontSize: 12, fontFamily: "Menlo" }}>{txt}</Text></ScrollView>;
}

const CODE_RE = /(\/\/[^\n]*|#[^\n]*|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\b\d+\b|\b(?:const|let|var|function|return|if|else|for|while|import|export|from|class|def|try|catch|async|await|new|true|false|null|undefined|SELECT|FROM|WHERE|INSERT|INTO|VALUES)\b)/g;
const LANG_BY_EXT: Record<string, string> = {
  js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript",
  ts: "typescript", tsx: "typescript", py: "python", java: "java", css: "css", htm: "html", html: "html",
};

function CodeViewer({ uri, kind }: { uri: string; kind?: string }) {
  const t = useTheme();
  const [txt, setTxt] = useState<string | null>(null);
  useEffect(() => { readText(uri).then(setTxt); }, [uri]);
  if (txt === null) return <ActivityIndicator color="#64748B" />;
  const ext = (kind ?? uri.split(".").pop() ?? "").toLowerCase();
  const lang = LANG_BY_EXT[ext];
  const dark = t.dark === true;
  const nodes: React.ReactNode[] = [];
  if (lang) {
    let line = 1;
    const pushLineNo = (key: string) => nodes.push(<Text key={key} style={{ color: t.sub, marginRight: 10 }}>{String(line++).padStart(3)}</Text>);
    pushLineNo("ln0");
    tokenizeCode(txt, lang).forEach((tok, i) => {
      const color = getTokenColor(tok.type, dark ? "dark" : "light");
      const segs = tok.value.split("\n");
      segs.forEach((seg, si) => {
        if (si > 0) { nodes.push("\n"); pushLineNo(`ln${i}_${si}`); }
        if (seg) nodes.push(<Text key={`t${i}_${si}`} style={{ color }}>{seg}</Text>);
      });
    });
  } else {
    let line = 1;
    txt.split("\n").forEach((l, i) => {
      nodes.push(<Text key={`r${i}`} style={{ color: t.sub, marginRight: 10 }}>{String(line++).padStart(3)}</Text>);
      l.split(CODE_RE).forEach((part, j) => {
        const isKw = /^(const|let|var|function|return|if|else|for|while|import|export|from|class|def|try|catch|async|await|new|true|false|null|undefined|SELECT|FROM|WHERE|INSERT|INTO|VALUES)$/.test(part);
        const isStr = /^["']/.test(part);
        const isCom = /^[/#]/.test(part);
        const isNum = /^\d+$/.test(part);
        nodes.push(<Text key={`p${i}_${j}`} style={{ color: isKw ? "#C084FC" : isStr ? "#4ADE80" : isCom ? "#64748B" : isNum ? "#FBBF24" : t.text }}>{part}</Text>);
      });
      nodes.push("\n");
    });
  }
  return <ScrollView horizontal contentContainerStyle={{ padding: 12 }}>
    <Text style={{ fontFamily: "Menlo", fontSize: 12, lineHeight: 18, color: t.text }}>{nodes}</Text>
  </ScrollView>;
}

function SketchFileViewer({ uri }: { uri: string }) {
  const [strokes, setStrokes] = useState<Stroke[] | null>(null);
  useEffect(() => { loadSketch(uri).then(setStrokes); }, [uri]);
  if (strokes === null) return <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}><ActivityIndicator color="#64748B" /></View>;
  return <SketchCanvas strokes={strokes} color="#000" width={2} tool="pen" />;
}

function PdfViewer({ uri }: { uri: string }) {
  const Pdf = PdfLib;
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(0);
  if (!Pdf) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator color="#64748B" />
      </View>
    );
  }
  return (
    <View style={{ flex: 1 }}>
      <Pdf
        source={{ uri, cache: true }}
        style={{ flex: 1, backgroundColor: "#fff" }}
        trustAllCerts={false}
        onLoadComplete={(n: number) => setPages(n)}
        onPageChanged={(p: number) => setPage(p + 1)}
      />
      {pages > 1 && (
        <View style={{ position: "absolute", bottom: 14, alignSelf: "center", backgroundColor: "rgba(0,0,0,0.6)", borderRadius: 12, paddingHorizontal: 12, paddingVertical: 4 }}>
          <Text style={{ color: "#fff", fontSize: 12 }}>{page} / {pages}</Text>
        </View>
      )}
    </View>
  );
}


function FileAudioPlay({ uri, t }: { uri: string; t: any }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Open audio player"
      onPress={() => router.push(`/voice?note=&uri=${encodeURIComponent(uri)}`)}
      hitSlop={6}
      style={{ padding: 4 }}
    >
      <Ionicons name="play-circle-outline" size={16} color={t.accent} />
    </Pressable>
  );
}

function AudioNotePlayer({ uri, name }: { uri: string; name?: string }) {
  const t = useTheme();
  const np = useSyncExternalStore(nowPlaying.subscribe, nowPlaying.get);
  const [barW, setBarW] = useState(0);
  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  useEffect(() => { nowPlaying.play(uri, name ?? "Voice memo"); }, [uri]); // eslint-disable-line react-hooks/exhaustive-deps
  const isCur = np.track?.uri === uri;
  const playing = isCur && np.playing;
  const pos = isCur ? np.position : 0;
  const dur = isCur ? np.duration : 0;
  const frac = dur > 0 ? Math.min(1, pos / dur) : 0;
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 32, gap: 14 }}>
      <Pressable onPress={() => nowPlaying.toggle()}
        style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: t.accent, alignItems: "center", justifyContent: "center" }}>
        <Ionicons name={playing ? "pause" : "play"} size={30} color="#fff" />
      </Pressable>
      <Pressable style={{ width: "100%", height: 26, justifyContent: "center" }}
        onLayout={(e) => setBarW(e.nativeEvent.layout.width)}
        onPress={(e) => {
          if (!barW || !dur) return;
          const x = Math.min(Math.max(e.nativeEvent.locationX, 0), barW);
          nowPlaying.seek((x / barW) * dur);
        }}>
        <View style={{ height: 4, borderRadius: 2, backgroundColor: t.border, overflow: "hidden" }}>
          <View style={{ height: 4, width: `${frac * 100}%`, backgroundColor: t.accent }} />
        </View>
      </Pressable>
      <View style={{ flexDirection: "row", gap: 10 }}>
        {[0.75, 1, 1.25, 1.5, 2].map((sp) => (
          <Pressable key={sp} onPress={() => nowPlaying.setRate(sp)} hitSlop={6}
            style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, borderWidth: 1, borderColor: t.border }}>
            <Text style={{ color: t.sub, fontSize: 11 }}>{sp}×</Text>
          </Pressable>
        ))}
      </View>
      <Text style={{ color: t.sub, fontSize: 13, fontVariant: ["tabular-nums"] }}>{fmt(pos)} / {fmt(dur)}</Text>
    </View>
  );
}


/** Date widget card — live date display. */
function DateCard({ t, format = "long" }: { t: any; format?: "long" | "short" | "iso" }) {
  const d = new Date();
  const dateText = format === "iso"
    ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
    : d.toLocaleDateString(undefined, format === "short"
      ? { month: "short", day: "numeric", year: "numeric" }
      : { weekday: "long", month: "long", day: "numeric", year: "numeric" });
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: t.accent + "14", borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: t.accent + "44", padding: 12, marginVertical: 6 }}>
      <Ionicons name="today" size={20} color={t.accent} />
      <View style={{ flex: 1 }}>
        <Text style={{ color: t.sub, fontSize: 10, fontWeight: "700", letterSpacing: 0.8 }}>DATE</Text>
        <Text style={{ color: t.text, fontSize: 15, fontWeight: "600" }}>{dateText}</Text>
      </View>
    </View>
  );
}

/** Expandable task-list widget card. */
function TaskCard({ items, t, onToggle, onAdd }: { items: Extract<NoteWidget, { type: "tasks" }>["items"]; t: any; onToggle: (taskId: string) => void; onAdd: () => void }) {
  const [open, setOpen] = useState(true);
  const done = items.filter((item) => item.done).length;
  return (
    <View style={{ backgroundColor: t.card, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, marginVertical: 6, overflow: "hidden" }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Task list, ${done} of ${items.length} done`} onPress={() => setOpen((v) => !v)} style={{ flexDirection: "row", alignItems: "center", gap: 10, padding: 12 }}>
        <Ionicons name="checkbox" size={18} color={t.accent} />
        <Text style={{ color: t.text, fontSize: 14, fontWeight: "700", flex: 1 }}>Tasks</Text>
        <Text style={{ color: t.sub, fontSize: 12 }}>{done}/{items.length}</Text>
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={16} color={t.sub} />
      </Pressable>
      {open && (
        <View style={{ paddingHorizontal: 12, paddingBottom: 10 }}>
          {items.length === 0 && <Text style={{ color: t.sub, fontSize: 13, paddingVertical: 6 }}>No tasks yet. Add one to get started.</Text>}
          {items.map((item) => {
            const checked = item.done;
            return (
              <Pressable key={item.id} accessibilityRole="checkbox" accessibilityState={{ checked }} accessibilityLabel={`${checked ? "Complete" : "Mark"} ${item.text || "task"}`} onPress={() => onToggle(item.id)} style={{ flexDirection: "row", alignItems: "flex-start", gap: 8, paddingVertical: 5 }}>
                <Ionicons name={checked ? "checkbox" : "square-outline"} size={17} color={checked ? t.accent : t.sub} style={{ marginTop: 2 }} />
                <Text style={{ color: checked ? t.sub : t.text, fontSize: 15, lineHeight: 22, textDecorationLine: checked ? "line-through" : "none", flex: 1 }}>{item.text || " "}</Text>
              </Pressable>
            );
          })}
          <Pressable accessibilityRole="button" accessibilityLabel="Add task" onPress={onAdd} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 6 }}>
            <Ionicons name="add" size={15} color={t.sub} />
            <Text style={{ color: t.sub, fontSize: 13 }}>Add task</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

/** Link widget card — tap to open URL. */
function LinkCard({ url, t }: { url: string; t: any }) {
  const valid = isSafeLinkUrl(url);
  const label = valid ? url.replace(/^https?:\/\//, "").split("/")[0] : url || "link";
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`Open link ${label}`}
      disabled={!valid}
      onPress={() => { if (valid) Linking.openURL(url).catch(() => {}); }}
      style={{ flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: t.accent + "14", borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: t.accent + "44", padding: 12, marginVertical: 6 }}
    >
      <Ionicons name="link" size={18} color={t.accent} />
      <View style={{ flex: 1 }}>
        <Text style={{ color: t.sub, fontSize: 10, fontWeight: "700", letterSpacing: 0.8 }}>LINK</Text>
        <Text style={{ color: valid ? t.accent : t.sub, fontSize: 14, fontWeight: "600" }} numberOfLines={1}>{label}</Text>
      </View>
      {valid && <Ionicons name="open-outline" size={15} color={t.sub} />}
    </Pressable>
  );
}

/** Code block widget card — monospace, copy button. */
function CodeCard({ code, lang, t }: { code: string; lang: string; t: any }) {
  return (
    <View style={{ backgroundColor: "#0F172A", borderRadius: 12, marginVertical: 6, overflow: "hidden" }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "#1E293B" }}>
        <Text style={{ color: "#94A3B8", fontSize: 10, fontWeight: "700", letterSpacing: 0.8, flex: 1 }}>{(lang || "code").toUpperCase()}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Copy code" onPress={() => Clipboard.setStringAsync(code).catch(() => {})} hitSlop={8} style={{ padding: 4 }}>
          <Ionicons name="copy-outline" size={15} color="#94A3B8" />
        </Pressable>
      </View>
      <Text style={{ color: "#E2E8F0", fontFamily: "Menlo", fontSize: 13, lineHeight: 19, padding: 12 }} selectable>{code || " "}</Text>
    </View>
  );
}

function NoteRichEditor({
  itemKey,
  body,
  accessibilityLabel,
  placeholder,
  t,
  autoCorrect,
  registerEditor,
  onFocus,
  onBlur,
  onHtmlChange,
  onSelectionChange,
  onEscape,
}: {
  itemKey: string;
  body: string;
  accessibilityLabel: string;
  placeholder: string;
  t: any;
  autoCorrect: boolean;
  registerEditor: (key: string, editor: EnrichedTextInputInstance | null) => void;
  onFocus: () => void;
  onBlur: () => void;
  onHtmlChange: (html: string) => void;
  onSelectionChange: (start: number, end: number, text: string) => void;
  onEscape: () => void;
}) {
  const editorRef = useRef<EnrichedTextInputInstance | null>(null);
  const [initialValue] = useState(() => markdownToEditorHtml(body));
  useEffect(() => {
    registerEditor(itemKey, editorRef.current);
    return () => registerEditor(itemKey, null);
  }, [itemKey, registerEditor]);

  return (
    <EnrichedTextInput
      ref={editorRef}
      accessibilityLabel={accessibilityLabel}
      defaultValue={initialValue}
      placeholder={placeholder}
      placeholderTextColor={t.sub}
      cursorColor={t.sub}
      selectionColor={t.sub}
      autoCorrect={autoCorrect}
      onFocus={onFocus}
      onBlur={onBlur}
      spellCheck={autoCorrect}
      autoCapitalize="sentences"
      textShortcuts={[
        { trigger: "- [ ] ", style: "checkbox_list" },
        { trigger: "## ", style: "h2" },
        { trigger: "# ", style: "h1" },
        { trigger: "> ", style: "blockquote" },
        { trigger: "- ", style: "unordered_list" },
        { trigger: "1. ", style: "ordered_list" },
        { trigger: "**", style: "bold" },
        { trigger: "*", style: "italic" },
        { trigger: "~~", style: "strikethrough" },
        { trigger: "`", style: "inline_code" },
      ]}
      htmlStyle={{
        h1: { fontSize: 27, bold: true },
        h2: { fontSize: 22, bold: true },
        h3: { fontSize: 19, bold: true },
        blockquote: { borderColor: t.accent, borderWidth: 3, gapWidth: 12, color: t.text },
        codeblock: { color: t.text, backgroundColor: t.sidebar, borderRadius: 14 },
        code: { color: t.accent, backgroundColor: t.sidebar },
        a: { color: t.accent, textDecorationLine: "underline" },
        ol: { markerColor: t.text },
        ul: { bulletColor: t.text },
        ulCheckbox: { boxColor: t.text },
      }}
      style={{
        width: "100%",
        minHeight: 320,
        color: t.text,
        fontFamily: "RamaDefault",
        fontSize: 16,
        lineHeight: 26,
        padding: 0,
      }}
      onChangeHtml={(event) => onHtmlChange(event.nativeEvent.value)}
      onChangeSelection={(event) => onSelectionChange(event.nativeEvent.start, event.nativeEvent.end, event.nativeEvent.text)}
      onKeyPress={(event) => {
        if (event.nativeEvent.key === "Escape") onEscape();
      }}
      scrollEnabled={false}
    />
  );
}


const TEMPLATES_ED = [
  { name: "Meeting", icon: "people-outline", body: "## Agenda\n- \n\n## Notes\n- \n\n## Action Items\n- [ ] \n" },
  { name: "Todo", icon: "checkbox-outline", body: "- [ ] \n- [ ] \n- [ ] \n" },
  { name: "Journal", icon: "journal-outline", body: "## Today\n\n## Tomorrow\n- \n" },
  { name: "Reading", icon: "book-outline", body: "## Summary\n\n## Key Ideas\n- \n\n## Quotes\n> \n" },
];
