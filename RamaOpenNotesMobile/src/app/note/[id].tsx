import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { View, Text, TextInput, Pressable, StyleSheet, Alert, Modal, Image, Keyboard, KeyboardAvoidingView, Platform, Linking, ActivityIndicator, AppState, BackHandler } from "react-native";
import { PillScrollView as ScrollView } from "../../components/PillScroll";
import { router, useLocalSearchParams, usePreventRemove } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { BottomSheet } from "../../components/BottomSheet";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import * as Clipboard from "expo-clipboard";
import * as ScreenCapture from "expo-screen-capture";
import { useStore } from "../../lib/useStore";
import { useTheme, useHeaderInset } from "../../lib/hooks";
import { SafeAreaView } from "react-native-safe-area-context";
import { NOTE_COLORS, NOTE_COLOR_KEYS } from "../../lib/noteColors";
import { AudioNotePlayer } from "../../components/note/NoteAudioPlayers";
import { NoteTasksSheet } from "../../components/note/NoteTasksSheet";
import { CsvViewer, JsonViewer, CodeViewer } from "../../components/note/AttachmentPreviews";
import { NoteAttachmentPreview, formatAttachmentSize, getAttachmentPresentation } from "../../components/note/NoteAttachmentPreview";
import { NoteImageLibrarySheet } from "../../components/note/NoteImageLibrarySheet";
import { PencilNotesModal } from "../../components/note/PencilNotesModal";
import { SubNotesSheet } from "../../components/note/SubNotesSheet";
import { CollectionsSheet } from "../../components/note/CollectionsSheet";
import { CollectionsCard } from "../../components/note/CollectionsCard";
import { isTextKind, writeFileNote, KIND_ICONS, kindOf, isAudioKind, isImageKind, saveImageToDisk, downscaleImageUri, saveImageUriToDisk } from "../../lib/fileNotes";
import { MOODS, moodTag, JOURNAL_FOLDER } from "../../lib/journal";
import { Note, NoteFile, NoteWidget, NoteWidgetTask } from "../../lib/types";
import { success, warn } from "../../lib/haptics";
import { uid } from "../../lib/id";
import { ensurePermission, scheduleReminder, cancelReminder } from "../../lib/notifications";
import { LockScreen } from "../../components/LockScreen";
import { hashPasscode, verifyPasscode, newPinSalt } from "../../lib/cryptoNotes";
import { lineDiff } from "../../lib/diff";
import { htmlToMarkdownWithImages, looksLikeHtml } from "../../lib/htmlMd";
import { createZip, b64ToBytes, bytesToB64 } from "../../lib/zip";
import { SketchCanvas, loadSketch, type Stroke } from "../sketch";
import { PressableScale } from "../../components/Animated";
import { EdgeFadeOverlay } from "../../components/EdgeFade";
import { PendingAutosave } from "../../lib/autosave";
import { expandTemplate } from "../../lib/template";
import { normalizeTags } from "../../lib/tags";
import { useSpeechToText } from "../../lib/speechToText";
import { extractNoteLinks, findBacklinks } from "../../lib/noteLinks";
import { BUILTIN_TEMPLATES } from "../../lib/templates";
import { extractInlineWidgets } from "../../lib/widgets";
import { buildTaskBackup, parseTaskBackup, taskBackupFilename } from "../../lib/taskExchange";
import { replaceInlineText } from "../../lib/inlineImages";

export default function NoteEditorScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const store = useStore();
  const t = useTheme();
  const headerInset = useHeaderInset();
  const note = store.note(id);
  const pencilNotes = [...(note?.pencilNotes ?? [])].sort((a, b) => b.updatedAt - a.updatedAt);
  const noteMemos = store.voiceMemos.filter((memo) => memo.noteId === id).sort((a, b) => b.createdAt - a.createdAt);
  const openMemos = () => {
    Keyboard.dismiss();
    router.push({ pathname: "/voice", params: { note: id } });
  };
  const legacyWidgetMigration = React.useMemo(() => extractInlineWidgets(note?.body ?? "", uid), [note?.body]);
  const legacyHtmlMigration = React.useMemo(
    () => looksLikeHtml(legacyWidgetMigration.body)
      ? htmlToMarkdownWithImages(legacyWidgetMigration.body, note?.images ?? [])
      : null,
    [legacyWidgetMigration.body, note?.images],
  );
  const initialBody = legacyHtmlMigration?.body ?? legacyWidgetMigration.body;
  const [title, setTitle] = useState(note?.title ?? "");
  const [attachmentPreview, setAttachmentPreview] = useState<NoteFile | null>(null);
  const [fileOpts, setFileOpts] = useState<NoteFile | null>(null);
  const [renamingFile, setRenamingFile] = useState<NoteFile | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [renameError, setRenameError] = useState("");
  const [body, setBody] = useState(initialBody);
  const [widgets, setWidgets] = useState<NoteWidget[]>([...(note?.widgets ?? []), ...legacyWidgetMigration.widgets]);
  const [folder, setFolder] = useState(note?.folder ?? "");
  const [tags, setTags] = useState(note?.tags.join(", ") ?? "");
  const [color, setColor] = useState(note?.color ?? "");
  const [pinned, setPinned] = useState(note?.pinned ?? false);
  const [showMeta, setShowMeta] = useState(false);
  const [tasksOpen, setTasksOpen] = useState(false);
  const [attachmentsOpen, setAttachmentsOpen] = useState(false);
  const [subNotesOpen, setSubNotesOpen] = useState(false);
  const [collectionsOpen, setCollectionsOpen] = useState(false);
  const [imagesOpen, setImagesOpen] = useState(false);
  const [pencilOpen, setPencilOpen] = useState(false);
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
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [allowExit, setAllowExit] = useState(false);
  const selectionRef = useRef({ start: initialBody.length, end: initialBody.length });
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuQuery, setMenuQuery] = useState("");
  const [dictationOpen, setDictationOpen] = useState(false);
  const [fileMenu, setFileMenu] = useState(false);
  const [tplOpen, setTplOpen] = useState(false);
  const [autosave] = useState(() => new PendingAutosave<Note>());
  const speechToText = useSpeechToText();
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
  function rememberSelection(start: number, end: number) {
    selectionRef.current = { start, end };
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
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const persistAllRef = useRef<() => Promise<void>>(() => Promise.resolve());
  const disablePreventionRef = useRef<() => void>(() => {});
  const fileWriteVersion = useRef(0);
  const mounted = useRef(true);
  const attachmentsCloseAction = useRef<(() => void) | null>(null);
  const attachmentsCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fileOptionsCloseAction = useRef<(() => void) | null>(null);
  const fileOptionsCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const detailsCloseAction = useRef<(() => void) | null>(null);
  const detailsCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const finishAttachmentsClose = () => {
    if (attachmentsCloseTimer.current) clearTimeout(attachmentsCloseTimer.current);
    attachmentsCloseTimer.current = null;
    const action = attachmentsCloseAction.current;
    attachmentsCloseAction.current = null;
    action?.();
  };
  const closeAttachments = (afterClose?: () => void) => {
    if (attachmentsCloseTimer.current) clearTimeout(attachmentsCloseTimer.current);
    attachmentsCloseAction.current = afterClose ?? null;
    setAttachmentsOpen(false);
    if (afterClose) {
      attachmentsCloseTimer.current = setTimeout(finishAttachmentsClose, 400);
    }
  };
  const finishFileOptionsClose = () => {
    if (fileOptionsCloseTimer.current) clearTimeout(fileOptionsCloseTimer.current);
    fileOptionsCloseTimer.current = null;
    const action = fileOptionsCloseAction.current;
    fileOptionsCloseAction.current = null;
    action?.();
  };
  const closeFileOptions = (afterClose?: () => void) => {
    if (fileOptionsCloseTimer.current) clearTimeout(fileOptionsCloseTimer.current);
    fileOptionsCloseAction.current = afterClose ?? null;
    setFileOpts(null);
    if (afterClose) fileOptionsCloseTimer.current = setTimeout(finishFileOptionsClose, 300);
  };
  const finishDetailsClose = () => {
    if (detailsCloseTimer.current) clearTimeout(detailsCloseTimer.current);
    detailsCloseTimer.current = null;
    const action = detailsCloseAction.current;
    detailsCloseAction.current = null;
    action?.();
  };
  const closeDetails = (afterClose?: () => void) => {
    if (detailsCloseTimer.current) clearTimeout(detailsCloseTimer.current);
    detailsCloseAction.current = afterClose ?? null;
    setShowMeta(false);
    if (afterClose) {
      detailsCloseTimer.current = setTimeout(finishDetailsClose, 400);
    }
  };

  useEffect(() => () => {
    if (attachmentsCloseTimer.current) clearTimeout(attachmentsCloseTimer.current);
    if (fileOptionsCloseTimer.current) clearTimeout(fileOptionsCloseTimer.current);
    if (detailsCloseTimer.current) clearTimeout(detailsCloseTimer.current);
  }, []);

  const clearSaveTimer = useCallback(() => {
    if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null; }
  }, []);
  const commitPending = useCallback(async (touch = false) => {
    do {
      await autosave.flush((patch) => {
        store.updateNote(id, patch, { touch });
        return store.flushPersist();
      });
    } while (autosave.hasPending);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- autosave is a stable ref instance
  }, [id, store]);
  const flushPendingRef = useRef(async (touch = false) => {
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
            void flushPendingRef.current(false).catch(() => {});
          }, 1000);
        }
      }
      throw error;
    }
  });
  useEffect(() => {
    flushPendingRef.current = flushPendingRef.current;
  }, [clearSaveTimer, commitPending]);
  const writeBackingText = (content: string) => {
    const path = note?.filePath;
    if (!path || !isTextKind(note.fileKind ?? kindOf(note.fileName ?? ""))) return;
    const version = ++fileWriteVersion.current;
    void writeFileNote(path, content).catch(() => {
      if (mounted.current && version === fileWriteVersion.current) void writeFileNote(path, content).catch(() => {});
    });
  };
  const persistAll = useCallback(async () => {
    let savedBody = bodyRef.current;
    const currentImages = imagesRef.current;
    autosave.enqueue({
      title, body: savedBody, widgets, folder, tags: parseTags(tags), color, pinned,
      images: currentImages, inlineImages: [], files, remindAt,
    });
    setHasUnsavedChanges(false);
    await flushPendingRef.current(true);
    writeBackingText(savedBody);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Captures current field values via refs/state at call time
  }, [commitPending]);

  const handleManualSave = useCallback(async () => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      await flushPendingRef.current(false);
      setHasUnsavedChanges(false);
      success();
    } catch {
      Alert.alert("Save failed", "Could not save your changes. Please try again.");
    } finally {
      setIsSaving(false);
    }
  }, [isSaving]);

  useLayoutEffect(() => {
    persistAllRef.current = persistAll;
  }, [persistAll, handleManualSave]);

  const disablePreventRemove = usePreventRemove(hasUnsavedChanges && !allowExit, ({ repeat }) => {
    Alert.alert(
      "Unsaved Changes",
      "You have unsaved changes. What would you like to do?",
      [
        { text: "Discard", style: "destructive", onPress: () => { setHasUnsavedChanges(false); setAllowExit(true); router.back(); } },
        { text: "Save", onPress: async () => { await handleManualSave(); setAllowExit(true); router.back(); } },
        { text: "Cancel", style: "cancel" },
      ]
    );
  });
  useLayoutEffect(() => {
    disablePreventionRef.current = disablePreventRemove;
  }, [disablePreventRemove]);
  const overlayOpen = !!(folderModal || showHistory || mergePicker || tplOpen || lockModal || menuOpen || tasksOpen || attachmentsOpen || subNotesOpen || collectionsOpen || imagesOpen || showMeta || fileMenu || dictationOpen || attachmentPreview || fileOpts || renamingFile);
  useEffect(() => {
    if (Platform.OS !== "android" || overlayOpen || !hasUnsavedChanges) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      Alert.alert(
        "Unsaved Changes",
        "You have unsaved changes. What would you like to do?",
        [
          { text: "Discard", style: "destructive", onPress: () => { setHasUnsavedChanges(false); router.back(); } },
          { text: "Save", onPress: async () => { await handleManualSave(); router.back(); } },
          { text: "Cancel", style: "cancel" },
        ]
      );
      return true;
    });
    return () => sub.remove();
  }, [overlayOpen, hasUnsavedChanges, handleManualSave]);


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
  }, []);


  async function shareExportFile(
    path: string,
    options: { mimeType?: string; dialogTitle?: string } = {},
  ): Promise<boolean> {
    if (!(await Sharing.isAvailableAsync())) {
      Alert.alert("Sharing unavailable", "This device does not currently provide a share service. Your note has not been changed.");
      return false;
    }
    await Sharing.shareAsync(path, options);
    return true;
  }

  function reportExportFailure(format: string) {
    Alert.alert(
      `${format} export failed`,
      "Rama Open Notes could not prepare or share this file. Check available device storage and try again.",
    );
  }

  async function exportFileNote() {
    if (!note?.filePath) return;
    try {
      const dest = `${FileSystem.cacheDirectory}${note.fileName ?? "file"}`;
      await FileSystem.copyAsync({ from: note.filePath, to: dest });
      if (await shareExportFile(dest, { dialogTitle: note.fileName })) success();
    } catch {
      reportExportFailure("File");
    }
  }

  async function shareImage(uri: string) {
    try {
      let path = uri;
      if (uri.startsWith("data:")) {
        const b64 = uri.split(",")[1] ?? "";
        path = await saveImageToDisk(b64);
      }
      if (await shareExportFile(path, { dialogTitle: "Share image" })) success();
    } catch {
      Alert.alert("Image sharing failed", "The image could not be prepared for sharing. Try again.");
    }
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
  useEffect(() => () => {
    clearSaveTimer();
    // Manual save - don't auto-save on unmount
  }, [clearSaveTimer]);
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
    setHasUnsavedChanges(true);
    // Manual save - don't auto-save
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

  type MenuGroup = "Organize" | "Share & export" | "Protect & manage";
  const menuItems: { group: MenuGroup; icon: string; label: string; danger?: boolean; selected?: boolean; onPress: () => void }[] = [
    { group: "Organize", icon: pinned ? "pin" : "pin-outline", label: pinned ? "Unpin" : "Pin", selected: pinned, onPress: () => { const nv = !pinned; setPinned(nv); store.updateNote(id, { pinned: nv }); } },
    { group: "Organize", icon: note?.favorite ? "star" : "star-outline", label: note?.favorite ? "Unfavourite" : "Favourite", selected: !!note?.favorite, onPress: () => store.updateNote(id, { favorite: !note?.favorite }) },
    ...(images.length > 0 ? [{ group: "Share & export" as const, icon: "archive-outline", label: "Export images (.zip)", onPress: () => exportImagesZip() }] : []),
    { group: "Protect & manage", icon: note?.archivedAt ? "archive" : "archive-outline", label: note?.archivedAt ? "Unarchive" : "Archive", selected: !!note?.archivedAt, onPress: () => { store.archiveNote(id, !note?.archivedAt); success(); router.back(); } },
    { group: "Protect & manage", icon: "trash-outline", label: "Move to Trash", danger: true, onPress: () => Alert.alert("Move to Trash?", "You can restore it later.", [
      { text: "Cancel", style: "cancel" },
      { text: "Trash", style: "destructive", onPress: () => { void persistAll().catch(() => {}); store.trashNote(id); success(); router.back(); } },
    ]) },
  ];
  const menuGroups: MenuGroup[] = [
    "Organize",
    ...(images.length > 0 ? ["Share & export" as const] : []),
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
          <Pressable accessibilityRole="button" accessibilityLabel="Save and go back" onPress={() => router.back()} hitSlop={8} style={styles.hbtn}>
            <Ionicons name="chevron-back" size={22} color={t.accent} />
          </Pressable>
          <Text style={[styles.headerTitle, { color: t.sub }]} numberOfLines={1}>{note.fileName}</Text>
        </View>
        <View style={{ flex: 1 }}>
        <Pressable onPress={() => setFileMenu((v) => !v)} style={{ position: "absolute", top: 8, right: 12, zIndex: 10, backgroundColor: t.card, borderRadius: 16, padding: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border }} hitSlop={8}>
          <Text style={{ fontSize: 20, color: t.text, fontWeight: "300" }}>ᐧ</Text>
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
          <AudioNotePlayer uri={note.filePath!} name={note.fileName ?? "Audio attachment"} />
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

  return (
    <View style={[styles.root, { backgroundColor: t.bg }]}>
      <View style={[styles.modeBar, { backgroundColor: t.bg, paddingTop: headerInset }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Save and go back"
            onPress={() => { Keyboard.dismiss(); router.back(); }}
            hitSlop={11}
            style={styles.compactButton}
          >
            <Ionicons name="chevron-back" size={18} color={t.accent} />
          </Pressable>
          <View style={styles.modeActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Overview options"
              accessibilityState={{ expanded: menuOpen }}
              onPress={() => { Keyboard.dismiss(); setMenuQuery(""); setMenuOpen(true); }}
              hitSlop={11}
              style={styles.toolToggle}
            >
              <Ionicons name="ellipsis-horizontal" size={20} color={menuOpen ? t.accent : t.text} />
            </Pressable>
          </View>
      </View>

      <View style={{ flex: 1 }}>
      <ScrollView
        ref={scrollRef}
        nestedScrollEnabled
        automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
        onContentSizeChange={() => {
          if (keyboardVisibleRef.current && bodyEditorFocusedRef.current && editorAtEndRef.current) scrollBodyEndIntoView();
        }}
        contentContainerStyle={{ padding: 16, paddingBottom: keyboardInset > 0 ? keyboardInset + 24 : 60 }}
        keyboardShouldPersistTaps="always"
        keyboardDismissMode="on-drag"
      >
        <View>
        <View style={styles.page}>
          <Text accessibilityRole="header" style={[styles.documentTitle, { color: t.text }]}>
            {title || "Untitled"}
          </Text>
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
            <Pressable accessibilityRole="button" accessibilityLabel="Open note image gallery" onPress={() => { Keyboard.dismiss(); setImagesOpen(true); }} style={[styles.metaPill, { borderColor: t.border, backgroundColor: t.card }]}>
              <Ionicons name="images-outline" size={13} color={images.length ? t.accent : t.sub} />
              <Text style={{ color: images.length ? t.accent : t.sub, fontSize: 11, fontWeight: "600" }}>Images</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Open note memos" onPress={openMemos} style={[styles.metaPill, { borderColor: t.border, backgroundColor: t.card }]}>
              <Ionicons name="mic-outline" size={13} color={noteMemos.length ? t.accent : t.sub} />
              <Text style={{ color: noteMemos.length ? t.accent : t.sub, fontSize: 11, fontWeight: "600" }}>Memos</Text>
              {noteMemos.length > 0 && <Text style={{ color: t.accent, fontSize: 10, fontWeight: "700" }}>{noteMemos.length}</Text>}
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Open note attachments" onPress={() => { Keyboard.dismiss(); setAttachmentsOpen(true); }} style={[styles.metaPill, { borderColor: t.border, backgroundColor: t.card }]}>
              <Ionicons name="attach-outline" size={13} color={t.sub} />
              <Text style={{ color: t.sub, fontSize: 11, fontWeight: "600" }}>Attachments</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Open Pencil notes" onPress={() => { Keyboard.dismiss(); setPencilOpen(true); }} style={[styles.metaPill, { borderColor: t.border, backgroundColor: t.card }]}>
              <Ionicons name="pencil-outline" size={13} color={pencilNotes.length ? t.accent : t.sub} />
              <Text style={{ color: pencilNotes.length ? t.accent : t.sub, fontSize: 11, fontWeight: "600" }}>Pencil</Text>
              {pencilNotes.length > 0 && <Text style={{ color: t.accent, fontSize: 10, fontWeight: "700" }}>{pencilNotes.length}</Text>}
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Open note tasks" onPress={() => { Keyboard.dismiss(); setTasksOpen(true); }} style={[styles.metaPill, { borderColor: t.border, backgroundColor: t.card }]}>
              <Ionicons name="checkbox-outline" size={13} color={t.sub} />
              <Text style={{ color: t.sub, fontSize: 11, fontWeight: "600" }}>Tasks</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Open notes collections" onPress={() => { Keyboard.dismiss(); setCollectionsOpen(true); }} style={[styles.metaPill, { borderColor: t.border, backgroundColor: t.card }]}>
              <Ionicons name="document-text-outline" size={13} color={t.sub} />
              <Text style={{ color: t.sub, fontSize: 11, fontWeight: "600" }}>Notes</Text>
            </Pressable>
          </View>
          <View style={{ marginBottom: 14 }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 7 }}>
              <Text accessibilityRole="header" style={{ color: t.text, fontSize: 14, fontWeight: "700" }}>Images</Text>
            </View>
            <View style={{ borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, backgroundColor: t.card, padding: 9 }}>
              {images.length === 0 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Open image gallery"
                  onPress={() => { Keyboard.dismiss(); setImagesOpen(true); }}
                  style={{ minHeight: 72, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 }}
                >
                  <Ionicons name="images-outline" size={20} color={t.accent} />
                  <Text style={{ color: t.sub, fontSize: 12 }}>Open image gallery</Text>
                </Pressable>
              ) : (
                <View style={{ flexDirection: "row", gap: 7 }}>
                  {images.slice(0, 4).map((uri, index) => (
                    <Pressable
                      key={`${uri}-${index}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Open image gallery from photo ${index + 1}`}
                      onPress={() => {
                        Keyboard.dismiss();
                        setImagesOpen(true);
                      }}
                      style={{ flex: 1, aspectRatio: 1, borderRadius: 9, overflow: "hidden", backgroundColor: t.sidebar }}
                    >
                      <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                    </Pressable>
                  ))}
                </View>
              )}
            </View>
          </View>
          <View style={{ marginBottom: 14 }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 7 }}>
              <Text accessibilityRole="header" style={{ color: t.text, fontSize: 14, fontWeight: "700" }}>Pencil</Text>
              <Text style={{ color: t.sub, fontSize: 11 }}>{pencilNotes.length} {pencilNotes.length === 1 ? "note" : "notes"}</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open Pencil notes for this note"
              onPress={() => { Keyboard.dismiss(); setPencilOpen(true); }}
              style={{ minHeight: 72, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, backgroundColor: t.card, paddingHorizontal: 13, flexDirection: "row", alignItems: "center", gap: 11 }}
            >
              <View style={{ width: 40, height: 40, borderRadius: 14, backgroundColor: t.accent + "18", alignItems: "center", justifyContent: "center" }}>
                <Ionicons name="pencil-outline" size={20} color={t.accent} />
              </View>
              <View style={{ flex: 1, gap: 3 }}>
                <Text numberOfLines={1} style={{ color: t.text, fontSize: 12, fontWeight: "700" }}>
                  {pencilNotes.length ? `${pencilNotes.length} ${pencilNotes.length === 1 ? "Pencil note" : "Pencil notes"}` : "No Pencil notes yet"}
                </Text>
                <Text numberOfLines={1} style={{ color: t.sub, fontSize: 10 }}>
                  {pencilNotes.length ? `Latest: ${pencilNotes[0].title}` : "Create handwritten notes, stored separately from attachments"}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={17} color={t.sub} />
            </Pressable>
          </View>
          <View style={{ marginBottom: 14 }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 7 }}>
              <Text accessibilityRole="header" style={{ color: t.text, fontSize: 14, fontWeight: "700" }}>Memos</Text>
              <Text style={{ color: t.sub, fontSize: 11 }}>{noteMemos.length} {noteMemos.length === 1 ? "memo" : "memos"}</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open memos for this note"
              onPress={openMemos}
              style={{ minHeight: 72, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, backgroundColor: t.card, paddingHorizontal: 13, flexDirection: "row", alignItems: "center", gap: 11 }}
            >
              <View style={{ width: 40, height: 40, borderRadius: 14, backgroundColor: t.accent + "18", alignItems: "center", justifyContent: "center" }}>
                <Ionicons name="mic-outline" size={20} color={t.accent} />
              </View>
              <View style={{ flex: 1, gap: 3 }}>
                <Text numberOfLines={1} style={{ color: t.text, fontSize: 12, fontWeight: "700" }}>
                  {noteMemos.length ? `${noteMemos.length} ${noteMemos.length === 1 ? "voice memo" : "voice memos"}` : "No voice memos yet"}
                </Text>
                <Text numberOfLines={1} style={{ color: t.sub, fontSize: 10 }}>
                  {noteMemos.length ? `Latest: ${noteMemos[0].title}` : "Record or link a memo, stored separately from attachments"}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={17} color={t.sub} />
            </Pressable>
          </View>
          <CollectionsCard
            collections={note?.collections ?? []}
            parentId={id}
            theme={t}
            onAddNote={(collectionId, title, content) => {
              store.addNoteToCollection(id, collectionId, title, content);
              success();
            }}
            onUpdateNote={(collectionId, noteId, patch) => {
              store.updateCollectionNote(id, collectionId, noteId, patch);
            }}
            onDeleteNote={(collectionId, noteId) => {
              store.deleteCollectionNote(id, collectionId, noteId);
              success();
            }}
          />
        </View>
        </View>

        {/* revision history sheet */}
        <BottomSheet
          visible={showHistory}
          onClose={() => setShowHistory(false)}
          accessibilityLabel="Close revision history"
          sheetStyle={{ width: "100%", backgroundColor: t.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, padding: 8, paddingBottom: 24, maxHeight: "65%" }}
        >
          {(closeSheet, dragHandlers) => (
            <View {...dragHandlers}>
              <ScrollView>
                {(store.revisionsFor(note?.id ?? "")).length === 0 && <Text style={{ color: t.sub, fontSize: 13, padding: 12 }}>No revisions yet — they&apos;re saved automatically as you edit.</Text>}
                {(store.revisionsFor(note?.id ?? "")).map((r) => (
                  <View key={r.ts}>
                    <View style={{ flexDirection: "row", alignItems: "center" }}>
                      <PressableScale accessibilityRole="button" accessibilityLabel={`Restore revision from ${new Date(r.ts).toLocaleString()}`} onPress={() => {
                        Alert.alert("Restore revision?", new Date(r.ts).toLocaleString(), [
                          { text: "Cancel", style: "cancel" },
                          { text: "Restore", onPress: () => {
                            closeSheet(() => {
                              const restoredWidgets = r.widgets ?? widgets;
                              setTitle(r.title); replaceWholeBody(r.body); setWidgets(restoredWidgets); scheduleSave({ title: r.title, widgets: restoredWidgets }); success();
                            });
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
            </View>
          )}
        </BottomSheet>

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
                          setMiniImageIndices(newMiniImageIndices);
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
      {/* voice dictation modal */}
      {/* attachment options popup */}
      <Modal
        accessibilityViewIsModal
        visible={fileOpts !== null}
        transparent
        animationType="fade"
        onRequestClose={() => closeFileOptions()}
        onDismiss={finishFileOptionsClose}
      >
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close attachment options"
            style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.48)" }]}
            onPress={() => closeFileOptions()}
          />
          <View style={[styles.attachmentOptionsPopup, { backgroundColor: t.bg, borderColor: t.border, paddingTop: 18 }]}>
            {fileOpts && (() => {
              const fm = fileOpts;
              const presentation = getAttachmentPresentation(fm);
              const mime = fm.mime ?? "";
              const kind = kindOf(fm.name);
              const isAudio = isAudioKind(mime) || mime.startsWith("audio/") || isAudioKind(kind);
              const isText = isTextKind(kind) || mime.startsWith("text/") || ["application/json","application/xml","application/javascript"].includes(mime);
              const share = async () => { try { if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(fm.path); } catch {} };
              const importFileNote = () => {
                const n = store.createNote({ title: (fm.name ?? "file").replace(/\.[^.]+$/, ""), fileName: fm.name, filePath: fm.path, fileKind: kind, folder: folder ?? undefined });
                router.push(`/note/${n.id}`);
              };
              const importTextNote = async () => {
                try {
                  const txt = await FileSystem.readAsStringAsync(fm.path);
                  const n = store.createNote({ title: (fm.name ?? "note").replace(/\.[^.]+$/, ""), body: txt.slice(0, 200000), folder: folder ?? undefined });
                  router.push(`/note/${n.id}`);
                } catch { /* unreadable */ }
              };
              const opts: { icon: string; label: string; danger?: boolean; fn: () => void }[] = [
                {
                  icon: "eye-outline",
                  label: "Preview",
                  fn: () => {
                    setAttachmentPreview(fm);
                    setAttachmentsOpen(true);
                  },
                },
                ...(isAudio ? [
                  { icon: "mic-outline", label: "Play in Voice Memos", fn: () => { router.push(`/voice?uri=${encodeURIComponent(fm.path)}`); } },
                ] : isText ? [
                  { icon: "document-text-outline", label: "Import as Textual Note", fn: () => { void importTextNote(); } },
                ] : []),
                { icon: "create-outline", label: "Rename", fn: () => { setRenamingFile(fm); setRenameValue(fm.name); setRenameError(""); } },
                { icon: "share-outline", label: "Share", fn: () => { void share(); } },
                { icon: "document-outline", label: "Import as File Note", fn: importFileNote },
                { icon: "trash-outline", label: "Remove from note", danger: true, fn: () => { removeFile(fm.id); } },
              ];
              return (
                <>
                  <View style={styles.sheetHeader}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: t.text, fontSize: 20, fontWeight: "700" }}>Attachment options</Text>
                      <Text style={{ color: t.sub, fontSize: 12, marginTop: 4 }} numberOfLines={1}>{fm.name}</Text>
                    </View>
                    <Pressable accessibilityRole="button" accessibilityLabel="Close attachment options" onPress={() => closeFileOptions()} style={[styles.sheetClose, { backgroundColor: t.sidebar }]}>
                      <Ionicons name="close" size={20} color={t.text} />
                    </Pressable>
                  </View>
                  <View style={[styles.attachmentSummary, { backgroundColor: t.card, borderColor: t.border, marginHorizontal: 16, marginBottom: 14 }]}>
                    <View style={[styles.attachmentSummaryIcon, { backgroundColor: t.accent + "18" }]}>
                      <Ionicons name={presentation.icon} size={22} color={t.accent} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={{ color: t.text, fontSize: 13, fontWeight: "700" }} numberOfLines={1}>{fm.name}</Text>
                      <Text style={{ color: t.sub, fontSize: 11, marginTop: 4 }}>{presentation.label} · {formatAttachmentSize(fm.size)}</Text>
                    </View>
                  </View>
                  <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}>
                    <Text style={[styles.actionGroupLabel, { color: t.sub }]}>ACTIONS</Text>
                    {opts.map((action) => {
                      const tint = action.danger ? t.danger : t.text;
                      return (
                        <Pressable
                          key={action.label}
                          accessibilityRole="button"
                          accessibilityLabel={action.label}
                          onPress={() => closeFileOptions(action.fn)}
                          style={({ pressed }) => [styles.actionRow, { backgroundColor: pressed ? t.sidebar : "transparent" }]}
                        >
                          <View style={[styles.actionIcon, { backgroundColor: action.danger ? t.danger + "14" : t.sidebar }]}>
                            <Ionicons name={action.icon as any} size={18} color={tint} />
                          </View>
                          <Text style={{ color: tint, fontSize: 14, fontWeight: "500", flex: 1 }}>{action.label}</Text>
                          <Ionicons name="chevron-forward" size={15} color={t.sub} />
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </>
              );
            })()}
          </View>
        </View>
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
                <Ionicons name={speechToText.isListening ? "stop" : "mic"} size={24} color={t.accentText} />
              </Pressable>
            </View>
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 10 }}>
              <Pressable accessibilityRole="button" accessibilityLabel="Cancel dictation" onPress={() => { setDictationOpen(false); speechToText.stopListening(); }} style={{ minHeight: 44, justifyContent: "center", paddingVertical: 8, paddingHorizontal: 14 }}><Text style={{ color: t.sub }}>Cancel</Text></Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Insert transcribed text"
                onPress={() => {
                  speechToText.resetTranscript();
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

      {/* side options panel */}
      <Modal accessibilityViewIsModal visible={menuOpen} transparent animationType="fade" onRequestClose={closeMenu}>
        <View style={{ flex: 1, flexDirection: "row", justifyContent: "flex-end" }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close note options" style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.48)" }]} onPress={closeMenu} />
          <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={[styles.sideOptionsPanel, { backgroundColor: t.bg, borderColor: t.border, paddingTop: headerInset + 12 }]}>
            <View style={styles.sheetHeader}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: t.text, fontSize: 20, fontWeight: "700" }}>Note options</Text>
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

      <NoteTasksSheet
        visible={tasksOpen}
        theme={t}
        tasks={widgets.flatMap((widget) => widget.type === "tasks" ? widget.items : [])}
        folder={folder}
        folders={store.folders.map((item) => item.name)}
        pinned={pinned}
        onClose={() => setTasksOpen(false)}
        onChangeTasks={saveTaskItems}
        onChangeFolder={(nextFolder) => {
          setFolder(nextFolder);
          scheduleSave({ folder: nextFolder });
        }}
        onExportTasks={() => { void exportTaskBackup(); }}
        onImportTasks={() => { void importTaskBackup(); }}
        onTogglePinned={() => {
          const nextPinned = !pinned;
          setPinned(nextPinned);
          scheduleSave({ pinned: nextPinned });
        }}
      />

      <PencilNotesModal visible={pencilOpen} noteId={id} onClose={() => setPencilOpen(false)} />

      {/* file-only attachments sheet */}
      <Modal
        accessibilityViewIsModal
        visible={attachmentsOpen}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={() => attachmentPreview ? setAttachmentPreview(null) : closeAttachments()}
        onDismiss={finishAttachmentsClose}
      >
        {attachmentPreview ? (
          <NoteAttachmentPreview
            file={attachmentPreview}
            onClose={() => setAttachmentPreview(null)}
            onShare={() => {
              void Sharing.shareAsync(attachmentPreview.path, {
                mimeType: attachmentPreview.mime || undefined,
                dialogTitle: attachmentPreview.name,
              }).catch(() => Alert.alert("Couldn’t share attachment", "Try again or open the file in another app."));
            }}
            onMore={() => {
              const selectedFile = attachmentPreview;
              closeAttachments(() => {
                setAttachmentPreview(null);
                setFileOpts(selectedFile);
              });
            }}
          />
        ) : (
          <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={["top", "right", "bottom", "left"]}>
            <View style={[styles.sheetHeader, { paddingHorizontal: 18, borderBottomColor: t.border, borderBottomWidth: StyleSheet.hairlineWidth }]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.sheetEyebrow, { color: t.accent }]}>NOTE LIBRARY</Text>
                <Text style={{ color: t.text, fontSize: 22, fontWeight: "800", marginTop: 3 }}>Attachments</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Close attachments panel" onPress={() => closeAttachments()} style={[styles.sheetClose, { backgroundColor: t.sidebar }]}>
                <Ionicons name="close" size={20} color={t.text} />
              </Pressable>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, paddingTop: 12, paddingBottom: 36 }}>
              <View style={styles.attachmentSummary}>
                <View style={[styles.attachmentSummaryIcon, { backgroundColor: t.accent + "18" }]}>
                  <Ionicons name="documents-outline" size={23} color={t.accent} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: t.text, fontSize: 15, fontWeight: "700" }}>
                    {files.length === 0 ? "Keep everything with this note" : `${files.length} attached file${files.length === 1 ? "" : "s"}`}
                  </Text>
                  <Text style={{ color: t.sub, fontSize: 12, lineHeight: 18, marginTop: 3 }}>
                    Preview documents and media without leaving your note.
                  </Text>
                </View>
                {files.length > 0 && (
                  <View style={[styles.attachmentCount, { backgroundColor: t.sidebar }]}>
                    <Text style={{ color: t.text, fontSize: 12, fontWeight: "700" }}>{files.length}</Text>
                  </View>
                )}
              </View>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Attach files"
                onPress={() => closeAttachments(() => { void attachFile(); })}
                style={[styles.addAttachment, { backgroundColor: t.accent, marginHorizontal: 18 }]}
              >
                <View style={styles.addAttachmentIcon}><Ionicons name="add" size={20} color={t.accent} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: "#FFFFFF", fontSize: 14, fontWeight: "700" }}>Add files</Text>
                  <Text style={{ color: "#FFFFFFC8", fontSize: 11, marginTop: 2 }}>Documents, photos, audio and video</Text>
                </View>
                <Ionicons name="arrow-forward" size={17} color="#FFFFFF" />
              </Pressable>

              <View style={styles.attachmentSectionHeading}>
                <Text style={[styles.actionGroupLabel, { color: t.sub, marginBottom: 0 }]}>YOUR FILES</Text>
                {files.length > 0 && <Text style={{ color: t.sub, fontSize: 11 }}>Tap to preview</Text>}
              </View>
              {files.length === 0 ? (
                <View style={styles.attachmentEmpty}>
                  <Ionicons name="file-tray-outline" size={27} color={t.sub} />
                  <Text style={{ color: t.text, fontSize: 14, fontWeight: "600", marginTop: 10 }}>No attachments yet</Text>
                  <Text style={{ color: t.sub, fontSize: 12, textAlign: "center", lineHeight: 18, maxWidth: 250, marginTop: 4 }}>
                    Add files to keep reference material and media close at hand.
                  </Text>
                </View>
              ) : (
                <View>
                  {files.map((file) => {
                    const presentation = getAttachmentPresentation(file);
                    const image = presentation.kind === "image";
                    return (
                      <View key={file.id} style={[styles.attachmentCard, { borderBottomColor: t.border }]}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Preview ${file.name}`}
                          onPress={() => setAttachmentPreview(file)}
                          style={styles.attachmentMain}
                        >
                          <View style={[styles.attachmentFileIcon, { backgroundColor: t.accent + "14" }]}>
                            {image ? (
                              <Image source={{ uri: file.path }} style={styles.attachmentThumbnail} resizeMode="cover" />
                            ) : (
                              <Ionicons name={presentation.icon} size={20} color={t.accent} />
                            )}
                          </View>
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text style={{ color: t.text, fontSize: 13, fontWeight: "700" }} numberOfLines={1}>{file.name}</Text>
                            <Text style={{ color: t.sub, fontSize: 11, marginTop: 4 }} numberOfLines={1}>
                              {presentation.label} <Text style={{ color: t.border }}>·</Text> {formatAttachmentSize(file.size)}
                            </Text>
                          </View>
                          <Ionicons name="chevron-forward" size={16} color={t.sub} />
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Options for ${file.name}`}
                          onPress={() => closeAttachments(() => setFileOpts(file))}
                          hitSlop={6}
                          style={styles.attachmentOptions}
                        >
                          <Ionicons name="ellipsis-horizontal" size={18} color={t.sub} />
                        </Pressable>
                      </View>
                    );
                  })}
                </View>
              )}
            </ScrollView>
          </SafeAreaView>
        )}
      </Modal>

      <NoteImageLibrarySheet
        visible={imagesOpen}
        images={images}
        theme={t}
        onClose={() => setImagesOpen(false)}
        onAddPhotos={() => { void pickImages(); }}
        onShare={(uri) => { void shareImage(uri); }}
        onCopy={(uri) => {
          if (uri.startsWith("data:")) void Clipboard.setStringAsync(uri).catch(() => {});
        }}
        onRemove={removeImage}
        onSaveEdited={async (index, uri) => {
          const currentImages = imagesRef.current;
          if (!currentImages[index]) throw new Error("The photo is no longer in this gallery.");
          const previousUri = currentImages[index];
          const nextImages = [...currentImages];
          nextImages[index] = uri;
          imagesRef.current = nextImages;
          setImages(nextImages);
          store.updateNote(id, { images: nextImages, inlineImages: [] });
          await store.releaseArtifacts([previousUri]);
          success();
        }}
      />

      <SubNotesSheet
        visible={subNotesOpen}
        theme={t}
        onClose={() => setSubNotesOpen(false)}
        onCreateSubNote={(title, content) => {
          store.addSubNote(id, title, content);
          success();
        }}
      />

      <CollectionsSheet
        visible={collectionsOpen}
        theme={t}
        onClose={() => setCollectionsOpen(false)}
        onCreateCollection={(name) => {
          store.addCollection(id, name);
          success();
        }}
        onCreateNote={(collectionId, title, content) => {
          store.addNoteToCollection(id, collectionId, title, content);
          success();
        }}
        onOpenNote={(collectionId, noteId) => router.push(`/collection/${id}/${collectionId}/${noteId}`)}
        onDeleteNote={(collectionId, noteId) => {
          store.deleteCollectionNote(id, collectionId, noteId);
          success();
        }}
        collections={note?.collections ?? []}
        onRenameCollection={(collectionId, name) => {
          store.renameCollection(id, collectionId, name);
          success();
        }}
        onDeleteCollection={(collectionId) => {
          store.deleteCollection(id, collectionId);
          success();
        }}
      />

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

        <Modal
          accessibilityViewIsModal
          visible={showMeta}
          animationType="slide"
          presentationStyle="fullScreen"
          onRequestClose={() => closeDetails()}
          onDismiss={finishDetailsClose}
        >
          <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={["top", "right", "bottom", "left"]}>
            <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{ flex: 1 }}>
              <View style={[styles.detailsHeader, { borderBottomColor: t.border }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.detailsEyebrow, { color: t.accent }]}>NOTE WORKSPACE</Text>
                  <Text style={{ color: t.text, fontSize: 23, lineHeight: 29, fontWeight: "800", marginTop: 3 }}>Details</Text>
                  <Text style={{ color: t.sub, fontSize: 13, marginTop: 2 }} numberOfLines={1}>{title || "Untitled note"}</Text>
                </View>
                <Pressable accessibilityRole="button" accessibilityLabel="Close note details" onPress={() => closeDetails()} style={[styles.sheetClose, { backgroundColor: t.card, borderColor: t.border, borderWidth: StyleSheet.hairlineWidth }]}>
                  <Ionicons name="close" size={20} color={t.text} />
                </Pressable>
              </View>
              <ScrollView style={{ flex: 1 }} key={showMeta ? "details-open" : "details-closed"} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.detailsContent}>
          <View>
            <Text style={[styles.metaLabel, { color: t.sub }]}>FOLDER</Text>
            <Text style={{ color: t.sub, fontSize: 12, marginBottom: 9 }}>Choose where this note belongs.</Text>
            <View style={styles.chipRow}>
              {["", ...store.folderNames()].map((f) => (
                <Pressable accessibilityRole="button" accessibilityState={{ selected: f === folder }} key={f || "none"} onPress={() => { setFolder(f); store.updateNote(id, { folder: f }); }}
                  style={[styles.chip, { borderColor: f === folder ? t.accent : t.border, backgroundColor: f === folder ? t.accent + "22" : "transparent" }]}>
                  <Text style={{ color: folder === f ? t.accent : t.text, fontSize: 13 }}>{f || "None"}</Text>
                </Pressable>
              ))}
              <Pressable accessibilityRole="button" accessibilityLabel="Create a new folder" onPress={() => closeDetails(() => setFolderModal(true))} style={[styles.chip, { borderColor: t.border, borderStyle: "dashed" }]}>
                <Text style={{ color: t.sub, fontSize: 13 }}>+ New</Text>
              </Pressable>
            </View>

            <Text style={[styles.metaLabel, { color: t.sub, marginTop: 20 }]}>TAGS</Text>
            <Text style={{ color: t.sub, fontSize: 12, marginBottom: 9 }}>Add labels to group and find this note.</Text>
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
            }} style={{ marginTop: 16, alignSelf: "flex-start", minHeight: 44, flexDirection: "row", alignItems: "center", gap: 9, paddingHorizontal: 12, borderRadius: 13, backgroundColor: t.card, borderColor: t.border, borderWidth: StyleSheet.hairlineWidth }}>
              <Ionicons name="bookmark-outline" size={17} color={t.accent} />
              <Text style={{ color: t.accent, fontSize: 13, fontWeight: "600" }}>Save body as template</Text>
            </Pressable>
            <Text style={[styles.metaLabel, { color: t.sub, marginTop: 22 }]}>REMINDERS</Text>
            <Text style={{ color: t.sub, fontSize: 12, marginBottom: 8 }}>Choose when this note should return to your attention.</Text>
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

            <Text style={[styles.metaLabel, { color: t.sub, marginTop: 22 }]}>READING STATS</Text>
            <View style={styles.detailsStats}>
              <View style={[styles.detailsStat, { backgroundColor: t.card, borderColor: t.border }]}>
                <Ionicons name="document-text-outline" size={18} color={t.accent} />
                <Text style={{ color: t.text, fontSize: 18, fontWeight: "800", marginTop: 7 }}>{wordStats.words.toLocaleString()}</Text>
                <Text style={{ color: t.sub, fontSize: 11, marginTop: 2 }}>words</Text>
              </View>
              <View style={[styles.detailsStat, { backgroundColor: t.card, borderColor: t.border }]}>
                <Ionicons name="time-outline" size={18} color={t.accent} />
                <Text style={{ color: t.text, fontSize: 18, fontWeight: "800", marginTop: 7 }}>{wordStats.mins}</Text>
                <Text style={{ color: t.sub, fontSize: 11, marginTop: 2 }}>min read</Text>
              </View>
            </View>
            {store.prefs.wordGoal > 0 && (
              <View style={{ marginTop: 10 }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 5 }}>
                  <Text style={{ color: t.sub, fontSize: 11 }}>Word goal</Text>
                  <Text style={{ color: wordStats.words >= store.prefs.wordGoal ? t.accent : t.sub, fontSize: 11, fontWeight: "600" }}>
                    {wordStats.words}/{store.prefs.wordGoal}
                  </Text>
                </View>
                <View style={{ height: 6, borderRadius: 4, backgroundColor: t.card, overflow: "hidden" }}>
                  <View style={{ width: `${Math.min(100, wordStats.words / store.prefs.wordGoal * 100)}%`, height: "100%", backgroundColor: t.accent, borderRadius: 4 }} />
                </View>
              </View>
            )}

            <Text style={[styles.metaLabel, { color: t.sub, marginTop: 22 }]}>MOOD</Text>
            <Text style={{ color: t.sub, fontSize: 12, marginBottom: 9 }}>Set the feeling associated with this note.</Text>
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
                  style={[styles.detailsSuggestion, { backgroundColor: t.accent + "12", borderColor: t.accent + "44" }]}>
                  <Ionicons name="sparkles-outline" size={14} color={t.accent} />
                  <Text style={{ color: t.accent, fontSize: 12, flex: 1 }} numberOfLines={2}>Use “{first.slice(0, 40)}{first.length > 40 ? "…" : ""}” as title</Text>
                  <Ionicons name="chevron-forward" size={16} color={t.accent} />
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
                    <Pressable accessibilityRole="button" key={n.id} onPress={() => closeDetails(() => router.push(`/note/${n.id}`))}
                      style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 }}>
                      <Ionicons name="link-outline" size={13} color={t.accent} />
                      <Text style={{ color: t.accent, fontSize: 13, flex: 1 }} numberOfLines={1}>{n.title || "Untitled"}</Text>
                    </Pressable>
                  ))}
                </>
              );
            })()}
            <Text style={[styles.metaLabel, { color: t.sub, marginTop: 22 }]}>PAGE COLOR</Text>
            <Text style={{ color: t.sub, fontSize: 12, marginBottom: 9 }}>Choose a canvas color for this note.</Text>
            <View style={styles.chipRow}>
              {NOTE_COLOR_KEYS.map((k) => (
                <Pressable accessibilityRole="button" accessibilityLabel={`Set ${k} page color`} accessibilityState={{ selected: color === k }} key={k} onPress={() => { setColor(k); store.updateNote(id, { color: k }); }}
                  style={[styles.swatch, { backgroundColor: NOTE_COLORS[k], borderColor: color === k ? t.accent : t.border, borderWidth: color === k ? 2 : 1 }]} />
              ))}
            </View>
          </View>
              </ScrollView>
            </KeyboardAvoidingView>
          </SafeAreaView>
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
      if (!entries.length) {
        Alert.alert("No images to export", "No attached images could be read from this device.");
        return;
      }
      const zip = createZip(entries);
      const b64 = bytesToB64(zip);
      const path = `${FileSystem.cacheDirectory}${(title || "images").replace(/[^\w-]/g, "_")}.zip`;
      await FileSystem.writeAsStringAsync(path, b64, { encoding: FileSystem.EncodingType.Base64 });
      if (await shareExportFile(path, { mimeType: "application/zip", dialogTitle: "Export images" })) success();
    } catch {
      reportExportFailure("Image archive");
    }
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
    scheduleSave({ body: replaced.body, inlineImages: [] });
  }
  function applyTitleSuggestion(suggested: string) {
    const nextTitle = suggested.slice(0, 60);
    setTitle(nextTitle);
    scheduleSave({ title: nextTitle });
    success();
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

  async function exportTaskBackup() {
    try {
      if (!FileSystem.cacheDirectory) throw new Error("Export storage is unavailable.");
      const taskItems = widgets.flatMap((widget) => widget.type === "tasks" ? widget.items : []);
      const { backup, skippedEmptyTasks } = buildTaskBackup(taskItems, folder, note?.createdAt ?? Date.now());
      const path = `${FileSystem.cacheDirectory}${taskBackupFilename()}`;
      await FileSystem.writeAsStringAsync(path, JSON.stringify(backup, null, 2));
      if (!(await Sharing.isAvailableAsync())) {
        Alert.alert("Sharing unavailable", "This device does not currently provide a share service.");
        return;
      }
      await Sharing.shareAsync(path, { mimeType: "application/json", dialogTitle: "Export Tasks" });
      if (skippedEmptyTasks) {
        Alert.alert("Export complete", `${skippedEmptyTasks} empty task${skippedEmptyTasks === 1 ? " was" : "s were"} omitted because the Swift app requires a title.`);
      }
      success();
    } catch (error) {
      Alert.alert("Export failed", error instanceof Error ? error.message : "Could not export these tasks.");
    }
  }

  async function importTaskBackup() {
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: true });
      if (result.canceled) return;
      const asset = result.assets?.[0];
      if (!asset) return;
      if (!asset.name.toLocaleLowerCase().endsWith(".ramanpolembartasksbackup")) {
        Alert.alert("Unsupported file", "Choose a .ramanpolembartasksbackup file exported by North Pole Tasks.");
        return;
      }
      if ((asset.size ?? 0) > 10 * 1024 * 1024) {
        Alert.alert("File too large", "Task backup files must be 10 MB or smaller.");
        return;
      }
      const imported = parseTaskBackup(await FileSystem.readAsStringAsync(asset.uri));
      const existing = widgets.flatMap((widget) => widget.type === "tasks" ? widget.items : []);
      const currentFolder = folder.trim() || "Default";
      const taskKey = (task: NoteWidgetTask) => JSON.stringify([
        (task.sharedFolderName?.trim() || currentFolder).toLocaleLowerCase(),
        task.text.trim().toLocaleLowerCase(),
      ]);
      const existingKeys = new Set(existing.map(taskKey));
      const usedIds = new Set(existing.flatMap((task) => [task.id, ...(task.subtasks ?? []).map((subtask) => subtask.id)]).map((value) => value.toLocaleLowerCase()));
      const accepted: NoteWidgetTask[] = [];
      let duplicates = 0;
      const uniqueId = (id: string) => {
        if (!usedIds.has(id.toLocaleLowerCase())) {
          usedIds.add(id.toLocaleLowerCase());
          return id;
        }
        let replacement = uid();
        while (usedIds.has(replacement.toLocaleLowerCase())) replacement = uid();
        usedIds.add(replacement.toLocaleLowerCase());
        return replacement;
      };
      for (const task of imported) {
        const key = taskKey(task);
        if (existingKeys.has(key)) {
          duplicates += 1;
          continue;
        }
        existingKeys.add(key);
        accepted.push({
          ...task,
          id: uniqueId(task.id),
          subtasks: task.subtasks?.map((subtask) => ({ ...subtask, id: uniqueId(subtask.id) })),
        });
      }
      if (!accepted.length) {
        Alert.alert("No new tasks", duplicates ? `${duplicates} matching task${duplicates === 1 ? " was" : "s were"} already in this note.` : "This backup contains no tasks.");
        return;
      }
      const sourceFolders = new Set(accepted.map((task) => task.sharedFolderName).filter(Boolean));
      const folderNotice = sourceFolders.size > 1
        ? ` Tasks from ${sourceFolders.size} folders will be stored in this note; their original folder labels will be retained for later export.`
        : "";
      Alert.alert(
        "Import tasks?",
        `Add ${accepted.length} task${accepted.length === 1 ? "" : "s"} to this note?${duplicates ? ` ${duplicates} matching task${duplicates === 1 ? " was" : "s were"} will be skipped.` : ""}${folderNotice}`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Import",
            onPress: () => {
              accepted.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
              saveTaskItems([...accepted, ...existing]);
              success();
            },
          },
        ],
      );
    } catch (error) {
      Alert.alert("Import failed", error instanceof Error ? error.message : "Could not import this task backup.");
    }
  }

  function saveTaskItems(items: NoteWidgetTask[]) {
    const taskWidgets = widgets.filter((widget): widget is Extract<NoteWidget, { type: "tasks" }> => widget.type === "tasks");
    const next: NoteWidget[] = widgets.filter((widget) => widget.type !== "tasks");
    if (items.length || taskWidgets.length) {
      next.push({ id: taskWidgets[0]?.id ?? uid(), type: "tasks", items });
    }
    setWidgets(next);
    scheduleSave({ widgets: next });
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

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 10, paddingTop: 0, paddingBottom: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  hbtn: { width: 42, height: 42, alignItems: "center", justifyContent: "center", borderRadius: 14 },
  compactButton: { width: 22, height: 22, alignItems: "center", justifyContent: "center" },
  headerTitle: { flex: 1, fontSize: 14, marginLeft: 6 },
  modeBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, paddingHorizontal: 12, paddingBottom: 6 },
  modeActions: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 8, marginLeft: "auto" },
  toolToggle: { width: 38, height: 38, alignItems: "center", justifyContent: "center", borderRadius: 13, borderWidth: StyleSheet.hairlineWidth, borderColor: "transparent" },
  formatToggle: { minHeight: 36, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: 11, borderRadius: 12 },
  formatToolbar: { paddingVertical: 7, borderBottomWidth: StyleSheet.hairlineWidth },
  formatButton: { width: 40, height: 38, alignItems: "center", justifyContent: "center", borderRadius: 11, borderWidth: StyleSheet.hairlineWidth },
  formatDivider: { width: 1, height: 23, marginHorizontal: 4 },
  sideOptionsPanel: { width: "86%", maxWidth: 420, height: "100%", borderLeftWidth: StyleSheet.hairlineWidth, borderRadius: 28, borderCurve: "continuous", paddingBottom: 16, overflow: "hidden" },
  attachmentOptionsPopup: { width: "100%", maxWidth: 420, maxHeight: "85%", borderWidth: StyleSheet.hairlineWidth, borderRadius: 24, borderCurve: "continuous", paddingBottom: 16, overflow: "hidden" },
  sheetHeader: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 18, paddingBottom: 12 },
  sheetClose: { width: 42, height: 42, alignItems: "center", justifyContent: "center", borderRadius: 14 },
  actionSearch: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 46, marginHorizontal: 16, marginBottom: 6, paddingHorizontal: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 14 },
  actionGroupLabel: { fontSize: 10, fontWeight: "700", letterSpacing: 0.9, marginBottom: 6, marginLeft: 4 },
  actionRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 54, paddingHorizontal: 8, borderRadius: 14 },
  actionIcon: { width: 38, height: 38, alignItems: "center", justifyContent: "center", borderRadius: 13 },
  page: { padding: 4, minHeight: 320 },
  documentTitle: { fontSize: 29, lineHeight: 36, fontWeight: "700", marginTop: 6, marginBottom: 7, paddingVertical: 0, minHeight: 42, fontFamily: "RamaDefault" },
  bodyInput: { fontSize: 16, lineHeight: 24, minHeight: 220, fontFamily: "RamaDefault" },
  metaPill: { flexDirection: "row", alignItems: "center", gap: 5, borderRadius: 12, paddingHorizontal: 9, paddingVertical: 6 },
  metaLabel: { fontSize: 11, fontWeight: "700", letterSpacing: 0.8, marginBottom: 6 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { borderWidth: 1, borderRadius: 14, minHeight: 36, justifyContent: "center", paddingHorizontal: 10, paddingVertical: 5 },
  metaInput: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, fontSize: 14 },
  swatch: { width: 28, height: 28, borderRadius: 14 },
  detailsHeader: { minHeight: 92, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 18, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  detailsEyebrow: { fontSize: 9, fontWeight: "800", letterSpacing: 1.15 },
  detailsContent: { paddingHorizontal: 18, paddingTop: 18, paddingBottom: 40 },
  detailsStats: { flexDirection: "row", gap: 10 },
  detailsStat: { flex: 1, minHeight: 94, borderWidth: StyleSheet.hairlineWidth, borderRadius: 16, padding: 13 },
  detailsSuggestion: { flexDirection: "row", alignItems: "center", gap: 9, paddingVertical: 11, paddingHorizontal: 12, borderRadius: 13, borderWidth: StyleSheet.hairlineWidth, marginTop: 18 },
  mdBtn: { minWidth: 42, minHeight: 42, alignItems: "center", justifyContent: "center", paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12 },
  insertOption: { width: "48%", minHeight: 56, flexDirection: "row", alignItems: "center", gap: 10, borderWidth: StyleSheet.hairlineWidth, borderRadius: 14, paddingHorizontal: 12 },
  sheetEyebrow: { fontSize: 9, fontWeight: "800", letterSpacing: 1.15 },
  attachmentSummary: { minHeight: 88, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 18, paddingVertical: 13 },
  attachmentSummaryIcon: { width: 46, height: 46, alignItems: "center", justifyContent: "center", borderRadius: 15 },
  attachmentCount: { minWidth: 30, height: 30, alignItems: "center", justifyContent: "center", borderRadius: 10, paddingHorizontal: 8 },
  addAttachment: { minHeight: 66, flexDirection: "row", alignItems: "center", gap: 11, marginTop: 12, padding: 12, borderRadius: 16 },
  addAttachmentIcon: { width: 38, height: 38, alignItems: "center", justifyContent: "center", borderRadius: 12, backgroundColor: "#FFFFFF" },
  attachmentSectionHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 22, marginBottom: 8, paddingHorizontal: 18 },
  attachmentEmpty: { minHeight: 220, alignItems: "center", justifyContent: "center", padding: 24 },
  attachmentCard: { minHeight: 76, flexDirection: "row", alignItems: "center", borderBottomWidth: StyleSheet.hairlineWidth, paddingHorizontal: 18 },
  attachmentMain: { minHeight: 74, flex: 1, flexDirection: "row", alignItems: "center", gap: 12 },
  attachmentFileIcon: { width: 48, height: 48, alignItems: "center", justifyContent: "center", borderRadius: 14, overflow: "hidden" },
  attachmentThumbnail: { width: 48, height: 48 },
  attachmentOptions: { width: 38, height: 44, alignItems: "center", justifyContent: "center", marginLeft: 6, borderRadius: 12 },
  recordingControls: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 58, marginTop: 14, padding: 8, borderWidth: StyleSheet.hairlineWidth, borderRadius: 14 },
  recordingAction: { minWidth: 40, minHeight: 40, alignItems: "center", justifyContent: "center", borderRadius: 12 },
  fileRow: { height: 106, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 10, paddingVertical: 8 },
});


let PdfLib: any = null;
try {  
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- Keep the native PDF viewer optional at module load.
  PdfLib = require("react-native-pdf").default;
} catch {}

function SketchFileViewer({ uri }: { uri: string }) {
  const [strokes, setStrokes] = useState<Stroke[] | null>(null);
  useEffect(() => { loadSketch(uri).then(setStrokes); }, [uri]);
  if (strokes === null) return <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}><ActivityIndicator color="#9CA3AF" /></View>;
  return <SketchCanvas strokes={strokes} color="#000" width={2} tool="pen" />;
}

function PdfViewer({ uri }: { uri: string }) {
  const Pdf = PdfLib;
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(0);
  if (!Pdf) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator color="#9CA3AF" />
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


const TEMPLATES_ED = [
  { name: "Meeting", icon: "people-outline", body: "## Agenda\n- \n\n## Notes\n- \n\n## Action Items\n- [ ] \n" },
  { name: "Todo", icon: "checkbox-outline", body: "- [ ] \n- [ ] \n- [ ] \n" },
  { name: "Journal", icon: "journal-outline", body: "## Today\n\n## Tomorrow\n- \n" },
  { name: "Reading", icon: "book-outline", body: "## Summary\n\n## Key Ideas\n- \n\n## Quotes\n> \n" },
];
