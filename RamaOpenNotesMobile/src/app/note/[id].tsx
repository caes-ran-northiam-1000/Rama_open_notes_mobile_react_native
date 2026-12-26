import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { View, Text, TextInput, Pressable, StyleSheet, Alert, Modal, Share, Image, KeyboardAvoidingView, Platform, Animated, Linking, ActivityIndicator, Dimensions , AppState, BackHandler } from "react-native";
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
import { MarkdownView, renderInline } from "../../components/MarkdownText";
import { isTextKind, writeFileNote, KIND_ICONS, kindOf, isAudioKind, isImageKind, saveImageToDisk, downscaleImageUri, saveImageUriToDisk } from "../../lib/fileNotes";
import { MOODS, moodTag, JOURNAL_FOLDER, GUIDED_FLOWS, HABIT_TEMPLATE } from "../../lib/journal";
import { Note, NoteFile } from "../../lib/types";
import { success, warn } from "../../lib/haptics";
import { uid } from "../../lib/id";
import { nowPlaying } from "../../lib/nowPlaying";
import { useAudioRecorder, RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync } from "expo-audio";
import { ensurePermission, scheduleReminder, cancelReminder } from "../../lib/notifications";
import { LockScreen } from "../../components/LockScreen";
import { hashPasscode, verifyPasscode, newPinSalt } from "../../lib/cryptoNotes";
import { lineDiff } from "../../lib/diff";
import { htmlToMarkdown, looksLikeHtml } from "../../lib/htmlMd";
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

export default function NoteEditorScreen() {
  const { id, record } = useLocalSearchParams<{ id: string; record?: string }>();
  const store = useStore();
  const t = useTheme();
  const headerInset = useHeaderInset();
  const scale = 1;
  const isWideLayout = Dimensions.get("window").width >= 640;
  const note = store.note(id);
  const [title, setTitle] = useState(note?.title ?? "");
  const [richMode, setRichMode] = useState(false);
  const [editBlock, setEditBlock] = useState<number | null>(null);
  const [editText, setEditText] = useState("");
  const [widgetPreview, setWidgetPreview] = useState<any>(null);
  const [audioPreview, setAudioPreview] = useState<{ uri: string; name: string } | null>(null);
  const [fileOpts, setFileOpts] = useState<NoteFile | null>(null);
  const [filePreview, setFilePreview] = useState<{ name: string; text: string } | null>(null);
  const [, setBlockSel] = useState({ start: 0, end: 0 });
  const [body, setBody] = useState(note?.body ?? "");
  const [folder, setFolder] = useState(note?.folder ?? "");
  const [tags, setTags] = useState(note?.tags.join(", ") ?? "");
  const [color, setColor] = useState(note?.color ?? "");
  const [pinned, setPinned] = useState(note?.pinned ?? false);
  const [showMeta, setShowMeta] = useState(false);
  const [preview, setPreview] = useState(false);
  const [splitView, setSplitView] = useState(false);
  const [paraFocus, setParaFocus] = useState(false);
  const [images, setImages] = useState<string[]>(note?.images ?? []);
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
  const [selection, setSelection] = useState({ start: 0, end: 0 });
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuQuery, setMenuQuery] = useState("");
  const [fmtOpen, setFmtOpen] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [savingExit, setSavingExit] = useState(false);
  const [allowExit, setAllowExit] = useState(false);
  const [slashOpen, setSlashOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [findIdx, setFindIdx] = useState(0);
  const [dictationOpen, setDictationOpen] = useState(false);
  const [readProg, setReadProg] = useState(0);
  const [viewerImg, setViewerImg] = useState<string | null>(null);
  const [viewerIdx, setViewerIdx] = useState(0);
  const [viewerZoomed, setViewerZoomed] = useState(false);
  const [viewerMenu, setViewerMenu] = useState(false);
  const [fileMenu, setFileMenu] = useState(false);
  const [tplOpen, setTplOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recPaused, setRecPaused] = useState(false);
  const [recSecs, setRecSecs] = useState(0);
  const [recWave, setRecWave] = useState<number[]>([]);
  const recTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const waveTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioFiles = files.filter((f) => isAudioKind(f.mime ?? kindOf(f.name ?? f.path)) || (f.mime ?? "").startsWith("audio/") || /\.(m4a|mp3|wav|aac|ogg)$/i.test(f.path));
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
  const bodyRef = useRef<any>(null);
  const scrollRef = useRef<any>(null);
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
    if (mounted.current) {
    }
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
  const persistAll = () => {
    autosave.enqueue({ title, body, folder, tags: parseTags(tags), color, pinned, images, files, remindAt });
    const saving = flushPending(true);
    writeBackingText(body);
    return saving;
  };
  useLayoutEffect(() => {
    recorderRef.current = recorder;
    persistAllRef.current = persistAll;
  });

  const hasExitContent = !!(
    title.trim() || body.trim() || tags.trim() || color || pinned || images.length || files.length || remindAt != null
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
  const overlayOpen = !!(folderModal || showHistory || mergePicker || tplOpen || lockModal || outlineOpen || menuOpen || showMeta || viewerImg || fileMenu || findOpen || fmtOpen || dictationOpen || widgetPreview || audioPreview || fileOpts || filePreview);
  useEffect(() => {
    if (Platform.OS !== "android" || allowExit || overlayOpen || !(hasExitContent || savingExit)) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (exitSave.current) return true;
      saveBeforeExit(() => router.back());
      return true;
    });
    return () => sub.remove();
  }, [allowExit, overlayOpen, hasExitContent, savingExit, saveBeforeExit]);


  const toggleCheck = (lineIndex: number, checked: boolean) => {
    success();
    const ls = body.split("\n");
    if (lineIndex < 0 || lineIndex >= ls.length) return;
    ls[lineIndex] = ls[lineIndex].replace(/\[([ xX])\]/, checked ? "[x]" : "[ ]");
    const next = ls.join("\n");
    setBody(next); scheduleSave({ body: next });
  };

  const stepNote = (dir: number) => {
    void persistAll().catch(() => {});
    const act = store.activeNotes();
    const idx = act.findIndex((n) => n.id === id);
    const next = act[idx + dir];
    if (next) router.replace(`/note/${next.id}`);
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
    bodyRef.current?.focus?.();
    setSelection({ start: pos, end: pos + findQuery.length });
    // approximate scroll: ~24px per line up to the match
    const linesBefore = body.slice(0, pos).split("\n").length - 1;
    scrollRef.current?.scrollTo({ y: Math.max(0, linesBefore * 24 - 80), animated: true });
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

  const stopRecTimer = () => { if (recTimer.current) { clearInterval(recTimer.current); recTimer.current = null; } if (waveTimer.current) { clearInterval(waveTimer.current); waveTimer.current = null; } };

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

  const toggleRecording = async () => {
    if (recording) {
      try {
        await recorder.stop();
        const uri = recorder.uri;
        if (uri) {
          const dest = `${FileSystem.documentDirectory}files/voice_${uid()}_${Date.now()}.m4a`;
          await FileSystem.makeDirectoryAsync(`${FileSystem.documentDirectory}files/`, { intermediates: true }).catch(() => {});
          await FileSystem.copyAsync({ from: uri, to: dest });
          const info = await FileSystem.getInfoAsync(dest);
          const nf = { id: uid(), name: `Voice note ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.m4a`, path: dest, mime: "audio/m4a", size: (info as any).size ?? 0 };
          const next = [...files, nf];
          setFiles(next); store.updateNote(id, { files: next });
          success();
        }
      } catch {} finally { setRecording(false); setRecPaused(false); setRecSecs(0); setRecWave([]); stopRecTimer(); }
      return;
    }
    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) { Alert.alert("Microphone", "Microphone permission is needed for voice notes."); return; }
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true }).catch(() => {});
    try {
      await recorder.prepareToRecordAsync(); await recorder.record();
      setRecording(true); setRecPaused(false); setRecSecs(0); success();
      stopRecTimer();
      recTimer.current = setInterval(() => setRecSecs((s) => s + 1), 1000);
      waveTimer.current = setInterval(() => {
        try { const m = recorder.getStatus?.().metering; if (typeof m === "number") setRecWave((w) => [...w.slice(-40), Math.max(0.08, Math.min(1, (m + 60) / 60))]); } catch {}
      }, 120);
    } catch { Alert.alert("Recording failed"); }
  };

  const toggleRecPause = async () => {
    try {
      if (recPaused) { await (recorder as any).record?.(); setRecPaused(false); }
      else { await (recorder as any).pause?.(); setRecPaused(true); }
    } catch {}
  };

  const cancelRecording = async () => {
    try { await recorder.stop(); } catch {}
    setRecording(false); setRecPaused(false); setRecSecs(0); stopRecTimer();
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
    const words = body.trim() ? body.trim().split(/\s+/).length : 0;
    return { words, mins: Math.max(1, Math.ceil(words / 200)) };
  }, [body]);

  useEffect(() => {
    if (store.loaded && !note) router.back();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, store.loaded]);

  // Persist latest field values if the screen unmounts without the Back button
  // (swipe-back gesture, Android hardware back, etc.).
  const latest = useRef({ title: "", body: "", folder: "", tags: "", color: "", pinned: false, images: [] as string[], files: [] as NoteFile[], remindAt: null as number | null });
  useEffect(() => { latest.current = { title, body, folder, tags, color, pinned, images, files, remindAt }; });
  const noteId = useRef(id).current;
  useEffect(() => () => {
    clearSaveTimer();
    const v = latest.current;
    const patch: Partial<Note> = {
      title: v.title, body: v.body, folder: v.folder,
      tags: parseTags(v.tags), color: v.color, pinned: v.pinned,
      images: v.images, files: v.files, remindAt: v.remindAt,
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

  type MenuGroup = "View" | "Writing" | "Organize" | "Share & export" | "Manage";
  const menuItems: { group: MenuGroup; icon: string; label: string; danger?: boolean; selected?: boolean; onPress: () => void }[] = [
    { group: "View", icon: preview ? "create" : "eye-outline", label: preview ? "Edit" : "Preview", selected: preview, onPress: () => { setPreview((v) => !v); setSplitView(false); } },
    { group: "View", icon: splitView ? "layers-outline" : "resize-outline", label: splitView ? "Single view" : "Split view", selected: splitView, onPress: () => { setSplitView((v) => !v); setPreview(true); } },
    { group: "View", icon: "scan-outline", label: paraFocus ? "Paragraph focus: on" : "Paragraph focus", selected: paraFocus, onPress: () => setParaFocus((v) => !v) },
    { group: "Organize", icon: showMeta ? "information-circle" : "information-circle-outline", label: "Details", selected: showMeta, onPress: () => setShowMeta((v) => !v) },
    { group: "View", icon: "play-circle-outline", label: "Go to player", onPress: () => { setMenuOpen(false); router.push("/voice"); } },
    { group: "Organize", icon: pinned ? "pin" : "pin-outline", label: pinned ? "Unpin" : "Pin", selected: pinned, onPress: () => { const nv = !pinned; setPinned(nv); store.updateNote(id, { pinned: nv }); } },
    { group: "Organize", icon: note?.favorite ? "star" : "star-outline", label: note?.favorite ? "Unfavourite" : "Favourite", selected: !!note?.favorite, onPress: () => store.updateNote(id, { favorite: !note?.favorite }) },
    { group: "Writing", icon: "albums-outline", label: "Insert template", onPress: () => setTplOpen(true) },
    { group: "Writing", icon: "copy-outline", label: "Duplicate", onPress: () => {
      void (async () => {
        let copied: Awaited<ReturnType<typeof copyAssets>> | undefined;
        try {
          copied = await copyAssets(files, images);
          const n = store.createNote({ title: (title || "Untitled") + " copy", body, folder, tags: parseTags(tags), color, images: copied.images, files: copied.files });
          success(); router.push(`/note/${n.id}`);
        } catch {
          await copied?.cleanup();
          Alert.alert("Couldn't duplicate note", "One or more attachments couldn't be copied. No note was created.");
        }
      })();
    } },
    { group: "Writing", icon: "git-merge-outline", label: "Merge another note…", onPress: () => setMergePicker(true) },
    { group: "Writing", icon: "cut-outline", label: "Split at cursor", onPress: () => {
      const { start } = selection;
      if (start <= 0 || start >= body.length) { warn(); Alert.alert("Split", "Place the cursor where you want to split"); return; }
      const before = body.slice(0, start).replace(/\s+$/, "");
      const after = body.slice(start).replace(/^\s+/, "");
      if (!before.trim() || !after.trim()) { warn(); Alert.alert("Split", "Nothing to split — cursor must be between text"); return; }
      const n = store.createNote({ title: `${title || "Untitled"} (part 2)`, body: after, folder, tags: parseTags(tags), color });
      setBody(before); scheduleSave({ body: before });
      success(); router.push(`/note/${n.id}`);
    } },
    { group: "Manage", icon: note.locked ? "lock-closed" : "lock-open-outline", label: note.locked ? "Unlock note" : "Lock note", onPress: () => { setLockPin(""); setLockModal(note.locked ? "unlock" : "lock"); } },
    { group: "Share & export", icon: "share-outline", label: "Share", onPress: () => Share.share({ message: `# ${title || "Untitled"}\n\n${body}` }).catch(() => {}) },
    { group: "Share & export", icon: "document-text-outline", label: "Export Markdown", onPress: exportMarkdown },
    { group: "View", icon: "book-outline", label: readingMode ? "Exit reading" : "Reading mode", selected: readingMode, onPress: () => { setReadingMode((v) => !v); setReadZoom(1); } },
    { group: "View", icon: typewriter ? "contract" : "contract-outline", label: typewriter ? "Exit typewriter" : "Typewriter mode", selected: typewriter, onPress: () => setTypewriter((v) => !v) },
    { group: "View", icon: "list", label: "Note outline", onPress: () => setOutlineOpen(true) },
    { group: "Organize", icon: "color-palette-outline", label: "Page color", onPress: () => setShowMeta(true) },
    { group: "Share & export", icon: "document-outline", label: "Copy as plain text", onPress: () => { Clipboard.setStringAsync(`# ${title || "Untitled"}\n\n${body}`).catch(() => {}); success(); } },
    { group: "Share & export", icon: "clipboard-outline", label: "Paste as Markdown", onPress: async () => {
      try {
        const clip = await Clipboard.getStringAsync();
        if (!clip) return;
        const md = looksLikeHtml(clip) ? htmlToMarkdown(clip) : clip;
        const { start, end } = selection;
        const next = body.slice(0, start) + md + body.slice(end);
        setBody(next); scheduleSave({ body: next });
        const caret = start + md.length;
        setSelection({ start: caret, end: caret });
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
    { group: "Writing", icon: "time-outline", label: "Revision history", onPress: () => setShowHistory((v) => !v) },
    { group: "View", icon: focusMode ? "scan-outline" : "scan", label: focusMode ? "Exit focus" : "Focus mode", selected: focusMode, onPress: () => setFocusMode((v) => !v) },
    { group: "View", icon: "search", label: "Find in note", onPress: () => setFindOpen((v) => !v) },
    { group: "View", icon: "arrow-back", label: "Previous note", onPress: () => stepNote(-1) },
    { group: "View", icon: "arrow-forward", label: "Next note", onPress: () => stepNote(1) },
    { group: "Manage", icon: note?.archivedAt ? "archive" : "archive-outline", label: note?.archivedAt ? "Unarchive" : "Archive", selected: !!note?.archivedAt, onPress: () => { store.archiveNote(id, !note?.archivedAt); success(); router.back(); } },
    { group: "Manage", icon: note?.incognito ? "eye-off" : "eye-outline", label: note?.incognito ? "Incognito: on" : "Make incognito", selected: !!note?.incognito, onPress: () => { store.updateNote(id, { incognito: !note?.incognito }); success(); } },
    { group: "Manage", icon: "trash-outline", label: "Move to Trash", danger: true, onPress: () => Alert.alert("Move to Trash?", "You can restore it later.", [
      { text: "Cancel", style: "cancel" },
      { text: "Trash", style: "destructive", onPress: () => { void persistAll().catch(() => {}); store.trashNote(id); success(); router.back(); } },
    ]) },
  ];
  const menuGroups: MenuGroup[] = ["View", "Writing", "Organize", "Share & export", "Manage"];
  const query = menuQuery.trim().toLowerCase();
  const visibleMenuItems = menuItems.filter((item) =>
    !query || item.label.toLowerCase().includes(query) || item.group.toLowerCase().includes(query)
  );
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
          style={{ position: "absolute", top: 50, left: 14, minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center", backgroundColor: t.card, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border }}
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
      {/* header */}
      {!focusMode && <View style={[styles.header, { backgroundColor: t.sidebar, borderBottomColor: t.border, paddingTop: headerInset }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Save and go back" accessibilityState={{ busy: savingExit }} disabled={savingExit} onPress={() => router.back()} hitSlop={8} style={styles.hbtn}>
          <Ionicons name="chevron-back" size={22} color={t.accent} />
        </Pressable>
        <View style={{ flex: 1, minWidth: 0, marginLeft: 8, justifyContent: "center" }}>
          <Text style={{ color: t.text, fontSize: 12, fontWeight: "700", letterSpacing: 0.6 }}>NOTE EDITOR</Text>
          <Text style={{ color: t.sub, fontSize: 11, marginTop: 2 }} numberOfLines={1}>
            {wordStats.words} words{folder ? ` · ${folder}` : ""}
          </Text>
        </View>
        {recording && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: t.danger, marginRight: 6 }} />}
        {audioFiles.length > 0 && !recording && <VoiceWidget items={audioFiles.map((f) => ({ uri: f.path, name: f.name ?? "Voice memo" }))} noteId={id} t={t} />}
        {store.prefs.wordGoal > 0 && (
          <Text style={{ color: wordStats.words >= store.prefs.wordGoal ? t.accent : t.sub, fontSize: 10, marginRight: 6, fontVariant: ["tabular-nums"] }}>
            {wordStats.words}/{store.prefs.wordGoal}
          </Text>
        )}
        <Pressable accessibilityRole="button" accessibilityLabel="Note actions" accessibilityState={{ expanded: menuOpen }} onPress={() => { setMenuQuery(""); setMenuOpen(true); }} hitSlop={8} style={styles.hbtn}>
          <Ionicons name="ellipsis-vertical" size={20} color={menuOpen ? t.accent : t.text} />
        </Pressable>
      </View>}

      {!focusMode && (
        <View style={[styles.modeBar, { backgroundColor: t.bg, borderBottomColor: t.border }]}>
          <View style={[styles.modePicker, { backgroundColor: t.sidebar }]}>
            {([
              { label: "Write", icon: "create-outline", active: !preview && !splitView, action: () => { setPreview(false); setSplitView(false); } },
              { label: "Preview", icon: "eye-outline", active: preview && !splitView, action: () => { setPreview(true); setSplitView(false); } },
              { label: "Split", icon: "resize-outline", active: splitView, action: () => { setPreview(true); setSplitView(true); } },
            ] as const).map((mode) => (
              <Pressable
                key={mode.label}
                accessibilityRole="button"
                accessibilityState={{ selected: mode.active }}
                onPress={mode.action}
                style={[styles.modeButton, mode.active && { backgroundColor: t.card, borderColor: t.border }]}
              >
                <Ionicons name={mode.icon} size={14} color={mode.active ? t.accent : t.sub} />
                <Text style={{ color: mode.active ? t.text : t.sub, fontSize: 12, fontWeight: mode.active ? "600" : "500" }}>{mode.label}</Text>
              </Pressable>
            ))}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Formatting and insert tools"
            accessibilityState={{ expanded: fmtOpen }}
            onPress={() => setFmtOpen((v) => !v)}
            style={[styles.toolToggle, { borderColor: fmtOpen ? t.accent : t.border, backgroundColor: fmtOpen ? t.accent + "14" : t.card }]}
          >
            <Ionicons name={fmtOpen ? "chevron-up" : "text-outline"} size={18} color={fmtOpen ? t.accent : t.text} />
          </Pressable>
        </View>
      )}

      {/* floating exit button in focus mode */}
      {focusMode && (
        <Pressable accessibilityRole="button" accessibilityLabel="Exit focus mode" onPress={() => setFocusMode(false)} hitSlop={10} style={{ position: "absolute", top: headerInset + 4, right: 12, zIndex: 20, minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" }}>
          <Ionicons name="contract-outline" size={20} color={t.sub} />
        </Pressable>
      )}

      {/* quick tools tray — toggled from the mode bar; auto-opens while recording */}
      {!focusMode && (fmtOpen || recording) && (
        <View style={[styles.mdBar, { backgroundColor: t.card, borderBottomColor: t.border, flexDirection: "column", alignItems: "stretch" }]}>
        <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 14, paddingTop: 8 }}>
          <Text style={{ color: t.sub, fontSize: 10, fontWeight: "700", letterSpacing: 0.8, flex: 1 }}>QUICK TOOLS</Text>
          {recording && <Text style={{ color: t.danger, fontSize: 11, fontWeight: "600" }}>RECORDING</Text>}
        </View>
        <>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 2, paddingHorizontal: 10, paddingVertical: 6 }}>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={richMode ? "Switch to plain text editor" : "Switch to rich text editor"}
            accessibilityState={{ selected: richMode }}
            onPress={() => { setRichMode((v) => !v); setEditBlock(null); }}
            hitSlop={6}
            style={[styles.mdBtn, { borderWidth: 1, borderColor: richMode ? t.accent : t.border, borderRadius: 8 }]}
          >
            <Ionicons name={richMode ? "text" : "color-wand-outline"} size={15} color={richMode ? t.accent : t.text} />
          </Pressable>
          {/* INSERT */}
          <Text style={{ color: t.sub, fontSize: 10, fontWeight: "700", letterSpacing: 0.8, alignSelf: "center", marginLeft: 10, marginRight: 4 }}>INSERT</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Insert date card" onPress={() => insertWidget(["::date::"])} hitSlop={6} style={styles.mdBtn}>
            <Ionicons name="today-outline" size={16} color={t.text} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Insert task list card" onPress={() => insertWidget(["::tasks::", "- [ ] ", "- [ ] ", "::end::"])} hitSlop={6} style={styles.mdBtn}>
            <Ionicons name="checkbox-outline" size={16} color={t.text} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Insert code block card" onPress={() => insertWidget(["::code::", "::end::"])} hitSlop={6} style={styles.mdBtn}>
            <Ionicons name="code-slash-outline" size={16} color={t.text} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Insert link card" onPress={() => insertWidget(["::link::https://"])} hitSlop={6} style={styles.mdBtn}>
            <Ionicons name="link-outline" size={16} color={t.text} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Attach photos" onPress={pickImages} hitSlop={6} style={styles.mdBtn}>
            <Ionicons name="image-outline" size={16} color={t.text} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Attach files" onPress={attachFile} hitSlop={6} style={styles.mdBtn}>
            <Ionicons name="attach-outline" size={16} color={t.text} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={recording ? "Stop voice recording" : "Start voice recording"} onPress={toggleRecording} hitSlop={6} style={styles.mdBtn}>
            <Ionicons name={recording ? "stop-circle" : "mic-outline"} size={16} color={recording ? t.danger : t.text} />
          </Pressable>
          {Platform.OS === "web" && (
            <Pressable accessibilityRole="button" accessibilityLabel="Voice dictation" onPress={() => setDictationOpen(true)} hitSlop={6} style={styles.mdBtn}>
              <Ionicons name="mic-circle-outline" size={16} color={t.text} />
            </Pressable>
          )}
          {recording && (<>
            {recWave.length > 2 && (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 2, height: 18 }}>
                {recWave.slice(-24).map((v, i) => <View key={i} style={{ width: 3, height: 4 + v * 14, borderRadius: 1.5, backgroundColor: t.danger }} />)}
              </View>
            )}
            <Text style={{ color: t.danger, fontSize: 11, fontVariant: ["tabular-nums"], alignSelf: "center" }}>
              {Math.floor(recSecs / 60)}:{String(recSecs % 60).padStart(2, "0")}{recPaused ? " ‖" : " ●"}
            </Text>
            <Pressable accessibilityRole="button" accessibilityLabel={recPaused ? "Resume voice recording" : "Pause voice recording"} onPress={toggleRecPause} hitSlop={6} style={styles.mdBtn}>
              <Ionicons name={recPaused ? "play" : "pause"} size={15} color={t.text} />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Discard voice recording" onPress={cancelRecording} hitSlop={6} style={styles.mdBtn}>
              <Ionicons name="trash-outline" size={15} color={t.danger} />
            </Pressable>
          </>)}
        </ScrollView>
        </>
      </View>)}

      {/* slash command popup — "/" prefix on current line, filters as you type */}
      {slashOpen && !preview && (() => {
        const lineStart = body.lastIndexOf("\n", selection.start - 1) + 1;
        const curLine = body.slice(lineStart, selection.start);
        const q = curLine.startsWith("/") ? curLine.slice(1).toLowerCase() : "";
        const cmds = ([["H1","# "],["H2","## "],["H3","### "],["• List","- "],["1. List","1. "],["☐ Task","- [ ] "],["> Quote","> "],["— Rule","---\n"],["⊞ Table","__TABLE__"]] as const)
          .filter(([label]) => !q || label.toLowerCase().includes(q));
        return cmds.length === 0 ? null : (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, paddingHorizontal: 12, paddingVertical: 6, backgroundColor: t.sidebar, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }}>
          {cmds.map(([label, syntax]) => (
            <PressableScale key={label} accessibilityRole="button" accessibilityLabel={`Insert ${label} block`} onPress={() => {
              const lineStart = body.lastIndexOf("\n", selection.start - 1) + 1;
              const lineEnd = body.indexOf("\n", selection.start); const end = lineEnd < 0 ? body.length : lineEnd;
              const next = body.slice(0, lineStart) + syntax + body.slice(end).replace(/^\s*/, "");
              // eslint-disable-next-line react-hooks/refs -- event handler, not render
              setBody(next); scheduleSave({ body: next }); setSlashOpen(false);
            }} style={[styles.chip, { borderColor: t.border }]}>
              <Text style={{ color: t.text, fontSize: 12 }}>{label}</Text>
            </PressableScale>
          ))}
        </View>
        );
      })()}

      {/* find bar */}
      {findOpen && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 6, backgroundColor: t.sidebar, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }}>
          <TextInput accessibilityLabel="Find in note" value={findQuery} onChangeText={(v) => { setFindQuery(v); setFindIdx(0); }} placeholder="Find in note" placeholderTextColor={t.sub}
            style={{ flex: 1, color: t.text, fontSize: 14, paddingVertical: 4 }} autoFocus />
          <Text style={{ color: t.sub, fontSize: 12 }}>{findMatches.length ? `${(findIdx % findMatches.length) + 1}/${findMatches.length}` : "0"}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Previous match" onPress={() => jumpToMatch(findIdx - 1)} hitSlop={8} style={{ minWidth: 44, minHeight: 40, alignItems: "center", justifyContent: "center" }}><Ionicons name="chevron-up" size={18} color={t.text} /></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Next match" onPress={() => jumpToMatch(findIdx + 1)} hitSlop={8} style={{ minWidth: 44, minHeight: 40, alignItems: "center", justifyContent: "center" }}><Ionicons name="chevron-down" size={18} color={t.text} /></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Close find" onPress={() => setFindOpen(false)} hitSlop={8} style={{ minWidth: 44, minHeight: 40, alignItems: "center", justifyContent: "center" }}><Ionicons name="close" size={18} color={t.sub} /></Pressable>
        </View>
      )}

      {/* floating selection format bar */}
      {!preview && !focusMode && selection.end > selection.start && (
        <View style={{ flexDirection: "row", justifyContent: "center", paddingVertical: 4, backgroundColor: t.sidebar, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }}>
          {([["B","**"],["I","*"],["S","~~"],["</>","`"],["🔗","[", "]"]] as const).map(([label, syntax]) => (
            <Pressable key={label} accessibilityRole="button" accessibilityLabel={`Apply ${label === "🔗" ? "link" : label} formatting to selection`} onPress={() => applyMarkdown(label === "🔗" ? "[](url)" : syntax)} hitSlop={6} style={styles.mdBtn}>
              <Text style={{ color: t.text, fontSize: 13, fontWeight: "700" }}>{label}</Text>
            </Pressable>
          ))}
        </View>
      )}

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"} keyboardVerticalOffset={0}>
      <View style={{ flex: 1 }}>
      <ScrollView ref={scrollRef} contentContainerStyle={{ padding: 16, paddingBottom: 60, ...(typewriter ? { flexGrow: 1, justifyContent: "center" } : {}) }} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" scrollEventThrottle={32} onScroll={(e) => { const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent; const total = contentSize.height - layoutMeasurement.height; setReadProg(total > 0 ? Math.min(1, contentOffset.y / total) : 0); }}>
        {preview && <View style={{ height: 2, backgroundColor: t.border, marginBottom: 8 }}><View style={{ height: 2, width: `${Math.round(readProg * 100)}%`, backgroundColor: t.accent }} /></View>}
        <View style={styles.page}>
          <TextInput
            accessibilityLabel="Note title"
            style={[styles.documentTitle, { color: t.text }]}
            placeholder="Untitled"
            placeholderTextColor={t.sub}
            value={title}
            onChangeText={(v) => { setTitle(v); scheduleSave({ title: v }); }}
            editable={!preview}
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
            <Pressable accessibilityRole="button" accessibilityLabel="Open note details" onPress={() => setShowMeta(true)} style={[styles.metaPill, { borderColor: t.border, backgroundColor: t.card }]}>
              <Ionicons name="options-outline" size={13} color={t.sub} />
              <Text style={{ color: t.sub, fontSize: 11, fontWeight: "600" }}>Details</Text>
            </Pressable>
          </View>
          {folder === "Journal" && !body.trim() && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 8 }}>
              {GUIDED_FLOWS.map((f) => (
                <PressableScale key={f.title} onPress={() => { const b = f.steps.map((st) => `## ${st}\n\n`).join(""); setBody(b); scheduleSave({ body: b }); success(); }}
                  style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, borderWidth: 1, borderColor: t.border, backgroundColor: t.card }}>
                  <Text style={{ color: t.accent, fontSize: 12, fontWeight: "600" }}>{f.title}</Text>
                </PressableScale>
              ))}
              <PressableScale onPress={() => { const b = `## Today\n\n${HABIT_TEMPLATE}`; setBody(b); scheduleSave({ body: b }); success(); }}
                style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, borderWidth: 1, borderColor: t.border, backgroundColor: t.card }}>
                <Text style={{ color: t.accent, fontSize: 12, fontWeight: "600" }}>Habit tracker</Text>
              </PressableScale>
            </ScrollView>
          )}
          {splitView ? (
            <View style={{ flexDirection: isWideLayout ? "row" : "column", flex: 1, gap: 12 }}>
              <View style={[styles.splitPane, { backgroundColor: t.card, borderColor: t.border, minHeight: isWideLayout ? 320 : 280 }]}>
                <Text style={[styles.splitPaneLabel, { color: t.sub }]}>WRITE</Text>
                <TextInput
                  accessibilityLabel="Note body"
                  ref={bodyRef}
                  style={[styles.bodyInput, { flex: 1, color: t.text, fontSize: 16 * scale, lineHeight: 24 * scale, ...(note?.filePath && isTextKind(note.fileKind ?? kindOf(note.fileName ?? "")) && !["md","markdown","txt"].includes(note.fileKind ?? kindOf(note.fileName ?? "")) ? { fontFamily: "Menlo", fontSize: 14 } : {}) }]}
                  placeholder="Start writing…"
                  placeholderTextColor={t.sub}
                  value={body}
                  onChangeText={(v) => { setBody(v); scheduleSave({ body: v }); const ls = v.slice(0, selection.start).split("\n").pop() ?? ""; setSlashOpen(ls.startsWith("/")); }}
                  onSelectionChange={(e) => setSelection(e.nativeEvent.selection)}
                  onBlur={() => setSelection((s) => s.end > s.start ? { start: s.end, end: s.end } : s)}
                  autoCorrect={store.prefs.autoCorrect}
                  spellCheck={store.prefs.autoCorrect}
                  autoCapitalize="sentences"
                  onKeyPress={(e) => {
                    const k = e.nativeEvent.key;
                    if (k === "Escape") { if (focusMode) setFocusMode(false); if (findOpen) setFindOpen(false); }
                  }}
                  multiline
                  textAlignVertical="top"
                />
              </View>
              <View style={[styles.splitPane, { backgroundColor: t.card, borderColor: t.border, minHeight: isWideLayout ? 320 : 280 }]}>
                <Text style={[styles.splitPaneLabel, { color: t.sub }]}>PREVIEW</Text>
                <View style={{ flex: 1, backgroundColor: t.sidebar, borderRadius: 12, padding: 12 }}>
                  {body.trim() ? <MarkdownView body={body} onToggleCheck={toggleCheck} fontSize={14} focusPara={paraFocus ? Math.max(0, body.slice(0, selection.start).split(/\n\s*\n/).length - 1) : -1} onWikiLink={openWikiLink} /> : <Text style={{ color: t.sub }}>Nothing to preview</Text>}
                </View>
              </View>
            </View>
          ) : preview ? (
            <View style={styles.bodyInput}>
              {body.trim() ? <MarkdownView body={body} onToggleCheck={toggleCheck} fontSize={16} focusPara={paraFocus ? Math.max(0, body.slice(0, selection.start).split(/\n\s*\n/).length - 1) : -1} onWikiLink={openWikiLink} /> : <Text style={{ color: t.sub }}>Nothing to preview</Text>}
            </View>
          ) : richMode ? (
            <View style={styles.bodyInput}>
              {renderRichDoc()}
            </View>
          ) : (
            <TextInput
              accessibilityLabel="Note body"
              ref={bodyRef}
              style={[styles.bodyInput, { color: t.text, fontSize: 16 * scale, lineHeight: 24 * scale, ...(note?.filePath && isTextKind(note.fileKind ?? kindOf(note.fileName ?? "")) && !["md","markdown","txt"].includes(note.fileKind ?? kindOf(note.fileName ?? "")) ? { fontFamily: "Menlo", fontSize: 14 } : {}) }]}
              placeholder="Start writing…"
              placeholderTextColor={t.sub}
              value={body}
              onChangeText={(v) => { setBody(v); scheduleSave({ body: v }); const ls = v.slice(0, selection.start).split("\n").pop() ?? ""; setSlashOpen(ls.startsWith("/")); }}
              onSelectionChange={(e) => setSelection(e.nativeEvent.selection)}
              onBlur={() => setSelection((s) => s.end > s.start ? { start: s.end, end: s.end } : s)}
              autoCorrect={store.prefs.autoCorrect}
              spellCheck={store.prefs.autoCorrect}
              autoCapitalize="sentences"
              onKeyPress={(e) => {
                const k = e.nativeEvent.key;
                if (k === "Escape") { if (focusMode) setFocusMode(false); if (findOpen) setFindOpen(false); }
              }}
              multiline
              textAlignVertical="top"
            />
          )}
        </View>

        {docWidgets().length > 0 && (
          <View style={{ marginTop: 14 }}>
            <Text style={{ color: t.sub, fontSize: 11, fontWeight: "700", letterSpacing: 0.8, marginBottom: 8 }}>WIDGETS</Text>
            {docWidgets().map((w) => (
              <Pressable
                key={w.key}
                accessibilityRole="button"
                accessibilityLabel="Widget options"
                accessibilityHint="Long press to delete this widget"
                onPress={() => setWidgetPreview(w)}
                onLongPress={() => Alert.alert("Remove widget?", undefined, [
                  { text: "Delete", style: "destructive", onPress: () => deleteWidget(w) },
                  { text: "Cancel", style: "cancel" },
                ])}
                delayLongPress={350}
              >
                {w.type === "date" ? <DateCard t={t} /> : w.type === "tasks" ? <TaskCard items={w.items!} t={t} onToggle={(k) => toggleTaskItem(w.start!, k)} onAdd={w.onAdd!} /> : w.type === "link" ? <LinkCard url={w.code!} t={t} /> : <CodeCard code={w.code!} lang={w.lang!} t={t} />}
              </Pressable>
            ))}
          </View>
        )}

        {files.length > 0 && (
          <View style={{ marginTop: 12, gap: 6 }}>
            {files.map((f) => (
              <View key={f.id} style={[styles.fileRow, { backgroundColor: t.sidebar, borderColor: t.border }]}>
                <Ionicons name="document-outline" size={16} color={t.accent} />
                <Text style={{ color: t.text, fontSize: 13, flex: 1 }} numberOfLines={1}>{f.name}</Text>
                {isAudioKind(f.mime ?? kindOf(f.name)) && <FileAudioPlay uri={f.path} t={t} />}
                {isAudioKind(f.mime ?? kindOf(f.name)) ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Options for ${f.name}`}
                    onPress={() => setFileOpts(f)}
                    hitSlop={6}
                    style={styles.mdBtn}
                  >
                    <Ionicons name="ellipsis-horizontal" size={16} color={t.sub} />
                  </Pressable>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Options for ${f.name}`}
                    onPress={() => setFileOpts(f)}
                    hitSlop={6}
                    style={styles.mdBtn}
                  >
                    <Ionicons name="ellipsis-horizontal" size={16} color={t.sub} />
                  </Pressable>
                )}
              </View>
            ))}
          </View>
        )}
        {images.length > 0 && <PhotoGrid images={images} onOpen={(i) => { resetViewerZoom(); imageLastTap.current = 0; setViewerIdx(i); setViewerImg(images[i]); }} t={t} />}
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
                            setTitle(r.title); setBody(r.body); scheduleSave({ title: r.title, body: r.body }); setShowHistory(false); success();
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
                          const merged = `${body.trim()}\n\n---\n\n${n.body}`;
                          const mergedTags = [...new Set([...parseTags(tags), ...n.tags])].slice(0, 10).join(", ");
                          setBody(merged); setTags(mergedTags); setFiles(newFiles); setImages(newImages);
                          scheduleSave({ body: merged, tags: parseTags(mergedTags), files: newFiles, images: newImages });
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
                    setBody(next); scheduleSave({ body: next }); success();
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
          <Pressable style={{ backgroundColor: t.bg, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, maxHeight: "60%" }} onPress={(e) => e.stopPropagation()}>
            <Text style={{ color: t.sub, fontSize: 11, fontWeight: "700", letterSpacing: 1, marginBottom: 10 }}>OUTLINE</Text>
            <ScrollView>
              {body.split("\n").map((l, i) => {
                const m = /^(#{1,4})\s+(.*)$/.exec(l.trim());
                if (!m) return null;
                const lvl = m[1].length;
                return <Pressable accessibilityRole="button" key={i} onPress={() => { setOutlineOpen(false); const pos = body.split("\n").slice(0, i).join("\n").length + i; setSelection({ start: pos, end: pos }); }} style={{ minHeight: 44, justifyContent: "center", paddingVertical: 8, paddingLeft: (lvl - 1) * 14 }}>
                  <Text style={{ color: lvl <= 2 ? t.text : t.sub, fontSize: lvl === 1 ? 16 : 14, fontWeight: lvl <= 2 ? "700" : "500" }}>{m[2]}</Text>
                </Pressable>;
              })}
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

      {/* widget preview */}
      <Modal accessibilityViewIsModal visible={widgetPreview != null} transparent animationType="fade" onRequestClose={() => setWidgetPreview(null)}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close widget preview"
          style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center", padding: 24 }}
          onPress={() => setWidgetPreview(null)}
        >
          <Pressable accessible={false} accessibilityViewIsModal style={{ width: "100%", maxWidth: 420 }} onPress={(e) => e.stopPropagation()}>
            {widgetPreview?.type === "date" && <DateCard t={t} />}
            {widgetPreview?.type === "tasks" && <TaskCard items={widgetPreview.items ?? []} t={t} onToggle={() => {}} onAdd={() => {}} />}
            {widgetPreview?.type === "code" && <CodeCard code={widgetPreview.code ?? ""} lang={widgetPreview.lang ?? ""} t={t} />}
            {widgetPreview?.type === "link" && <LinkCard url={widgetPreview.code ?? ""} t={t} />}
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
                    const newBody = body.slice(0, selection.start) + speechToText.transcript + body.slice(selection.end);
                    setBody(newBody);
                    scheduleSave({ body: newBody });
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
                <Image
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

      {/* searchable action sheet */}
      <Modal accessibilityViewIsModal visible={menuOpen} transparent animationType="slide" onRequestClose={closeMenu}>
        <View style={{ flex: 1, justifyContent: "flex-end" }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close note actions" style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.48)" }]} onPress={closeMenu} />
          <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={[styles.actionSheet, { backgroundColor: t.bg, borderColor: t.border, maxHeight: Dimensions.get("window").height * 0.88 }]}>
            <View style={[styles.sheetHandle, { backgroundColor: t.sub + "66" }]} />
            <View style={styles.sheetHeader}>
              <View style={{ flex: 1 }}>
                <Text accessibilityRole="header" style={{ color: t.text, fontSize: 20, fontWeight: "700" }}>Note actions</Text>
                <Text style={{ color: t.sub, fontSize: 12, marginTop: 3 }} numberOfLines={1}>{title || "Untitled"}</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Close note actions" onPress={closeMenu} style={[styles.sheetClose, { backgroundColor: t.sidebar }]}>
                <Ionicons name="chevron-down" size={20} color={t.text} />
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
            <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={[styles.detailSheet, { backgroundColor: t.bg, borderColor: t.border, maxHeight: Dimensions.get("window").height * 0.88 }]}>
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
                <Pressable onPress={() => { const t2 = first.slice(0, 60); setTitle(t2); scheduleSave({ title: t2 }); success(); }}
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
      </KeyboardAvoidingView>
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
    for (const asset of res.assets.slice(0, 30 - images.length)) {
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
    const next = [...images, ...uris].slice(0, 30);
    setImages(next);
    store.updateNote(id, { images: next, files });
    if (skipped) Alert.alert("Journal limit", `${skipped} photo${skipped === 1 ? "" : "s"} skipped — journal attachments must be under 2 MB after resizing.`);
    if (failed) Alert.alert("Some photos could not be imported", `${failed} photo${failed === 1 ? "" : "s"} skipped. You can try again.`);
  }
  function removeImage(i: number) {
    const removed = images[i];
    const next = images.filter((_, x) => x !== i);
    setImages(next);
    store.updateNote(id, { images: next, files });
    if (removed) void store.releaseArtifacts([removed]);
  }

  function applyMarkdown(syntax: string) {
    const { start, end } = selection;
    const sel = body.slice(start, end);
    let next: string;
    if (["# ", "## ", "### ", "> ", "- ", "1. ", "- [ ] "].includes(syntax)) {
      // line-prefix syntaxes: insert at start of current line
      const lineStart = body.lastIndexOf("\n", start - 1) + 1;
      next = body.slice(0, lineStart) + syntax + body.slice(lineStart);
      setBody(next); scheduleSave({ body: next });
      setSelection({ start: start + syntax.length, end: end + syntax.length });
      return;
    }
    if (syntax === "LINK") {
      const txt = sel || "link text";
      next = body.slice(0, start) + "[" + txt + "](url)" + body.slice(end);
      setBody(next); scheduleSave({ body: next });
      const caret = start + txt.length + 3;
      setSelection({ start: caret, end: caret + 3 });
      return;
    }
    if (syntax === "---\n") {
      const ins = "\n---\n";
      next = body.slice(0, start) + ins + body.slice(end);
      setBody(next); scheduleSave({ body: next });
      setSelection({ start: start + ins.length, end: start + ins.length });
      return;
    }
    if (syntax === "__TABLE__") {
      next = body.slice(0, start) + buildTable(3, 3) + body.slice(end);
      setBody(next); scheduleSave({ body: next });
      setSelection({ start: start + 10, end: start + 10 });
      return;
    }
    // wrap selection; with empty selection place caret INSIDE the marker pair
    const open = syntax === "`" ? "`" : syntax;
    const close = syntax === "`" ? "`" : syntax;
    if (!sel) {
      next = body.slice(0, start) + open + close + body.slice(end);
      setBody(next); scheduleSave({ body: next });
      const caret = start + open.length;
      setSelection({ start: caret, end: caret });
      return;
    }
    next = body.slice(0, start) + open + sel + close + body.slice(end);
    setBody(next); scheduleSave({ body: next });
    const caret = start + open.length + sel.length + close.length;
    setSelection({ start: caret, end: caret });
  }

  /** In rich mode, format buttons apply to the block being edited. */

  // MARK: rich block editor — renders markdown blocks formatted; tap a block to edit its raw line
  function richLines(): string[] { return body.split("\n"); }
  function commitBlock(i: number, text: string) {
    const lines = body.split("\n");
    if (i >= 0 && i < lines.length) lines.splice(i, 1, ...text.split("\n"));
    const next = lines.join("\n");
    setBody(next); scheduleSave({ body: next });
    setEditBlock(null);
  }
  function toggleTaskLine(i: number, line: string) {
    const done = /^- \[[xX]\]/.test(line);
    commitBlock(i, done ? line.replace(/^- \[[xX]\]\s*/, "- [ ] ") : line.replace(/^- \[ \]\s*/, "- [x] "));
  }
  function renderRichBlock(line: string, i: number) {
    const key = `rb${i}`;
    if (editBlock === i) {
      return (
        <TextInput
          key={key}
          accessibilityLabel={`Edit block ${i + 1}`}
          style={{ color: t.text, fontSize: 16, lineHeight: 24, paddingVertical: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }}
          value={editText}
          onChangeText={setEditText}
          onSelectionChange={(e) => setBlockSel(e.nativeEvent.selection)}
          autoFocus
          onBlur={() => commitBlock(i, editText)}
          multiline
          blurOnSubmit={false}
          textAlignVertical="top"
        />
      );
    }
    const task = line.match(/^- \[([ xX])\]\s?(.*)$/);
    if (task) {
      const checked = task[1].toLowerCase() === "x";
      return (
        <Pressable key={key} onPress={() => toggleTaskLine(i, line)} style={{ flexDirection: "row", alignItems: "flex-start", gap: 8, paddingVertical: 4 }}>
          <Ionicons name={checked ? "checkbox" : "square-outline"} size={18} color={checked ? t.accent : t.sub} style={{ marginTop: 2 }} />
          <Text style={{ color: checked ? t.sub : t.text, fontSize: 16, lineHeight: 24, textDecorationLine: checked ? "line-through" : "none", flex: 1 }}>
            {renderInline(task[2], key, "", undefined, openWikiLink)}
          </Text>
        </Pressable>
      );
    }
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    if (h) {
      const size = h[1].length === 1 ? 24 : h[1].length === 2 ? 20 : 17;
      return (
        <Pressable key={key} onPress={() => { setEditBlock(i); setEditText(line); setBlockSel({ start: line.length, end: line.length }); }} style={{ paddingVertical: 5 }}>
          <Text style={{ color: t.text, fontSize: size, fontWeight: "700", lineHeight: size + 6 }}>
            {renderInline(h[2], key, "", undefined, openWikiLink)}
          </Text>
        </Pressable>
      );
    }
    const quote = line.match(/^>\s?(.*)$/);
    if (quote) {
      return (
        <Pressable key={key} onPress={() => { setEditBlock(i); setEditText(line); setBlockSel({ start: line.length, end: line.length }); }} style={{ borderLeftWidth: 3, borderLeftColor: t.accent, paddingLeft: 10, paddingVertical: 4, marginVertical: 2 }}>
          <Text style={{ color: t.sub, fontSize: 15, lineHeight: 22, fontStyle: "italic" }}>
            {renderInline(quote[1], key, "", undefined, openWikiLink)}
          </Text>
        </Pressable>
      );
    }
    if (/^---+\s*$/.test(line)) {
      return <View key={key} style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.border, marginVertical: 8 }} />;
    }
    const bullet = line.match(/^[-*]\s+(.*)$/);
    const num = line.match(/^(\d+)\.\s+(.*)$/);
    if (bullet || num) {
      const content = bullet ? bullet[1] : num![2];
      const marker = bullet ? "•" : num![1] + ".";
      return (
        <Pressable key={key} onPress={() => { setEditBlock(i); setEditText(line); setBlockSel({ start: line.length, end: line.length }); }} style={{ flexDirection: "row", paddingVertical: 4 }}>
          <Text style={{ color: t.accent, fontSize: 16, width: 24, lineHeight: 24 }}>{marker}</Text>
          <Text style={{ color: t.text, fontSize: 16, lineHeight: 24, flex: 1 }}>
            {renderInline(content, key, "", undefined, openWikiLink)}
          </Text>
        </Pressable>
      );
    }
    return (
      <Pressable key={key} onPress={() => { setEditBlock(i); setEditText(line); setBlockSel({ start: line.length, end: line.length }); }} style={{ paddingVertical: 4 }}>
        <Text style={{ color: t.text, fontSize: 16, lineHeight: 24 }}>
          {line.trim() ? renderInline(line, key, "", undefined, openWikiLink) : " "}
        </Text>
      </Pressable>
    );
  }

  function insertWidget(wlines: string[]) {
    const { start, end } = selection;
    const ins = (start > 0 && body[start - 1] !== "\n" ? "\n" : "") + wlines.join("\n") + "\n";
    const next = body.slice(0, start) + ins + body.slice(end);
    setBody(next); scheduleSave({ body: next });
    const caret = start + ins.length;
    setSelection({ start: caret, end: caret });
    setEditBlock(null);
  }
  function toggleTaskItem(taskStart: number, itemIdx: number) {
    const lines = body.split("\n");
    const li = taskStart + 1 + itemIdx;
    if (!/^- \[[ xX]\]/.test(lines[li] ?? "")) return;
    lines[li] = lines[li].replace(/^- \[([ xX])\]/, (_m, c) => (c.toLowerCase() === "x" ? "- [ ]" : "- [x]"));
    const next = lines.join("\n");
    setBody(next); scheduleSave({ body: next });
  }
  function docWidgets(): { key: string; type: "date" | "tasks" | "code" | "link"; start?: number; end?: number; items?: string[]; code?: string; lang?: string; onAdd?: () => void }[] {
    const lines = richLines();
    const out: any[] = [];
    let i = 0;
    while (i < lines.length) {
      const trimmed = lines[i].trim();
      if (trimmed === "::date::") { out.push({ key: "d" + i, type: "date", start: i, end: i + 1 }); i++; continue; }
      if (trimmed === "::tasks::") {
        const items: string[] = []; let j = i + 1;
        while (j < lines.length && /^- \[[ xX]\]/.test(lines[j])) { items.push(lines[j]); j++; }
        if (j < lines.length && lines[j].trim() === "::end::") j++;
        const startIdx = i;
        out.push({ key: "t" + i, type: "tasks", start: startIdx, end: j, items, onAdd: () => { const ls = body.split("\n"); ls.splice(j, 0, "- [ ] "); const n = ls.join("\n"); setBody(n); scheduleSave({ body: n }); } });
        i = j; continue;
      }
      if (trimmed.startsWith("::link::")) {
        out.push({ key: "l" + i, type: "link", start: i, end: i + 1, code: trimmed.slice(8).trim() });
        i++; continue;
      }
      if (trimmed.startsWith("::link::")) {
        out.push(<LinkCard key={"l" + i} url={trimmed.slice(8).trim()} t={t} />); i++; continue;
      }
      if (/^::code/.test(trimmed)) {
        const lang = trimmed.slice(6).trim(); const buf: string[] = []; let j = i + 1;
        while (j < lines.length && lines[j].trim() !== "::end::") { buf.push(lines[j]); j++; }
        out.push({ key: "c" + i, type: "code", start: i, end: j + 1, code: buf.join("\n"), lang });
        i = j + 1; continue;
      }
      i++;
    }
    return out;
  }

  function deleteWidget(w: { start?: number; end?: number }) {
    if (w.start == null || w.end == null) return;
    const lines = body.split("\n");
    lines.splice(w.start, w.end - w.start);
    // collapse trailing blank lines left behind
    while (lines.length > 1 && lines[lines.length - 1].trim() === "" && lines[lines.length - 2].trim() === "") lines.pop();
    const next = lines.join("\n");
    setBody(next); scheduleSave({ body: next });
    success();
  }

  function renderRichDoc() {
    const lines = richLines();
    const out: React.ReactNode[] = [];
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();
      if (trimmed === "::date::") { out.push(<DateCard key={"d" + i} t={t} />); i++; continue; }
      if (trimmed === "::tasks::") {
        const items: string[] = [];
        let j = i + 1;
        while (j < lines.length && /^- \[[ xX]\]/.test(lines[j])) { items.push(lines[j]); j++; }
        if (j < lines.length && lines[j].trim() === "::end::") j++;
        const startIdx = i;
        out.push(
          <TaskCard
            key={"t" + i}
            items={items}
            t={t}
            onToggle={(k) => toggleTaskItem(startIdx, k)}
            onAdd={() => { const ls = body.split("\n"); ls.splice(j, 0, "- [ ] "); const n = ls.join("\n"); setBody(n); scheduleSave({ body: n }); }}
          />
        );
        i = j; continue;
      }
      if (trimmed.startsWith("::link::")) {
        out.push(<LinkCard key={"l" + i} url={trimmed.slice(8).trim()} t={t} />); i++; continue;
      }
      if (/^::code/.test(trimmed)) {
        const lang = trimmed.slice(6).trim();
        const buf: string[] = [];
        let j = i + 1;
        while (j < lines.length && lines[j].trim() !== "::end::") { buf.push(lines[j]); j++; }
        out.push(<CodeCard key={"c" + i} code={buf.join("\n")} lang={lang} t={t} />);
        i = j + 1; continue;
      }
      out.push(renderRichBlock(line, i)); i++;
    }
    return out;
  }
}

/** Render markdown-lite body into preview nodes (block-level). */

/** Insert a real markdown pipe table (renders in preview). */
function buildTable(rows: number, cols: number): string {
  const cell = " ".repeat(10);
  const header = "|" + Array(cols).fill(cell).join("|") + "|";
  const sep = "|" + Array(cols).fill(":---:").join("|") + "|";
  const bodyRows = Array.from({ length: rows }, () => header);
  return "\n" + [header, sep, ...bodyRows].join("\n") + "\n\n";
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
    .replace(/\*([^*\n]+)\*/g, "<em>$1</em>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\[([^\]]+)\]\(([^)\s]+)[^)]*\)/g, (_match, label: string, url: string) => {
      const href = safeUrl(url);
      return href ? `<a href="${href}" rel="noopener noreferrer">${label}</a>` : label;
    });
  const lines = body.split("\n");
  const out: string[] = [`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title></head><body>`, `<h1>${esc(title)}</h1>`];
  let i = 0, inCode = false, codeBuf: string[] = [], inUl = false, inOl = false;
  const closeLists = () => { if (inUl) { out.push("</ul>"); inUl = false; } if (inOl) { out.push("</ol>"); inOl = false; } };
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
    const h = /^(#{1,4})\s+(.*)$/.exec(t);
    if (h) { closeLists(); const lvl = Math.min(6, h[1].length + 1); out.push(`<h${lvl}>${inline(h[2])}</h${lvl}>`); i++; continue; }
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
      if (task || ul) { if (inOl) { out.push("</ol>"); inOl = false; } if (!inUl) { out.push("<ul>"); inUl = true; } }
      else { if (inUl) { out.push("</ul>"); inUl = false; } if (!inOl) { out.push("<ol>"); inOl = true; } }
      if (task) out.push(`<li>${task[1].toLowerCase() === "x" ? "☑" : "☐"} ${inline(task[2])}</li>`);
      else if (ul) out.push(`<li>${inline(ul[1])}</li>`);
      else out.push(`<li>${inline(ol![1])}</li>`);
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
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|[-*+]\s|\d+[.)]\s|>|```)/.test(lines[i].trim()) && !lines[i].trim().startsWith("|")) { buf.push(lines[i]); i++; }
    out.push(`<p>${buf.map(inline).join("<br/>")}</p>`);
  }
  if (inCode) out.push(`<pre><code>${esc(codeBuf.join("\n"))}</code></pre>`);
  closeLists();
  out.push("</body></html>");
  return out.join("\n");
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 10, paddingTop: 0, paddingBottom: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  hbtn: { width: 42, height: 42, alignItems: "center", justifyContent: "center", borderRadius: 14 },
  headerTitle: { flex: 1, fontSize: 14, marginLeft: 6 },
  modeBar: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  modePicker: { flex: 1, flexDirection: "row", alignItems: "center", gap: 2, padding: 3, borderRadius: 15 },
  modeButton: { flex: 1, minHeight: 40, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, paddingHorizontal: 4, borderRadius: 12, borderWidth: 1, borderColor: "transparent" },
  toolToggle: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 14, borderWidth: StyleSheet.hairlineWidth },
  actionSheet: { flex: 1, width: "100%", borderTopLeftRadius: 26, borderTopRightRadius: 26, borderTopWidth: StyleSheet.hairlineWidth, borderLeftWidth: StyleSheet.hairlineWidth, borderRightWidth: StyleSheet.hairlineWidth, paddingTop: 10, paddingBottom: 16, overflow: "hidden" },
  detailSheet: { flex: 1, width: "100%", borderTopLeftRadius: 26, borderTopRightRadius: 26, borderTopWidth: StyleSheet.hairlineWidth, borderLeftWidth: StyleSheet.hairlineWidth, borderRightWidth: StyleSheet.hairlineWidth, paddingTop: 10, paddingBottom: 16, overflow: "hidden" },
  sheetHandle: { width: 38, height: 4, borderRadius: 2, alignSelf: "center", marginBottom: 12 },
  sheetHeader: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 18, paddingBottom: 12 },
  sheetClose: { width: 42, height: 42, alignItems: "center", justifyContent: "center", borderRadius: 14 },
  actionSearch: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 46, marginHorizontal: 16, marginBottom: 6, paddingHorizontal: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 14 },
  actionGroupLabel: { fontSize: 10, fontWeight: "700", letterSpacing: 0.9, marginBottom: 6, marginLeft: 4 },
  actionRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 54, paddingHorizontal: 8, borderRadius: 14 },
  actionIcon: { width: 38, height: 38, alignItems: "center", justifyContent: "center", borderRadius: 13 },
  page: { padding: 4, minHeight: 320 },
  splitPane: { flex: 1, borderWidth: StyleSheet.hairlineWidth, borderRadius: 16, padding: 12 },
  splitPaneLabel: { fontSize: 10, fontWeight: "700", letterSpacing: 0.8, marginBottom: 8 },
  documentTitle: { fontSize: 29, lineHeight: 36, fontWeight: "700", marginTop: 6, marginBottom: 7, paddingVertical: 0, minHeight: 42, fontFamily: "RamaDefault" },
  bodyInput: { fontSize: 16, lineHeight: 24, minHeight: 220, fontFamily: "RamaDefault" },
  meta: { marginTop: 0, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, padding: 16 },
  metaPill: { flexDirection: "row", alignItems: "center", gap: 5, borderRadius: 12, paddingHorizontal: 9, paddingVertical: 6 },
  metaLabel: { fontSize: 11, fontWeight: "700", letterSpacing: 0.8, marginBottom: 6 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { borderWidth: 1, borderRadius: 14, minHeight: 36, justifyContent: "center", paddingHorizontal: 10, paddingVertical: 5 },
  metaInput: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, fontSize: 14 },
  swatch: { width: 28, height: 28, borderRadius: 14 },
  mdBar: { flexDirection: "row", gap: 2, paddingHorizontal: 10, paddingBottom: 5, borderBottomWidth: StyleSheet.hairlineWidth },
  mdBtn: { minWidth: 42, minHeight: 42, alignItems: "center", justifyContent: "center", paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12 },
  imgRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  imgWrap: { position: "relative" },
  imgThumb: { width: 84, height: 84, borderRadius: 10 },
  imgDel: { position: "absolute", top: -6, right: -6, backgroundColor: "white", borderRadius: 10 },
  fileRow: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 10, paddingVertical: 8 },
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


function VoiceWidget({ items, noteId, t }: { items: { uri: string; name: string }[]; noteId?: string; t: any }) {
  const np = useSyncExternalStore(nowPlaying.subscribe, nowPlaying.get);
  const anyPlaying = items.some((it) => it.uri === np.track?.uri) && np.playing;
  const cur = items.find((it) => it.uri === np.track?.uri) ?? items[0];
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Play voice memos, ${items.length} attached`}
        onPress={() => router.push(`/voice?note=${noteId ?? ""}&uri=${encodeURIComponent(cur?.uri ?? "")}`)}
        hitSlop={8}
        style={{ flexDirection: "row", alignItems: "center", gap: 4, marginRight: 4, padding: 6 }}
      >
        <Ionicons name={anyPlaying ? "pause-circle" : "play-circle-outline"} size={18} color={t.accent} />
        {items.length > 1 && <Text style={{ color: t.sub, fontSize: 10 }}>{items.length}</Text>}
      </Pressable>
    </>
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
function DateCard({ t }: { t: any }) {
  const d = new Date();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: t.accent + "14", borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: t.accent + "44", padding: 12, marginVertical: 6 }}>
      <Ionicons name="today" size={20} color={t.accent} />
      <View style={{ flex: 1 }}>
        <Text style={{ color: t.sub, fontSize: 10, fontWeight: "700", letterSpacing: 0.8 }}>DATE</Text>
        <Text style={{ color: t.text, fontSize: 15, fontWeight: "600" }}>{d.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}</Text>
      </View>
    </View>
  );
}

/** Expandable task-list widget card. */
function TaskCard({ items, t, onToggle, onAdd }: { items: string[]; t: any; onToggle: (i: number) => void; onAdd: () => void }) {
  const [open, setOpen] = useState(true);
  const done = items.filter((l) => /^- \[[xX]\]/.test(l)).length;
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
          {items.map((l, k) => {
            const m = l.match(/^- \[([ xX])\]\s?(.*)$/);
            if (!m) return null;
            const checked = m[1].toLowerCase() === "x";
            return (
              <Pressable key={k} accessibilityRole="checkbox" accessibilityState={{ checked }} onPress={() => onToggle(k)} style={{ flexDirection: "row", alignItems: "flex-start", gap: 8, paddingVertical: 5 }}>
                <Ionicons name={checked ? "checkbox" : "square-outline"} size={17} color={checked ? t.accent : t.sub} style={{ marginTop: 2 }} />
                <Text style={{ color: checked ? t.sub : t.text, fontSize: 15, lineHeight: 22, textDecorationLine: checked ? "line-through" : "none", flex: 1 }}>{m[2]}</Text>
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
  const valid = /^https?:\/\//.test(url);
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

function PhotoGrid({ images, onOpen, t }: { images: string[]; onOpen: (i: number) => void; t: any }) {
  const [dims, setDims] = useState<Record<number, { w: number; h: number }>>({});
  useEffect(() => {
    images.forEach((uri, i) => {
      if (dims[i]) return;
      Image.getSize(uri, (w, h) => setDims((d) => ({ ...d, [i]: { w, h } })), () => setDims((d) => ({ ...d, [i]: { w: 1, h: 1 } })));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [images.length]);
  const [availW, setAvailW] = useState(0);
  const GAP = 6;
  const W = availW || 320;
  const colsFor = (i: number) => {
    const d = dims[i];
    if (!d) return 2;
    const r = d.w / d.h;
    if (r > 1.15) return 1;   // landscape → full row
    if (r < 0.87) return 3;   // portrait → thirds
    return 2;                // square → halves
  };
  // pack images into rows greedily by column count
  const rows: number[][] = [];
  let cur: number[] = [], curCols = 0;
  images.forEach((_, i) => {
    const c = colsFor(i);
    if (cur.length && curCols !== c) { rows.push(cur); cur = []; }
    cur.push(i); curCols = c;
    if (cur.length === c) { rows.push(cur); cur = []; curCols = 0; }
  });
  if (cur.length) rows.push(cur);
  return (
    <View style={{ gap: GAP, marginTop: 8 }} onLayout={(e) => setAvailW(e.nativeEvent.layout.width)}>
      {rows.map((row, ri) => {
        const cols = colsFor(row[0]);
        const w = (W - GAP * (cols - 1)) / cols;
        return (
          <View key={ri} style={{ flexDirection: "row", gap: GAP }}>
            {row.map((i) => {
              const d = dims[i];
              const h = d ? Math.min(w * (d.h / d.w), W * 0.6) : w;
              return (
                <View key={i} style={{ width: w, height: h, borderRadius: 10, overflow: "hidden", backgroundColor: t.sidebar }}>
                  <Pressable accessibilityRole="button" accessibilityLabel={`Open photo ${i + 1}`} onPress={() => onOpen(i)} style={{ flex: 1 }}>
                    <Image source={{ uri: images[i] }} style={{ width: "100%", height: "100%" }} resizeMode="cover" />
                  </Pressable>
                </View>
              );
            })}
          </View>
        );
      })}
    </View>
  );
}


const TEMPLATES_ED = [
  { name: "Meeting", icon: "people-outline", body: "## Agenda\n- \n\n## Notes\n- \n\n## Action Items\n- [ ] \n" },
  { name: "Todo", icon: "checkbox-outline", body: "- [ ] \n- [ ] \n- [ ] \n" },
  { name: "Journal", icon: "journal-outline", body: "## Today\n\n## Tomorrow\n- \n" },
  { name: "Reading", icon: "book-outline", body: "## Summary\n\n## Key Ideas\n- \n\n## Quotes\n> \n" },
];
