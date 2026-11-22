import React, { useEffect, useRef, useState } from "react";
import { View, Text, TextInput, Pressable, StyleSheet, ScrollView, Alert, Modal, Share, Image, KeyboardAvoidingView, Platform, Animated, Linking, ActivityIndicator, Dimensions , FlatList } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import * as Clipboard from "expo-clipboard";
import * as ScreenCapture from "expo-screen-capture";
import { useStore } from "../../lib/useStore";
import { useTheme } from "../../lib/hooks";
import { NOTE_COLORS, NOTE_COLOR_KEYS } from "../../lib/noteColors";
import { MarkdownView } from "../../components/MarkdownText";
import { isTextKind, writeFileNote, KIND_ICONS, kindOf, isAudioKind, isImageKind, saveImageToDisk } from "../../lib/fileNotes";
import { MOODS, moodTag, JOURNAL_FOLDER, GUIDED_FLOWS, HABIT_TEMPLATE } from "../../lib/journal";
import { Note, NoteFile } from "../../lib/types";
import { success, warn } from "../../lib/haptics";
import { uid } from "../../lib/id";
import { useAudioRecorder, useAudioPlayer, useAudioPlayerStatus, RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync } from "expo-audio";
import { ensurePermission, scheduleReminder, cancelReminder } from "../../lib/notifications";
import { LockScreen } from "../../components/LockScreen";
import { hashPasscode } from "../../lib/cryptoNotes";
import { expandTemplate } from "../../lib/template";
import { lineDiff } from "../../lib/diff";
import { htmlToMarkdown, looksLikeHtml } from "../../lib/htmlMd";
import { createZip, b64ToBytes, bytesToB64 } from "../../lib/zip";
import { SketchCanvas, loadSketch, type Stroke } from "../sketch";
import { PopIn, PressableScale } from "../../components/Animated";
import { EdgeFadeOverlay } from "../../components/EdgeFade";
import { StatusBar } from "expo-status-bar";

export default function NoteEditorScreen() {
  const { id, record } = useLocalSearchParams<{ id: string; record?: string }>();
  const store = useStore();
  const t = useTheme();
  const scale = 1;
  const note = store.note(id);
  const [title, setTitle] = useState(note?.title ?? "");
  const [body, setBody] = useState(note?.body ?? "");
  const [folder, setFolder] = useState(note?.folder ?? "");
  const [tags, setTags] = useState(note?.tags.join(", ") ?? "");
  const [color, setColor] = useState(note?.color ?? "");
  const [pinned, setPinned] = useState(note?.pinned ?? false);
  const [showMeta, setShowMeta] = useState(false);
  const [preview, setPreview] = useState(false);
  const [paraFocus, setParaFocus] = useState(false);
  const [images, setImages] = useState<string[]>(note?.images ?? []);
  const [files, setFiles] = useState<NoteFile[]>(note?.files ?? []);
  const [remindAt, setRemindAt] = useState<number | null>(note?.remindAt ?? null);
  const [folderModal, setFolderModal] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [diffRev, setDiffRev] = useState<any>(null);
  const [mergePicker, setMergePicker] = useState(false);
  const [noteUnlocked, setNoteUnlocked] = useState(false);
  const [lockModal, setLockModal] = useState<"lock" | "unlock" | null>(null);
  const [lockPin, setLockPin] = useState("");
  const reminderPresets = React.useMemo(() => [
    { label: "None", ts: null as number | null },
    // eslint-disable-next-line react-hooks/purity
    { label: "In 1 hour", ts: Date.now() + 3600_000 },
     
    { label: "Tonight 6 PM", ts: tonight() },
     
    { label: "Tomorrow 9 AM", ts: tomorrow() },
     
  ], []);
  const [folderName, setFolderName] = useState("");
  const [selection, setSelection] = useState({ start: 0, end: 0 });
  const [menuOpen, setMenuOpen] = useState(false);
  const [fmtOpen, setFmtOpen] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [slashOpen, setSlashOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [findIdx, setFindIdx] = useState(0);
  const [readProg, setReadProg] = useState(0);
  const [viewerImg, setViewerImg] = useState<string | null>(null);
  const [viewerIdx, setViewerIdx] = useState(0);
  const [viewerMenu, setViewerMenu] = useState(false);
  const [fileMenu, setFileMenu] = useState(false);
  const [tplOpen, setTplOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recPaused, setRecPaused] = useState(false);
  const [recSecs, setRecSecs] = useState(0);
  const [recWave, setRecWave] = useState<number[]>([]);
  const recTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const waveTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioFile = [...files].reverse().find((f) => (f.mime ?? "").startsWith("audio/") || /\.(m4a|mp3|wav|aac|ogg)$/i.test(f.path));
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true });
  const [readingMode, setReadingMode] = useState(false);
  const [typewriter, setTypewriter] = useState(false);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [, setLastSavedAt] = useState(0);
  const [showExitBtn, setShowExitBtn] = useState(false);
  const [readZoom, setReadZoom] = useState(1);
  const [savedFlash, setSavedFlash] = useState(false);
  const bodyRef = useRef<any>(null);
  const scrollRef = useRef<any>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTap = useRef<number>(0);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pinchDist = useRef(0);
  const [exitAnim] = useState(() => new Animated.Value(0));

  const persistAll = () => {
    if (note?.filePath && isTextKind(note.fileKind ?? kindOf(note.fileName ?? ""))) {
      writeFileNote(note.filePath, body).catch(() => {});
    }
    if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null; }
    store.updateNote(id, { title, body, folder, tags: parseTags(tags), color, pinned, images, files, remindAt });
  };

  const saveNow = () => {
    persistAll();
    success();
    setSavedFlash(true);
    if (savedTimer.current) clearTimeout(savedTimer.current);
    savedTimer.current = setTimeout(() => setSavedFlash(false), 1600);
  };

  const toggleCheck = (lineIndex: number, checked: boolean) => {
    success();
    const ls = body.split("\n");
    if (lineIndex < 0 || lineIndex >= ls.length) return;
    ls[lineIndex] = ls[lineIndex].replace(/\[([ xX])\]/, checked ? "[x]" : "[ ]");
    const next = ls.join("\n");
    setBody(next); scheduleSave({ body: next });
  };

  const stepNote = (dir: number) => {
    persistAll();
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
      const NB = require("expo-navigation-bar");
      NB.setVisibilityAsync("hidden").catch(() => {});
    } catch {}
    return () => {
      try {  
        require("expo-navigation-bar").setVisibilityAsync("visible").catch(() => {});
      } catch {}
    };
  }, [readingMode]);

  const stopRecTimer = () => { if (recTimer.current) { clearInterval(recTimer.current); recTimer.current = null; } if (waveTimer.current) { clearInterval(waveTimer.current); waveTimer.current = null; } };

  // clear pending timers on unmount
  useEffect(() => {
    const sub = ScreenCapture.addScreenshotListener(() => { warn(); });
    return () => { sub?.remove?.(); };
  }, []);
  useEffect(() => () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    if (savedTimer.current) clearTimeout(savedTimer.current);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    stopRecTimer();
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

  const nerdStats = React.useMemo(() => {
    const words = body.trim() ? body.trim().split(/\s+/).filter(Boolean) : [];
    const uniq = new Set(words.map((w) => w.toLowerCase().replace(/[^a-z0-9]/g, "")).filter(Boolean));
    const lens = words.map((w) => w.length).filter((l) => l > 1);
    const freq = new Map<string, number>();
    words.forEach((w) => { const k = w.toLowerCase().replace(/[^a-z0-9]/g, ""); if (k.length > 3) freq.set(k, (freq.get(k) ?? 0) + 1); });
    const top = [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => k);
    const bytes = new TextEncoder().encode(body).length;
    return {
      uniq: uniq.size,
      avgLen: lens.length ? (lens.reduce((a, b) => a + b, 0) / lens.length).toFixed(1) : "0",
      longest: lens.length ? Math.max(...lens) : 0,
      bytes,
      paragraphs: body.split(/\n\s*\n/).filter((p) => p.trim()).length,
      headings: (body.match(/^#{1,4}\s/gm) ?? []).length,
      lists: (body.match(/^[-*•]\s|^\d+[.)]\s/gm) ?? []).length,
      codeBlocks: (body.match(/```/g) ?? []).length / 2 | 0,
      tables: (body.match(/^\|/gm) ?? []).length > 1 ? 1 : 0,
      checkboxes: (body.match(/\[([ xX])\]/g) ?? []).length,
      top,
    };
  }, [body]);

  useEffect(() => {
    if (!note) { router.back(); return; }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // Persist latest field values if the screen unmounts without the Back button
  // (swipe-back gesture, Android hardware back, etc.).
  const latest = useRef({ title: "", body: "", folder: "", tags: "", color: "", pinned: false, images: [] as string[], files: [] as NoteFile[], remindAt: null as number | null });
  useEffect(() => { latest.current = { title, body, folder, tags, color, pinned, images, files, remindAt }; });
  const noteId = useRef(id).current;
  useEffect(() => () => {
    const v = latest.current;
    store.updateNote(noteId, {
      title: v.title, body: v.body, folder: v.folder,
      tags: parseTags(v.tags), color: v.color, pinned: v.pinned,
      images: v.images, files: v.files, remindAt: v.remindAt,
    });
    // file-notes: flush pending edits to the backing file on unmount too
    const n = store.note(noteId);
    if (n?.filePath && isTextKind(n.fileKind ?? kindOf(n.fileName ?? ""))) {
      writeFileNote(n.filePath, v.body).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const scheduleSave = (patch: Partial<Note>) => {
    setSaving(true);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    // touch:false — autosave bursts don't churn updatedAt ordering
    saveTimer.current = setTimeout(() => { store.updateNote(id, patch, { touch: false }); setSaving(false); setLastSavedAt(Date.now()); }, 400);
  };

  if (!note) return null;
  if (note.locked && !noteUnlocked) {
    return (
      <View style={{ flex: 1, backgroundColor: t.bg }}>
        <LockScreen expectedHash={note.pinHash || store.prefs.passcodeHash} salt={store.prefs.pinSalt} onUnlock={() => setNoteUnlocked(true)} />
      </View>
    );
  }



  const menuItems: { icon: string; label: string; danger?: boolean; onPress: () => void }[] = [
    { icon: preview ? "create" : "eye-outline", label: preview ? "Edit" : "Preview", onPress: () => setPreview((v) => !v) },
    { icon: "scan-outline", label: paraFocus ? "Paragraph focus: on" : "Paragraph focus", onPress: () => setParaFocus((v) => !v) },
    { icon: showMeta ? "information-circle" : "information-circle-outline", label: "Details", onPress: () => setShowMeta((v) => !v) },
    { icon: pinned ? "pin" : "pin-outline", label: pinned ? "Unpin" : "Pin", onPress: () => { const nv = !pinned; setPinned(nv); store.updateNote(id, { pinned: nv }); } },
    { icon: "albums-outline", label: "Insert template", onPress: () => setTplOpen(true) },
    { icon: "copy-outline", label: "Duplicate", onPress: () => {
      void (async () => {
        // deep-copy attachments so deleting files in one copy can't break the other
        const dir = `${FileSystem.documentDirectory}dup/`;
        await FileSystem.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
        const copyPath = async (p: string, name: string) => {
          const dest = `${dir}${uid()}_${name.replace(/[^\w.-]/g, "_")}`;
          await FileSystem.copyAsync({ from: p, to: dest }).catch(() => null);
          return dest;
        };
        const newFiles: NoteFile[] = [];
        for (const f of files) { const p = await copyPath(f.path, f.name); if (p !== f.path) newFiles.push({ ...f, path: p, id: uid() }); }
        const newImages: string[] = [];
        for (const im of images) {
          if (im.startsWith("file")) { const p = await copyPath(im, im.split("/").pop() ?? "img.jpg"); newImages.push(p !== im ? p : im); }
          else newImages.push(im);
        }
        const n = store.createNote({ title: (title || "Untitled") + " copy", body, folder, tags: parseTags(tags), color, images: newImages, files: newFiles });
        success(); router.push(`/note/${n.id}`);
      })();
    } },
    { icon: "git-merge-outline", label: "Merge another note…", onPress: () => setMergePicker(true) },
    { icon: "cut-outline", label: "Split at cursor", onPress: () => {
      const { start } = selection;
      if (start <= 0 || start >= body.length) { warn(); Alert.alert("Split", "Place the cursor where you want to split"); return; }
      const before = body.slice(0, start).replace(/\s+$/, "");
      const after = body.slice(start).replace(/^\s+/, "");
      if (!before.trim() || !after.trim()) { warn(); Alert.alert("Split", "Nothing to split — cursor must be between text"); return; }
      const n = store.createNote({ title: `${title || "Untitled"} (part 2)`, body: after, folder, tags: parseTags(tags), color });
      setBody(before); scheduleSave({ body: before });
      success(); router.push(`/note/${n.id}`);
    } },
    { icon: note.locked ? "lock-closed" : "lock-open-outline", label: note.locked ? "Unlock note" : "Lock note", onPress: () => { setLockPin(""); setLockModal(note.locked ? "unlock" : "lock"); } },
    { icon: "share-outline", label: "Share", onPress: () => Share.share({ message: `# ${title || "Untitled"}\n\n${body}` }).catch(() => {}) },
    { icon: "document-text-outline", label: "Export Markdown", onPress: exportMarkdown },
    { icon: "book-outline", label: readingMode ? "Exit reading" : "Reading mode", onPress: () => { setReadingMode((v) => !v); setReadZoom(1); } },
    { icon: typewriter ? "contract" : "contract-outline", label: typewriter ? "Exit typewriter" : "Typewriter mode", onPress: () => setTypewriter((v) => !v) },
    { icon: "list", label: "Note outline", onPress: () => setOutlineOpen(true) },
    { icon: "color-palette-outline", label: "Page color", onPress: () => setShowMeta(true) },
    { icon: "document-outline", label: "Copy as plain text", onPress: () => { Clipboard.setStringAsync(`# ${title || "Untitled"}\n\n${body}`).catch(() => {}); success(); } },
    { icon: "clipboard-outline", label: "Paste as Markdown", onPress: async () => {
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
    { icon: "code-slash-outline", label: "Copy as HTML", onPress: () => {
      Clipboard.setStringAsync(noteToHtml(title || "Untitled", body)).catch(() => {});
      success();
    } },
    { icon: "document-outline", label: "Export HTML", onPress: () => exportHtml() },
    { icon: "logo-markdown", label: "Export Obsidian (.md)", onPress: () => exportObsidian() },
    ...(images.length > 0 ? [{ icon: "archive-outline", label: "Export images (.zip)", onPress: () => exportImagesZip() }] : []),
    { icon: "time-outline", label: "Revision history", onPress: () => setShowHistory((v) => !v) },
    { icon: focusMode ? "scan-outline" : "scan", label: focusMode ? "Exit focus" : "Focus mode", onPress: () => setFocusMode((v) => !v) },
    { icon: "search", label: "Find in note", onPress: () => setFindOpen((v) => !v) },
    { icon: "arrow-back", label: "Previous note", onPress: () => stepNote(-1) },
    { icon: "arrow-forward", label: "Next note", onPress: () => stepNote(1) },
    { icon: note?.archivedAt ? "archive" : "archive-outline", label: note?.archivedAt ? "Unarchive" : "Archive", onPress: () => { store.archiveNote(id, !note?.archivedAt); success(); router.back(); } },
    { icon: note?.incognito ? "eye-off" : "eye-outline", label: note?.incognito ? "Incognito: on" : "Make incognito", onPress: () => { store.updateNote(id, { incognito: !note?.incognito }); success(); } },
    { icon: "trash-outline", label: "Move to Trash", danger: true, onPress: () => Alert.alert("Move to Trash?", "You can restore it later.", [
      { text: "Cancel", style: "cancel" },
      { text: "Trash", style: "destructive", onPress: () => { persistAll(); store.trashNote(id); success(); router.back(); } },
    ]) },
  ];

  const fileEditable = !!(note?.filePath && isTextKind(note.fileKind ?? kindOf(note.fileName ?? "")));
  if (note?.filePath && !fileEditable) {
    return (
      <View style={[styles.root, { backgroundColor: t.bg }]}>
        <View style={[styles.header, { backgroundColor: t.sidebar, borderBottomColor: t.border }]}>
          <Pressable onPress={() => { persistAll(); router.back(); }} hitSlop={8} style={styles.hbtn}>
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
          <CodeViewer uri={note.filePath} />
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
        <Pressable style={{ flex: 1 }} onPress={() => {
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
          <View style={{ transform: [{ scale: readZoom }], transformOrigin: "top left" }}><MarkdownView body={body} fontSize={17} /></View>
        </ScrollView>
        </Pressable>
        <Animated.View style={{ position: "absolute", top: 50, right: 14, opacity: exitAnim, transform: [{ scale: exitAnim.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }], pointerEvents: showExitBtn ? "auto" : "none" }}>
          <Pressable onPress={() => { persistAll(); setReadingMode(false); }} hitSlop={10}
            style={{ padding: 8, backgroundColor: t.card, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border }}>
            <Ionicons name="contract-outline" size={18} color={t.text} />
          </Pressable>
        </Animated.View>
      </View>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: t.bg }]}>
      {/* header */}
      {!focusMode && <View style={[styles.header, { backgroundColor: t.sidebar, borderBottomColor: t.border }]}>
        <Pressable onPress={() => { persistAll(); router.back(); }} hitSlop={8} style={styles.hbtn}>
          <Ionicons name="chevron-back" size={22} color={t.accent} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: t.sub }]} numberOfLines={1}>
          {title || "Untitled"}
        </Text>
        {recording && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: t.danger, marginRight: 6 }} />}{saving ? <Text style={{ color: t.sub, fontSize: 11, marginRight: 2 }}>Saving…</Text> : savedFlash ? <Text style={{ color: t.accent, fontSize: 11, fontWeight: "700", marginRight: 2 }}>Saved</Text> : null}
        {audioFile && !recording && <VoiceWidget uri={audioFile.path} t={t} />}
        {store.prefs.wordGoal > 0 && (
          <Text style={{ color: wordStats.words >= store.prefs.wordGoal ? t.accent : t.sub, fontSize: 10, marginRight: 6, fontVariant: ["tabular-nums"] }}>
            {wordStats.words}/{store.prefs.wordGoal}
          </Text>
        )}
        <Pressable onPress={saveNow} hitSlop={8} style={styles.hbtn}>
          <Ionicons name="checkmark-circle" size={20} color={t.accent} />
        </Pressable>
        <Pressable onPress={() => setMenuOpen((v) => !v)} hitSlop={8} style={styles.hbtn}>
          <Ionicons name="ellipsis-vertical" size={20} color={menuOpen ? t.accent : t.text} />
        </Pressable>
      </View>}

      {/* floating exit button in focus mode */}
      {focusMode && (
        <Pressable onPress={() => setFocusMode(false)} hitSlop={10} style={{ position: "absolute", top: 54, right: 12, zIndex: 20, padding: 8 }}>
          <Ionicons name="contract-outline" size={20} color={t.sub} />
        </Pressable>
      )}

      {/* markdown toolbar — collapsed to a single toggle icon by default */}
      {!focusMode && <View style={[styles.mdBar, { backgroundColor: t.sidebar, borderBottomColor: t.border }]}>
        <Pressable onPress={() => setFmtOpen((v) => !v)} hitSlop={6} style={styles.mdBtn}>
          <Ionicons name={fmtOpen ? "chevron-down" : "text-outline"} size={17} color={t.text} />
        </Pressable>
        {fmtOpen && (<>
        {([["B","**","bold"],["I","*","italic"],["S","~~","strike"],["</>","`","code"],["H","## ","heading"],["•-","- ","bullet"],["1.","1. ","numbered"],["☐","- [ ] ","checklist"],["—","---\n","rule"],["⊞","__TABLE__","table"]] as const).map(([label, syntax, help]) => (
          <Pressable key={label} onPress={() => applyMarkdown(syntax)} hitSlop={6} style={styles.mdBtn}>
            <Text style={{ color: t.text, fontSize: 14, fontWeight: "700" }}>{label}</Text>
          </Pressable>
        ))}
        <Pressable onPress={insertDate} hitSlop={6} style={styles.mdBtn}>
          <Ionicons name="calendar-outline" size={17} color={t.text} />
        </Pressable>
        <Pressable onPress={clearFormat} hitSlop={6} style={styles.mdBtn}>
          <Ionicons name="remove-circle-outline" size={16} color={t.sub} />
        </Pressable>
        <Pressable onPress={pickImages} hitSlop={6} style={styles.mdBtn}>
          <Ionicons name="image-outline" size={17} color={t.text} />
        </Pressable>
        <Pressable onPress={attachFile} hitSlop={6} style={styles.mdBtn}>
          <Ionicons name="attach-outline" size={17} color={t.text} />
        </Pressable>
        <Pressable onPress={toggleRecording} hitSlop={6} style={styles.mdBtn}>
          <Ionicons name={recording ? "stop-circle" : "mic-outline"} size={17} color={recording ? t.danger : t.text} />
        </Pressable>
        {recording && (<>
          {recWave.length > 2 && (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 2, height: 18 }}>
              {recWave.slice(-24).map((v, i) => <View key={i} style={{ width: 3, height: 4 + v * 14, borderRadius: 1.5, backgroundColor: t.danger }} />)}
            </View>
          )}
          <Text style={{ color: t.danger, fontSize: 11, fontVariant: ["tabular-nums"], alignSelf: "center" }}>
            {Math.floor(recSecs / 60)}:{String(recSecs % 60).padStart(2, "0")}{recPaused ? " ‖" : " ●"}
          </Text>
          <Pressable onPress={toggleRecPause} hitSlop={6} style={styles.mdBtn}>
            <Ionicons name={recPaused ? "play" : "pause"} size={15} color={t.text} />
          </Pressable>
          <Pressable onPress={cancelRecording} hitSlop={6} style={styles.mdBtn}>
            <Ionicons name="trash-outline" size={15} color={t.danger} />
          </Pressable>
        </>)}
        </>)}
      </View>}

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
            <PressableScale key={label} onPress={() => {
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
          <TextInput value={findQuery} onChangeText={(v) => { setFindQuery(v); setFindIdx(0); }} placeholder="Find in note" placeholderTextColor={t.sub}
            style={{ flex: 1, color: t.text, fontSize: 14, paddingVertical: 4 }} autoFocus />
          <Text style={{ color: t.sub, fontSize: 12 }}>{findMatches.length ? `${(findIdx % findMatches.length) + 1}/${findMatches.length}` : "0"}</Text>
          <Pressable onPress={() => jumpToMatch(findIdx - 1)} hitSlop={8}><Ionicons name="chevron-up" size={18} color={t.text} /></Pressable>
          <Pressable onPress={() => jumpToMatch(findIdx + 1)} hitSlop={8}><Ionicons name="chevron-down" size={18} color={t.text} /></Pressable>
          <Pressable onPress={() => setFindOpen(false)} hitSlop={8}><Ionicons name="close" size={18} color={t.sub} /></Pressable>
        </View>
      )}

      {/* floating selection format bar */}
      {!preview && !focusMode && selection.end > selection.start && (
        <View style={{ flexDirection: "row", justifyContent: "center", paddingVertical: 4, backgroundColor: t.sidebar, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }}>
          {([["B","**"],["I","*"],["S","~~"],["</>","`"],["🔗","[", "]"]] as const).map(([label, syntax]) => (
            <Pressable key={label} onPress={() => applyMarkdown(label === "🔗" ? "[](url)" : syntax)} hitSlop={6} style={styles.mdBtn}>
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
          {(folder || tags.trim() || color) && (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 10, alignItems: "center" }}>
              {folder ? <View style={{ flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: t.accent + "18", borderRadius: 12, paddingHorizontal: 8, paddingVertical: 3 }}><Ionicons name="folder-outline" size={11} color={t.accent} /><Text style={{ color: t.accent, fontSize: 11 }}>{folder}</Text></View> : null}
              {color ? <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: NOTE_COLORS[color] ?? t.sub, borderWidth: 1, borderColor: t.border }} /> : null}
              {tags.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 4).map((tag) => <Text key={tag} style={{ color: t.sub, fontSize: 11 }}>#{tag}</Text>)}
            </View>
          )}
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
          <TextInput
            style={[styles.titleInput, { color: t.text, fontSize: 22 * scale }]}
            placeholder="Title"
            placeholderTextColor={t.sub}
            value={title}
            onChangeText={(v) => { setTitle(v); scheduleSave({ title: v }); }}
          />
          {preview ? (
            <View style={styles.bodyInput}>
              {body.trim() ? <MarkdownView body={body} onToggleCheck={toggleCheck} fontSize={16} focusPara={paraFocus ? Math.max(0, body.slice(0, selection.start).split(/\n\s*\n/).length - 1) : -1} /> : <Text style={{ color: t.sub }}>Nothing to preview</Text>}
            </View>
          ) : (
            <TextInput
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

        {files.length > 0 && (
          <View style={{ marginTop: 12, gap: 6 }}>
            {files.map((f) => (
              <View key={f.id} style={[styles.fileRow, { backgroundColor: t.sidebar, borderColor: t.border }]}>
                <Ionicons name="document-outline" size={16} color={t.accent} />
                <Text style={{ color: t.text, fontSize: 13, flex: 1 }} numberOfLines={1}>{f.name}</Text>
                {isAudioKind(f.mime ?? kindOf(f.name)) && <FileAudioPlay uri={f.path} t={t} />}
                <Pressable onPress={async () => { try { if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(f.path); } catch {} }} hitSlop={6} style={styles.mdBtn}>
                  <Ionicons name="share-outline" size={15} color={t.sub} />
                </Pressable>
                <Pressable onPress={() => removeFile(f.id)} hitSlop={6} style={styles.mdBtn}>
                  <Ionicons name="close" size={15} color={t.danger} />
                </Pressable>
              </View>
            ))}
          </View>
        )}
        {images.length > 0 && <PhotoGrid images={images} onOpen={(i) => { setViewerIdx(i); setViewerImg(images[i]); }} onRemove={removeImage} onShare={shareImage} t={t} />}
        <View style={{ alignItems: "center", marginTop: 14, gap: 4 }}>
          <Text style={{ color: t.sub, fontSize: 10, fontWeight: "700", letterSpacing: 1, textTransform: "uppercase" }}>∑ stats</Text>
          <Text style={{ color: t.sub, fontSize: 11 }}>
            {wordStats.words} words · {nerdStats.uniq} unique · avg {nerdStats.avgLen} chars/word · longest {nerdStats.longest}
          </Text>
          <Text style={{ color: t.sub, fontSize: 11 }}>
            {body.length} chars · {nerdStats.bytes} B utf-8 · {body.split("\n").length} lines · {nerdStats.paragraphs} ¶
          </Text>
          <Text style={{ color: t.sub, fontSize: 11 }}>
            {nerdStats.headings} headings · {nerdStats.lists} list items · {nerdStats.codeBlocks} code blocks · {nerdStats.tables} table{nerdStats.tables === 1 ? "" : "s"} · {nerdStats.checkboxes} ☐
          </Text>
          {nerdStats.top.length > 0 && (
            <Text style={{ color: t.accent, fontSize: 10 }}>top: {nerdStats.top.join(" · ")}</Text>
          )}
          <Text style={{ color: t.sub, fontSize: 10, marginTop: 2 }}>
            {wordStats.mins} min read · edited {new Date(note.updatedAt).toLocaleString()}
          </Text>
        </View>
        {/* revision history sheet */}
        <Modal visible={showHistory} transparent animationType="fade" onRequestClose={() => setShowHistory(false)}>
          <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "center", padding: 32 }} onPress={() => setShowHistory(false)}>
            <Pressable style={{ backgroundColor: t.card, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, padding: 8, maxHeight: "60%" }} onPress={(e) => e.stopPropagation()}>
              <Text style={{ color: t.sub, fontSize: 11, fontWeight: "700", letterSpacing: 1, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 4 }}>REVISION HISTORY</Text>
              <ScrollView>
                {(store.revisionsFor(note?.id ?? "")).length === 0 && <Text style={{ color: t.sub, fontSize: 13, padding: 12 }}>No revisions yet — they&apos;re saved automatically as you edit.</Text>}
                {(store.revisionsFor(note?.id ?? "")).map((r) => (
                  <View key={r.ts}>
                    <View style={{ flexDirection: "row", alignItems: "center" }}>
                      <PressableScale onPress={() => {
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
                      <Pressable onPress={() => setDiffRev(diffRev?.ts === r.ts ? null : r)} hitSlop={8} style={{ padding: 8 }}>
                        <Ionicons name="git-compare-outline" size={15} color={diffRev?.ts === r.ts ? t.accent : t.sub} />
                      </Pressable>
                      <Pressable onPress={() => store.pinRevision(note?.id ?? "", r.ts)} hitSlop={8} style={{ padding: 8 }}>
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
        <Modal visible={mergePicker} transparent animationType="fade" onRequestClose={() => setMergePicker(false)}>
          <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "center", padding: 32 }} onPress={() => setMergePicker(false)}>
            <Pressable style={{ backgroundColor: t.card, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, padding: 8, maxHeight: "60%" }} onPress={(e) => e.stopPropagation()}>
              <Text style={{ color: t.sub, fontSize: 11, fontWeight: "700", letterSpacing: 1, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 4 }}>MERGE NOTE INTO THIS ONE</Text>
              <ScrollView>
                {store.activeNotes().filter((n) => n.id !== id && !n.deletedAt && !n.fileName).slice(0, 50).map((n) => (
                  <PressableScale key={n.id} onPress={() => {
                    const merged = `${body.trim()}\n\n---\n\n${n.body}`;
                    const mergedTags = [...new Set([...parseTags(tags), ...n.tags])].slice(0, 10).join(", ");
                    setBody(merged); setTags(mergedTags);
                    scheduleSave({ body: merged, tags: parseTags(mergedTags) });
                    store.trashNote(n.id); setMergePicker(false); success();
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
        <Modal visible={tplOpen} transparent animationType="fade" onRequestClose={() => setTplOpen(false)}>
          <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "center", padding: 32 }} onPress={() => setTplOpen(false)}>
            <Pressable style={{ backgroundColor: t.card, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, padding: 8, maxHeight: "60%" }} onPress={(e) => e.stopPropagation()}>
              <Text style={{ color: t.sub, fontSize: 11, fontWeight: "700", letterSpacing: 1, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 4 }}>INSERT TEMPLATE</Text>
              <ScrollView>
                {[...TEMPLATES_ED, ...store.prefs.customTemplates.map((ct) => ({ name: ct.name, icon: "star-outline", body: ct.body }))].map((tp) => (
                  <PressableScale key={tp.name} onPress={() => {
                    setTplOpen(false);
                    const next = body ? body.replace(/\s+$/, "\n\n") + tp.body : tp.body;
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
        <Modal visible={lockModal !== null} transparent animationType="fade" onRequestClose={() => setLockModal(null)}>
          <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)", alignItems: "center", justifyContent: "center", padding: 24 }} onPress={() => setLockModal(null)}>
            <Pressable style={{ width: "100%", borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, backgroundColor: t.card, padding: 20 }} onPress={(e) => e.stopPropagation()}>
              <Text style={{ color: t.text, fontSize: 16, fontWeight: "600", marginBottom: 12 }}>
                {lockModal === "unlock" ? "Unlock note" : "Lock note"}
              </Text>
              <TextInput style={{ borderWidth: 1, borderRadius: 10, borderColor: t.border, paddingHorizontal: 12, paddingVertical: 10, color: t.text, fontSize: 16, letterSpacing: 4 }}
                value={lockPin} onChangeText={(v) => setLockPin(v.replace(/[^0-9]/g, "").slice(0, 8))}
                keyboardType="number-pad" secureTextEntry placeholder="PIN (4-8 digits)" placeholderTextColor={t.sub} />
              <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 10, marginTop: 14 }}>
                <Pressable onPress={() => setLockModal(null)} style={{ paddingVertical: 8, paddingHorizontal: 14 }}><Text style={{ color: t.sub }}>Cancel</Text></Pressable>
                <Pressable onPress={async () => {
                  const h = await hashPasscode(lockPin, store.prefs.pinSalt);
                  if (lockModal === "lock") {
                    if (lockPin.length < 4) { return; }
                    store.updateNote(id, { locked: true, pinHash: h });
                    setNoteUnlocked(true); setLockModal(null); success();
                  } else {
                    if (h === (note.pinHash || store.prefs.passcodeHash)) {
                      store.updateNote(id, { locked: false, pinHash: "" });
                      setNoteUnlocked(true); setLockModal(null); success();
                    }
                  }
                }} style={{ paddingVertical: 8, paddingHorizontal: 14 }}><Text style={{ color: t.accent, fontWeight: "600" }}>Save</Text></Pressable>
              </View>
            </Pressable>
          </Pressable>
        </Modal>

        {/* note outline sheet */}
      <Modal visible={outlineOpen} transparent animationType="slide" onRequestClose={() => setOutlineOpen(false)}>
        <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "flex-end" }} onPress={() => setOutlineOpen(false)}>
          <Pressable style={{ backgroundColor: t.bg, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, maxHeight: "60%" }} onPress={(e) => e.stopPropagation()}>
            <Text style={{ color: t.sub, fontSize: 11, fontWeight: "700", letterSpacing: 1, marginBottom: 10 }}>OUTLINE</Text>
            <ScrollView>
              {body.split("\n").map((l, i) => {
                const m = /^(#{1,4})\s+(.*)$/.exec(l.trim());
                if (!m) return null;
                const lvl = m[1].length;
                return <Pressable key={i} onPress={() => { setOutlineOpen(false); const pos = body.split("\n").slice(0, i).join("\n").length + i; setSelection({ start: pos, end: pos }); }} style={{ paddingVertical: 8, paddingLeft: (lvl - 1) * 14 }}>
                  <Text style={{ color: lvl <= 2 ? t.text : t.sub, fontSize: lvl === 1 ? 16 : 14, fontWeight: lvl <= 2 ? "700" : "500" }}>{m[2]}</Text>
                </Pressable>;
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {/* fullscreen image viewer */}
      <Modal visible={viewerImg !== null} transparent animationType="fade" onRequestClose={() => setViewerImg(null)}>
        <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.9)" }} onPress={() => setViewerImg(null)}>
          <FlatList
            horizontal pagingEnabled showsHorizontalScrollIndicator={false}
            data={images} keyExtractor={(u, i) => i + u.slice(0, 24)}
            initialScrollIndex={viewerIdx}
            getItemLayout={(_, i) => ({ length: Dimensions.get("window").width, offset: Dimensions.get("window").width * i, index: i })}
            onMomentumScrollEnd={(e) => { const i = Math.round(e.nativeEvent.contentOffset.x / Dimensions.get("window").width); setViewerIdx(i); }}
            renderItem={({ item }) => (
              <Pressable style={{ width: Dimensions.get("window").width, height: "100%", alignItems: "center", justifyContent: "center" }} onPress={(e) => e.stopPropagation()}>
                <Image source={{ uri: item }} style={{ width: "92%", height: "72%", resizeMode: "contain" }} resizeMode="contain" />
              </Pressable>
            )}
          />
          <Text style={{ position: "absolute", bottom: 30, alignSelf: "center", color: "#fff", fontSize: 12, backgroundColor: "rgba(0,0,0,0.5)", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 }}>{viewerIdx + 1} / {images.length}</Text>
          <Pressable onPress={(e) => { e.stopPropagation(); setViewerMenu((v) => !v); }} style={{ position: "absolute", top: 48, right: 16, backgroundColor: "rgba(0,0,0,0.55)", borderRadius: 20, padding: 10 }} hitSlop={8}>
            <Ionicons name="ellipsis-vertical" size={20} color="#fff" />
          </Pressable>
          {viewerMenu && (
            <View style={{ position: "absolute", top: 90, right: 16, backgroundColor: "rgba(30,30,30,0.95)", borderRadius: 12, padding: 6, minWidth: 160 }}>
              {([
                { icon: "share-outline", label: "Share photo", fn: () => { const u = images[viewerIdx]; if (u) shareImage(u); } },
                { icon: "copy-outline", label: "Copy image", fn: () => { const u = images[viewerIdx]; if (u?.startsWith("data:")) Clipboard.setStringAsync(u).catch(() => {}); } },
                { icon: "trash-outline", label: "Delete photo", danger: true, fn: () => { removeImage(viewerIdx); setViewerImg(null); } },
              ] as any[]).map((a) => (
                <PressableScale key={a.label} onPress={() => { setViewerMenu(false); a.fn(); }} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 11, borderRadius: 8 }}>
                  <Ionicons name={a.icon} size={16} color={a.danger ? "#F87171" : "#E2E8F0"} />
                  <Text style={{ color: a.danger ? "#F87171" : "#E2E8F0", fontSize: 14 }}>{a.label}</Text>
                </PressableScale>
              ))}
            </View>
          )}
        </Pressable>
      </Modal>

      {/* overflow actions menu — right-side popup */}
      <Modal visible={menuOpen} transparent animationType="fade" onRequestClose={() => setMenuOpen(false)}>
        <View style={{ flex: 1 }}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setMenuOpen(false)} />
          <View style={{ position: "absolute", top: 104, right: 8 }}>
            <PopIn>
            <ScrollView style={[styles.menuPanel, { backgroundColor: t.card, borderColor: t.border, maxHeight: Dimensions.get("window").height * 0.65 }]}
              contentContainerStyle={{ paddingVertical: 4 }} showsVerticalScrollIndicator={false}>
              {/* eslint-disable-next-line react-hooks/refs -- menuItems is render data, not a ref */}
              {menuItems.map((m) => (
                <Pressable key={m.label} onPress={() => { setMenuOpen(false); m.onPress(); }} style={styles.menuItem}>
                  <Ionicons name={m.icon as any} size={17} color={m.danger ? t.danger : t.text} />
                  <Text style={{ color: m.danger ? t.danger : t.text, fontSize: 14, flex: 1 }}>{m.label}</Text>
                </Pressable>
              ))}
            </ScrollView>
            </PopIn>
          </View>
        </View>
      </Modal>

      {/* new folder modal */}
        <Modal visible={folderModal} transparent animationType="fade" onRequestClose={() => setFolderModal(false)}>
          <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)", alignItems: "center", justifyContent: "center", padding: 24 }} onPress={() => setFolderModal(false)}>
            <Pressable style={{ width: "100%", borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, backgroundColor: t.card, padding: 18 }} onPress={(e) => e.stopPropagation()}>
              <Text style={{ color: t.text, fontSize: 16, fontWeight: "600", marginBottom: 10 }}>New Folder</Text>
              <TextInput style={{ borderWidth: 1, borderRadius: 10, borderColor: t.border, paddingHorizontal: 12, paddingVertical: 10, color: t.text, fontSize: 15 }}
                placeholder="Folder name" placeholderTextColor={t.sub} value={folderName} onChangeText={setFolderName} autoFocus />
              <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 10, marginTop: 14 }}>
                <Pressable onPress={() => setFolderModal(false)} style={{ paddingVertical: 8, paddingHorizontal: 14 }}><Text style={{ color: t.sub }}>Cancel</Text></Pressable>
                <Pressable onPress={() => {
                  const name = folderName.trim();
                  if (!name) return;
                  store.addFolder(name);
                  setFolder(name); store.updateNote(id, { folder: name });
                  setFolderName(""); setFolderModal(false);
                }} style={{ paddingVertical: 8, paddingHorizontal: 14 }}><Text style={{ color: t.accent, fontWeight: "600" }}>Create</Text></Pressable>
              </View>
            </Pressable>
          </Pressable>
        </Modal>

        {showMeta && (
          <View style={[styles.meta, { backgroundColor: t.card, borderColor: t.border }]}>
            <Text style={[styles.metaLabel, { color: t.sub }]}>FOLDER</Text>
            <View style={styles.chipRow}>
              {["", ...store.folderNames()].map((f) => (
                <Pressable key={f || "none"} onPress={() => { setFolder(f); store.updateNote(id, { folder: f }); }}
                  style={[styles.chip, { borderColor: f === folder ? t.accent : t.border, backgroundColor: f === folder ? t.accent + "22" : "transparent" }]}>
                  <Text style={{ color: folder === f ? t.accent : t.text, fontSize: 13 }}>{f || "None"}</Text>
                </Pressable>
              ))}
              <Pressable onPress={() => setFolderModal(true)} style={[styles.chip, { borderColor: t.border, borderStyle: "dashed" }]}>
                <Text style={{ color: t.sub, fontSize: 13 }}>+ New</Text>
              </Pressable>
            </View>

            <Text style={[styles.metaLabel, { color: t.sub, marginTop: 14 }]}>TAGS (comma separated)</Text>
            <TextInput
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
                    <Pressable key={tg} onPress={() => {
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

            <Pressable onPress={() => {
              Alert.alert("Save as template", "Save current body as a reusable template?", [
                { text: "Cancel", style: "cancel" },
                { text: "Save", onPress: () => {
                  const name = (title || "Template").slice(0, 30);
                  const tpls = [...store.prefs.customTemplates.filter((x) => x.name !== name), { name, body }];
                  store.setPrefs({ customTemplates: tpls.slice(-10) });
                } },
              ]);
            }} style={{ marginTop: 14, alignSelf: "flex-start" }}>
              <Text style={{ color: t.accent, fontSize: 13, fontWeight: "600" }}>+ Save body as template</Text>
            </Pressable>
            <Text style={[styles.metaLabel, { color: t.sub, marginTop: 14 }]}>REMINDER</Text>
            {note?.remindAt != null && (
              <View style={{ flexDirection: "row", gap: 8, marginTop: 6 }}>
                {([["daily","Daily"],["weekly","Weekly"]] as const).map(([v,label]) => (
                  <Pressable key={v} onPress={async () => {
                    const rep = note?.remindRepeat === v ? null : v;
                    store.updateNote(id, { remindRepeat: rep });
                    await cancelReminder(note!.id); await scheduleReminder({ ...note!, remindRepeat: rep });
                  }} style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, borderWidth: 1, borderColor: note?.remindRepeat === v ? t.accent : t.border }}>
                    <Text style={{ color: note?.remindRepeat === v ? t.accent : t.sub, fontSize: 11, fontWeight: "600" }}>{label}</Text>
                  </Pressable>
                ))}
              </View>
            )}
            <Pressable onPress={async () => { const nn = !note?.remindSilent; store.updateNote(id, { remindSilent: nn }); if (note?.remindAt) { await cancelReminder(note.id); await scheduleReminder({ ...note, remindSilent: nn }); } }} style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 6 }}>
              <Ionicons name={note?.remindSilent ? "checkmark-circle" : "ellipse-outline"} size={16} color={note?.remindSilent ? t.accent : t.sub} />
              <Text style={{ color: t.sub, fontSize: 13 }}>Silent notification</Text>
            </Pressable>
            <View style={styles.chipRow}>
              {reminderPresets.map((r) => (
                <Pressable key={r.label} onPress={async () => {
                  const ts = r.ts;
                  setRemindAt(ts);
                  store.updateNote(id, { remindAt: ts });
                  if (ts) {
                    if (await ensurePermission()) {
                      const n = { ...store.note(id)!, remindAt: ts };
                      await scheduleReminder(n);
                    }
                  } else {
                    await cancelReminder(id);
                  }
                }} style={[styles.chip, { borderColor: remindAt === r.ts ? t.accent : t.border, backgroundColor: remindAt === r.ts ? t.accent + "22" : "transparent" }]}>
                  <Text style={{ color: remindAt === r.ts ? t.accent : t.text, fontSize: 13 }}>{r.label}</Text>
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
                  <Pressable key={m} onPress={() => {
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
                    <Pressable key={n.id} onPress={() => { setShowMeta(false); router.push(`/note/${n.id}`); }}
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
                <Pressable key={k} onPress={() => { setColor(k); store.updateNote(id, { color: k }); }}
                  style={[styles.swatch, { backgroundColor: NOTE_COLORS[k], borderColor: color === k ? t.accent : t.border, borderWidth: color === k ? 2 : 1 }]} />
              ))}
            </View>
          </View>
        )}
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
        const dest = `${dir}${Date.now()}-${a.name.replace(/[^\w.-]/g, "_")}`;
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
    if (f) await FileSystem.deleteAsync(f.path, { idempotent: true }).catch(() => {});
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

  function clearFormat() {
    const { start, end } = selection;
    const sel = body.slice(start, end);
    const cleaned = sel.replace(/\*\*|\*|~~|`|^#+\s|^-\s|^\d+\.\s/gm, "");
    const next = body.slice(0, start) + cleaned + body.slice(end);
    setBody(next); scheduleSave({ body: next });
    setSelection({ start, end: start + cleaned.length });
  }

  function insertDate() {
    const stamp = new Date().toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
    const { start, end } = selection;
    const ins = stamp + " ";
    const next = body.slice(0, start) + ins + body.slice(end);
    setBody(next); scheduleSave({ body: next });
    setSelection({ start: start + ins.length, end: start + ins.length });
  }
  async function pickImages() {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.8, base64: true, allowsMultipleSelection: true, selectionLimit: 30 });
    if (res.canceled || !res.assets?.length) return;
    const isJournal = folder === JOURNAL_FOLDER;
    const MAXB = 2 * 1024 * 1024;
    const picked = res.assets.filter((a) => !isJournal || (a.base64 ? a.base64.length * 0.75 : 0) <= MAXB);
    if (isJournal && picked.length < res.assets.length) Alert.alert("Journal limit", "Some photos skipped — journal attachments must be under 2 MB.");
    // store images on disk, not as base64 in AsyncStorage (prevents SQLITE_FULL)
    const uris: string[] = [];
    for (const a of picked.slice(0, 30 - images.length)) {
      try {
        uris.push(a.base64 ? await saveImageToDisk(a.base64) : a.uri);
      } catch {}
    }
    const next = [...images, ...uris].slice(0, 30);
    setImages(next);
    store.updateNote(id, { images: next, files });
  }
  function removeImage(i: number) {
    const next = images.filter((_, x) => x !== i);
    setImages(next);
    store.updateNote(id, { images: next, files });
  }

  function applyMarkdown(syntax: string) {
    const { start, end } = selection;
    const sel = body.slice(start, end);
    let next: string;
    if (["## ", "- ", "1. ", "- [ ] "].includes(syntax)) {
      // line-prefix syntaxes: insert at start of current line
      const lineStart = body.lastIndexOf("\n", start - 1) + 1;
      next = body.slice(0, lineStart) + syntax + body.slice(lineStart);
      setBody(next); scheduleSave({ body: next });
      setSelection({ start: start + syntax.length, end: end + syntax.length });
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
  return s.split(",").map((t) => t.trim()).filter(Boolean).slice(0, 10);
}

/** Markdown-lite → semantic HTML (inline formatting, headings, lists, quotes, code, tables, images, links). */
export function noteToHtml(title: string, body: string): string {
  const esc = (x: string) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const inline = (x: string): string => esc(x)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/~~([^~]+)~~/g, "<del>$1</del>")
    .replace(/==([^=]+)==/g, "<mark>$1</mark>")
    .replace(/\*([^*\n]+)\*/g, "<em>$1</em>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\[([^\]]+)\]\(([^)\s]+)[^)]*\)/g, '<a href="$2">$1</a>');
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
    if (img) { closeLists(); out.push(`<figure><img src="${esc(img[2])}" alt="${esc(img[1])}"/></figure>`); i++; continue; }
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
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, paddingTop: 50, paddingBottom: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  hbtn: { padding: 8 },
  menuPanel: { borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, minWidth: 200, paddingVertical: 4, elevation: 12 },
  menuItem: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 11 },
  headerTitle: { flex: 1, fontSize: 14, marginLeft: 6 },
  page: { padding: 4, minHeight: 320 },
  titleInput: { fontSize: 22, fontWeight: "700", marginBottom: 12, fontFamily: "RamaDefault" },
  bodyInput: { fontSize: 16, lineHeight: 24, minHeight: 220, fontFamily: "RamaDefault" },
  meta: { marginTop: 14, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, padding: 14 },
  metaLabel: { fontSize: 11, fontWeight: "700", letterSpacing: 0.8, marginBottom: 6 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5 },
  metaInput: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, fontSize: 14 },
  swatch: { width: 28, height: 28, borderRadius: 14 },
  mdBar: { flexDirection: "row", gap: 2, paddingHorizontal: 10, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth },
  mdBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  imgRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  imgWrap: { position: "relative" },
  imgThumb: { width: 84, height: 84, borderRadius: 10 },
  imgDel: { position: "absolute", top: -6, right: -6, backgroundColor: "white", borderRadius: 10 },
  fileRow: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 10, paddingVertical: 8 },
});


let PdfLib: any = null;
try {  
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
function CodeViewer({ uri }: { uri: string }) {
  const t = useTheme();
  const [lines, setLines] = useState<string[] | null>(null);
  useEffect(() => { readText(uri).then((txt) => setLines(txt.split("\n"))); }, [uri]);
  if (!lines) return <ActivityIndicator color="#64748B" />;
  return <ScrollView horizontal contentContainerStyle={{ padding: 12 }}>
    {lines.map((l, i) => (
      <Text key={i} style={{ fontFamily: "Menlo", fontSize: 12, lineHeight: 18, color: t.text }}>
        <Text style={{ color: t.sub, marginRight: 10 }}>{String(i + 1).padStart(3)}</Text>
        {l.split(CODE_RE).map((part, j) => {
          const isKw = /^(const|let|var|function|return|if|else|for|while|import|export|from|class|def|try|catch|async|await|new|true|false|null|undefined|SELECT|FROM|WHERE|INSERT|INTO|VALUES)$/.test(part);
          const isStr = /^["']/.test(part);
          const isCom = /^[/#]/.test(part);
          const isNum = /^\d+$/.test(part);
          return <Text key={j} style={{ color: isKw ? "#C084FC" : isStr ? "#4ADE80" : isCom ? "#64748B" : isNum ? "#FBBF24" : t.text }}>{part}</Text>;
        })}
        {"\n"}
      </Text>
    ))}
  </ScrollView>;
}

function SketchFileViewer({ uri }: { uri: string }) {
  const [strokes, setStrokes] = useState<Stroke[] | null>(null);
  useEffect(() => { loadSketch(uri).then(setStrokes); }, [uri]);
  if (strokes === null) return <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}><ActivityIndicator color="#64748B" /></View>;
  return <SketchCanvas strokes={strokes} color="#000" width={0} />;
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


function VoiceWidget({ uri, t }: { uri: string; t: any }) {
  const player = useAudioPlayer({ uri });
  const status = useAudioPlayerStatus(player);
  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4, marginRight: 4 }}>
      <Pressable onPress={() => { try { if (status.playing) player.pause(); else player.play(); } catch {} }} hitSlop={8} style={{ padding: 6 }}>
        <Ionicons name={status.playing ? "pause" : "play"} size={15} color={t.accent} />
      </Pressable>
      <Text style={{ color: t.sub, fontSize: 10, fontVariant: ["tabular-nums"] }}>{fmt(status.currentTime ?? 0)}/{fmt(status.duration ?? 0)}</Text>
    </View>
  );
}


function FileAudioPlay({ uri, t }: { uri: string; t: any }) {
  const player = useAudioPlayer({ uri });
  const status = useAudioPlayerStatus(player);
  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
      <Pressable onPress={() => { try { if (status.playing) player.pause(); else player.play(); } catch {} }} hitSlop={6} style={{ padding: 4 }}>
        <Ionicons name={status.playing ? "pause" : "play"} size={14} color={t.accent} />
      </Pressable>
      <Text style={{ color: t.sub, fontSize: 10, fontVariant: ["tabular-nums"] }}>{fmt(status.currentTime ?? 0)}/{fmt(status.duration ?? 0)}</Text>
    </View>
  );
}

function AudioNotePlayer({ uri }: { uri: string }) {
  const t = useTheme();
  const player = useAudioPlayer({ uri });
  const status = useAudioPlayerStatus(player);
  const [barW, setBarW] = useState(0);
  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  useEffect(() => {
    // ensure playback isn't muted by the silent switch
    setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false }).catch(() => {});
    return () => { try { player.pause(); } catch {} };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const dur = status.duration ?? 0;
  const frac = dur > 0 ? Math.min(1, (status.currentTime ?? 0) / dur) : 0;
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 32, gap: 14 }}>
      <Ionicons name="musical-notes" size={64} color={t.accent} />
      <Pressable onPress={() => { try { if (status.playing) player.pause(); else player.play(); } catch {} }}
        style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: t.accent, alignItems: "center", justifyContent: "center" }}>
        <Ionicons name={status.playing ? "pause" : "play"} size={30} color="#fff" />
      </Pressable>
      <Pressable style={{ width: "100%", height: 26, justifyContent: "center" }}
        onLayout={(e) => setBarW(e.nativeEvent.layout.width)}
        onPress={(e) => {
          if (!barW || !dur) return;
          const x = Math.min(Math.max(e.nativeEvent.locationX, 0), barW);
          try { player.seekTo((x / barW) * dur); } catch {}
        }}>
        <View style={{ height: 4, borderRadius: 2, backgroundColor: t.border, overflow: "hidden" }}>
          <View style={{ height: 4, width: `${frac * 100}%`, backgroundColor: t.accent }} />
        </View>
      </Pressable>
      <View style={{ flexDirection: "row", gap: 10 }}>
        {[0.75, 1, 1.25, 1.5, 2].map((sp) => (
          <Pressable key={sp} onPress={() => { try { (player as any).setPlaybackRate?.(sp); } catch {} }} hitSlop={6}
            style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, borderWidth: 1, borderColor: t.border }}>
            <Text style={{ color: t.sub, fontSize: 11 }}>{sp}×</Text>
          </Pressable>
        ))}
      </View>
      <Text style={{ color: t.sub, fontSize: 13, fontVariant: ["tabular-nums"] }}>{fmt(status.currentTime ?? 0)} / {fmt(dur)}</Text>
    </View>
  );
}


function PhotoGrid({ images, onOpen, onRemove, onShare, t }: { images: string[]; onOpen: (i: number) => void; onRemove: (i: number) => void; onShare?: (uri: string) => void; t: any }) {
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
                  <Pressable onPress={() => onOpen(i)} style={{ flex: 1 }}>
                    <Image source={{ uri: images[i] }} style={{ width: "100%", height: "100%" }} resizeMode="cover" />
                  </Pressable>
                  <View style={{ position: "absolute", top: 4, right: 4, flexDirection: "row", gap: 4 }}>
                    {onShare && (
                      <Pressable onPress={() => onShare(images[i])} style={{ backgroundColor: "rgba(0,0,0,0.55)", borderRadius: 10, padding: 3 }} hitSlop={6}>
                        <Ionicons name="share-outline" size={13} color="#fff" />
                      </Pressable>
                    )}
                    <Pressable onPress={() => onRemove(i)} style={{ backgroundColor: "rgba(0,0,0,0.55)", borderRadius: 10, padding: 3 }} hitSlop={6}>
                      <Ionicons name="close" size={13} color="#fff" />
                    </Pressable>
                  </View>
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
