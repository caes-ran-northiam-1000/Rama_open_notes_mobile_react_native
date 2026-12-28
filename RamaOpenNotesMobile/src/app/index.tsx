import React, { useEffect, useMemo, useRef, useState } from "react";
import { View, Text, TextInput, Pressable, StyleSheet, Alert, Modal, Animated, ActivityIndicator, Share, PanResponder, BackHandler, Platform } from "react-native";
import type { TextInputInstance } from "react-native";
import { PillFlatList as FlatList, PillScrollView as ScrollView } from "../components/PillScroll";
import { router, useLocalSearchParams, useFocusEffect } from "expo-router";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { Ionicons } from "@expo/vector-icons";
import Svg, { Path } from "react-native-svg";
import * as Clipboard from "expo-clipboard";
import { useStore } from "../lib/useStore";
import { store as appStore } from "../lib/store";
import { useTheme } from "../lib/hooks";
import { NOTE_COLORS, NOTE_COLOR_KEYS } from "../lib/noteColors";
import { NoteCard, NoteRow } from "../components/home/NoteListItems";
import { importFiles, isTextKind, downscaleImageUri, saveImageUriToDisk } from "../lib/fileNotes";
import { Note } from "../lib/types";
import { Shell, DrawerSection, DrawerItem } from "../components/shell/Shell";
import { useSnackbar } from "../components/Snackbar";
import { PressableScale, FadeIn, PopIn, useReduceMotion } from "../components/Animated";
import { BottomSheet } from "../components/BottomSheet";
import { EdgeFadeOverlay } from "../components/EdgeFade";
import { useShareIntent } from "expo-share-intent";
import { JOURNAL_FOLDER, promptOfDay, journalEntryFor, onThisDay, JOURNAL_CARD_BODY } from "../lib/journal";
import { expandTemplate } from "../lib/template";
import { BUILTIN_TEMPLATES, getAllTemplateCategories, normalizeCustomTemplates, searchTemplateList } from "../lib/templates";
import { STRINGS } from "../lib/strings";
import { isPrivateNote, duplicateNotePrivacy } from "../lib/notePrivacy";
import { BUILTIN_COLLECTIONS, matchesCollection } from "../lib/smartCollections";
import { success, warn } from "../lib/haptics";
import * as FileSystem from "expo-file-system/legacy";
import { uid } from "../lib/id";
import { normalizeShareIntent, ShareIntakeError } from "../lib/shareIntake";
import { recordDiagnostic } from "../lib/diagnostics";

function displayTitle(n: Note): string {
  if (n.locked) return "Locked note";
  if (n.title.trim()) return n.title;
  const first = n.body.split("\n").map((l) => l.replace(/^[#>*\-\[\]\s]+/, "").trim()).find(Boolean);
  return first ? first.slice(0, 60) : "Untitled";
}
function displayBody(n: Note): string {
  return n.locked ? "" : n.body;
}
function noteAccessibilityLabel(n: Note): string {
  const states = [n.locked && "locked", n.pinned && "pinned", n.incognito && "incognito"].filter(Boolean);
  return `${displayTitle(n)}${states.length ? `, ${states.join(", ")}` : ""}`;
}


const COLLECTION_PREDS: Record<string, (n: Note) => boolean> = {
  pinned: (n) => !!n?.pinned, locked: (n) => !!n?.locked,
  week: (n) => !!n && Date.now() - n.updatedAt < 7 * 86400_000,
  stale: (n) => !!n && Date.now() - n.updatedAt > 30 * 86400_000,
  fav: (n) => !!n?.favorite,
};

function addRecentDateSearchToken(): string {
  return "after:" + new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10);
}

export default function HomeScreen() {
  const store = useStore();
  const t = useTheme();
  const snack = useSnackbar();
  // whole-list squash: compresses subtly with scroll speed, springs back on release
  const [squash] = useState(() => new Animated.Value(1));
  const squashX = squash.interpolate({ inputRange: [0.975, 1], outputRange: [1.012, 1] });
  const lastSY = useRef(0);
  const reduceMotion = useReduceMotion();
  useEffect(() => {
    if (!reduceMotion) return;
    squash.stopAnimation();
    squash.setValue(1);
  }, [reduceMotion, squash]);
  const onListScroll = (e: any) => {
    const y = e.nativeEvent.contentOffset.y;
    const dy = Math.abs(y - lastSY.current);
    lastSY.current = y;
    if (reduceMotion) return;
    squash.setValue(Math.max(0.975, 1 - Math.min(dy * 0.006, 0.025)));
  };
  const bounceBack = () => {
    if (reduceMotion) {
      squash.stopAnimation();
      squash.setValue(1);
      return;
    }
    Animated.spring(squash, { toValue: 1, speed: 12, bounciness: 10, useNativeDriver: true }).start();
  };
  const [folder, setFolder] = useState<string | null>(null);
  const params = useLocalSearchParams<{ folder?: string; collection?: string }>();
  // Android: back on home backgrounds the app instead of finishing the activity
  useFocusEffect(React.useCallback(() => {
    if (Platform.OS !== "android") return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { requireNativeModule } = require("expo-modules-core");
        requireNativeModule("ExpoIntentLauncher"); // throws if the dev build predates the package
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const IntentLauncher = require("expo-intent-launcher");
        IntentLauncher.startActivityAsync("android.intent.action.MAIN", { category: "android.intent.category.HOME" })
          .catch(() => BackHandler.exitApp());
      } catch { BackHandler.exitApp(); }
      return true;
    });
    return () => sub.remove();
  }, []));
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [fileMode, setFileMode] = useState(false);
  const [archivedMode, setArchivedMode] = useState(false);
  const [renameTag, setRenameTag] = useState<string | null>(null);
  const [renameVal, setRenameVal] = useState("");
  const [smart, setSmart] = useState<((n: Note) => boolean) | null>(null);
  const [drawerClose, setDrawerClose] = useState(0);
  const closeDrawer = () => setDrawerClose((c) => c + 1);

  // share-sheet intake: shared text → note, shared files → file-notes
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntent();
  useEffect(() => {
    if (!hasShareIntent || !shareIntent) return;
    (async () => {
      try {
        const shared = normalizeShareIntent(shareIntent);
        if (shared.kind === "files") {
          const imported = await importFiles(shared.files);
          for (const f of imported) {
            store.createNote({ title: f.name.replace(/\.[^.]+$/, ""), body: isTextKind(f.kind) ? f.body : "", fileName: f.name, filePath: f.path, fileKind: f.kind, folder: folder ?? store.prefs.defaultFolder });
          }
          snack.show(`Imported ${imported.length} shared file${imported.length === 1 ? "" : "s"}`); success();
        } else if (shared.kind === "text") {
          store.createNote({ title: shared.title, body: shared.body, folder: store.prefs.shareToJournal ? JOURNAL_FOLDER : (folder ?? store.prefs.defaultFolder) });
          snack.show("Shared content saved as note"); success();
        } else {
          snack.show("Nothing to import from this share"); warn();
        }
      } catch (error) {
        recordDiagnostic({ severity: "warning", operation: "share.prepare", category: "sharing", message: "share.failed" });
        snack.show(error instanceof ShareIntakeError ? error.message : "Couldn't import shared content"); warn();
      } finally {
        resetShareIntent();
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasShareIntent]);
  const [search, setSearch] = useState("");
  const [searchExpanded, setSearchExpanded] = useState(false);
  const searchInputRef = useRef<TextInputInstance | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [selectionActionsOpen, setSelectionActionsOpen] = useState(false);
  useEffect(() => {
    if (!searchExpanded) return;
    const timeout = setTimeout(() => searchInputRef.current?.focus(), 200);
    return () => clearTimeout(timeout);
  }, [searchExpanded]);
  const [importing, setImporting] = useState(false);
  const [importSheet, setImportSheet] = useState(false);
  const [actionNote, setActionNote] = useState<Note | null>(null);
  const [actionStep, setActionStep] = useState<"main" | "folder">("main");
  const [folderModal, setFolderModal] = useState(false);
  const [folderName, setFolderName] = useState("");
  const [folderParent, setFolderParent] = useState<string | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [templateModal, setTemplateModal] = useState(false);
  const [templateSearch, setTemplateSearch] = useState("");
  const [templateCategory, setTemplateCategory] = useState("All");
  const [customTemplateEditor, setCustomTemplateEditor] = useState(false);
  const [customTemplateName, setCustomTemplateName] = useState("");
  const [customTemplateBody, setCustomTemplateBody] = useState("");
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [switcherQ, setSwitcherQ] = useState("");
  const [renameModal, setRenameModal] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  const templateOptions = useMemo(() => {
    const builtins = BUILTIN_TEMPLATES.map((template) => ({ ...template, customIndex: -1 }));
    const custom = store.prefs.customTemplates.map((template, index) => ({
      id: "custom-" + index + "-" + template.name,
      name: template.name,
      icon: "star-outline",
      category: "Custom",
      title: "",
      body: template.body,
      description: "Your saved template",
      customIndex: index,
    }));
    return searchTemplateList([...builtins, ...custom], templateSearch, templateCategory);
  }, [store.prefs.customTemplates, templateSearch, templateCategory]);
  const templateCategories = getAllTemplateCategories(store.prefs.customTemplates);
  const saveCustomTemplate = () => {
    const name = customTemplateName.trim();
    if (!name || !customTemplateBody.trim() || customTemplateBody.length > 20_000) {
      snack.show(customTemplateBody.length > 20_000 ? "Template content must be 20,000 characters or fewer" : "Add a template name and some content");
      warn();
      return;
    }
    const normalized = normalizeCustomTemplates([...store.prefs.customTemplates, { name, body: customTemplateBody }]);
    if (normalized.length !== store.prefs.customTemplates.length + 1) {
      snack.show("That template name is already used or the template limit was reached");
      warn();
      return;
    }
    store.setPrefs({ customTemplates: normalized });
    setCustomTemplateName("");
    setCustomTemplateBody("");
    setCustomTemplateEditor(false);
    setTemplateCategory("Custom");
    success();
    snack.show("Custom template saved");
  };
  const deleteCustomTemplate = (index: number) => {
    const next = store.prefs.customTemplates.filter((_, itemIndex) => itemIndex !== index);
    store.setPrefs({ customTemplates: next });
    success();
    snack.show("Custom template deleted");
  };

  const addSearchToken = (token: string) => {
    setSearch((current) => {
      const parts = current.trim().split(/\s+/).filter(Boolean);
      return parts.includes(token) ? current : [...parts, token].join(" ");
    });
  };
  const addRecentSearchToken = () => {
    addSearchToken(addRecentDateSearchToken());
  };
  const notes = useMemo(
    () => {
      const q = store.query({ archived: archivedMode, folder: folder ?? undefined, search, tag: tagFilter ?? undefined });
      const base = fileMode ? q.filter((n) => !!n.fileName) : q;
      return smart ? base.filter(smart) : base;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- store.rev is the change signal; store.notes mutates in place
    [store, store.rev, folder, search, tagFilter, fileMode, smart, archivedMode]
  );
  const allVisibleSelected = notes.length > 0 && notes.every((note) => selected.has(note.id));
  const allSelectedPinned = selected.size > 0 && [...selected].every((id) => store.note(id)?.pinned);
  const allSelectedArchived = selected.size > 0 && [...selected].every((id) => !!store.note(id)?.archivedAt);
  // drag-reorder only makes sense for the unfiltered manual-sort list
  const canReorder = store.prefs.sortBy === "manual" && store.prefs.viewMode === "list"
    && !folder && !tagFilter && !fileMode && !archivedMode && !smart && !search.trim();
  // group list-mode notes into date buckets
  const listData = useMemo(() => {
    if (store.prefs.viewMode !== "list") return [] as ({ type: "header"; label: string } | { type: "note"; note: Note })[];
    if (search.trim()) return notes.map((note) => ({ type: "note" as const, note }));
    const day = 86400_000;
    // eslint-disable-next-line react-hooks/purity
    const now = Date.now();
    const buckets: { label: string; items: Note[] }[] = [
      { label: "Today", items: [] }, { label: "Yesterday", items: [] },
      { label: "This Week", items: [] }, { label: "Older", items: [] },
    ];
    for (const n of notes) {
      const age = now - n.updatedAt;
      if (age < day) buckets[0].items.push(n);
      else if (age < 2 * day) buckets[1].items.push(n);
      else if (age < 7 * day) buckets[2].items.push(n);
      else buckets[3].items.push(n);
    }
    const out: ({ type: "header"; label: string } | { type: "note"; note: Note })[] = [];
    for (const b of buckets) {
      if (!b.items.length) continue;
      out.push({ type: "header", label: b.label });
      b.items.forEach((n) => out.push({ type: "note", note: n }));
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- store.rev is the change signal
  }, [notes, store.prefs.viewMode, store.rev]);
  // grid mode: rows of pseudo-randomly 2 or 3 cards (seeded by note ids — pure)
  const gridRows = useMemo(() => {
    const rows: Note[][] = [];
    const base = notes.reduce((a, n) => a + n.id.length * 31 + n.id.charCodeAt(0), 7);
    let i = 0, rowIdx = 0;
    while (i < notes.length) {
      const size = ((base + rowIdx * 2654435761) % 2147483648) % 2 === 0 ? 2 : 3;
      rows.push(notes.slice(i, i + size));
      i += size; rowIdx++;
    }
    return rows;
  }, [notes]);
  const tagVisibleNotes = store.activeNotes().filter((note) => !isPrivateNote(note));
  const allTags = [...new Set(tagVisibleNotes.flatMap((note) => note.tags))].sort();
  const trashCount = store.notes.filter((n) => n.deletedAt !== null).length;

  const countFor = (f: string | null) => {
    if (f === null) return tagVisibleNotes.length;
    const names = store.folderFamily(f);
    return tagVisibleNotes.filter((note) => names.has(note.folder)).length;
  };


  const importNotes = async (kind: "json" | "text" | "photos" | "audio" | "docs") => {
    setImporting(true);
    try {
    if (kind === "json") {
      const res = await DocumentPicker.getDocumentAsync({ type: "application/json", copyToCacheDirectory: true });
      if (res.canceled || !res.assets?.[0]) return;
      try {
        const fs = await import("expo-file-system/legacy");
        const added = await store.importJSON(await fs.readAsStringAsync(res.assets[0].uri));
        snack.show(`Imported ${added} note${added === 1 ? "" : "s"}`); success();
      } catch (error) {
        snack.show(error instanceof Error && error.message.includes("passphrase") ? "Open Settings to import this encrypted JSON backup" : "Import failed — not a valid backup");
        warn();
      }
      return;
    }
    if (kind === "photos") {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.9, allowsMultipleSelection: true, selectionLimit: 30 });
      if (res.canceled || !res.assets?.length) { setImporting(false); return; }
      // chunk into notes of up to 30 photos
      const uris: string[] = [];
      for (const a of res.assets) {
        try { const small = a.uri ? await downscaleImageUri(a.uri) : null; uris.push(small ? await saveImageUriToDisk(small) : a.uri); } catch { if (a.uri) uris.push(a.uri); }
      }
      let n = 0;
      for (let i = 0; i < uris.length; i += 30) {
        store.createNote({ title: `Photos — ${new Date().toLocaleDateString()}`, body: "", images: uris.slice(i, i + 30), folder: folder ?? store.prefs.defaultFolder });
        n++;
      }
      snack.show(`Imported ${uris.length} photo${uris.length === 1 ? "" : "s"} in ${n} note${n === 1 ? "" : "s"}`); success();
      return;
    }
    const res = await DocumentPicker.getDocumentAsync({ type: kind === "audio" ? ["audio/*"] : kind === "docs" ? ["application/pdf","application/msword","application/vnd.openxmlformats-officedocument.wordprocessingml.document","application/vnd.apple.pages","text/plain","text/markdown"] : "*/*", copyToCacheDirectory: true, multiple: true });
    // images picked via Files/any → group into photo notes (30 per note)
    if (!res.canceled && res.assets?.length && res.assets.every((a) => (a.mimeType ?? "").startsWith("image/"))) {
      const uris: string[] = [];
      for (const a of res.assets) { try { uris.push(a.uri); } catch {} }
      let n = 0;
      for (let i = 0; i < uris.length; i += 30) {
        store.createNote({ title: `Photos — ${new Date().toLocaleDateString()}`, body: "", images: uris.slice(i, i + 30), folder: folder ?? store.prefs.defaultFolder });
        n++;
      }
      snack.show(`Imported ${uris.length} photo${uris.length === 1 ? "" : "s"} in ${n} note${n === 1 ? "" : "s"}`); success();
      setImporting(false); return;
    }
    if (res.canceled || !res.assets?.length) return;
    try {
      const files = await importFiles(res.assets.map((a) => ({ uri: a.uri, name: a.name })));
      let added = 0;
      for (const f of files) {
        // text kinds become editable file-notes; binaries are view-only file-notes
        store.createNote({
          title: f.name.replace(/\.[^.]+$/, ""),
          body: isTextKind(f.kind) ? f.body : "",
          fileName: f.name, filePath: f.path, fileKind: f.kind,
          folder: folder ?? store.prefs.defaultFolder,
        });
        added++;
      }
      if (added) { snack.show(`Imported ${added} file${added === 1 ? "" : "s"}`); success(); }
    } catch { snack.show("Import failed"); }
    } finally { setImporting(false); }
  };

  useEffect(() => {
    if (!params.folder) return;
    const id = setTimeout(() => { setFolder(params.folder!); setFileMode(false); setSmart(null); setTagFilter(null); setArchivedMode(false); }, 0);
    return () => clearTimeout(id);
  }, [params.folder]);
  useEffect(() => {
    const c = params.collection;
    if (!c) return;
    const custom = store.prefs.smartCollections.find((item) => item.id === c);
    const builtIn = BUILTIN_COLLECTIONS.find((item) => item.id === c);
    const pred = custom || builtIn
      ? (note: Note) => matchesCollection(note, custom ?? builtIn!)
      : COLLECTION_PREDS[c];
    if (!pred) return;
    (pred as any).colKey = c;
    const id = setTimeout(() => { setSmart(() => pred); setFolder(null); setFileMode(false); setTagFilter(null); setArchivedMode(false); }, 0);
    return () => clearTimeout(id);
  }, [params.collection, store.rev, store.prefs.smartCollections]);

  const drawer = (
    <>
      <DrawerSection title="VIEWS" staggerIndex={0}>
        <DrawerItem icon="albums-outline" label={`All Notes (${countFor(null)})`} active={folder === null && !smart} onPress={() => { setFolder(null); setSmart(null); setFileMode(false); closeDrawer(); }} />
        <DrawerItem icon="archive-outline" label={`Archived (${store.archivedNotes().length})`} active={archivedMode}
          onPress={() => { setArchivedMode((v) => !v); setFolder(null); setTagFilter(null); setFileMode(false); setSmart(null); closeDrawer(); }} />
      </DrawerSection>
      <DrawerSection title="FOLDERS" staggerIndex={1}>
        <DrawerItem icon="folder-open-outline" label="Manage folders" onPress={() => { closeDrawer(); router.push("/folders"); }} />
      </DrawerSection>
      <DrawerSection title="SMART VIEWS" staggerIndex={2}>
        {BUILTIN_COLLECTIONS.map((collection) => (
          <DrawerItem key={collection.id} icon="albums-outline" label={collection.name} active={(smart as any)?.colKey === collection.id} onPress={() => {
            const predicate = (note: Note) => matchesCollection(note, collection);
            (predicate as any).colKey = collection.id;
            setSmart(() => predicate); setFolder(null); setFileMode(false); setTagFilter(null); setArchivedMode(false); closeDrawer();
          }} />
        ))}
        {store.prefs.smartCollections.map((collection) => (
          <DrawerItem key={collection.id} icon="albums-outline" label={collection.name} active={(smart as any)?.colKey === collection.id} onPress={() => {
            const predicate = (note: Note) => matchesCollection(note, collection);
            (predicate as any).colKey = collection.id;
            setSmart(() => predicate); setFolder(null); setFileMode(false); setTagFilter(null); setArchivedMode(false); closeDrawer();
          }} />
        ))}
        <DrawerItem icon="options-outline" label="Manage Smart Collections" onPress={() => { closeDrawer(); router.push("/collections"); }} />
      </DrawerSection>
      <DrawerSection title="TOOLS" staggerIndex={3}>
        <DrawerItem icon="calendar-outline" label="Calendar" onPress={() => { closeDrawer(); router.push("/calendar"); }} />
        <DrawerItem icon="grid-outline" label="Board" onPress={() => { closeDrawer(); router.push("/kanban"); }} />
        <DrawerItem icon="checkbox-outline" label={`Tasks (${store.activeNotes().filter(n=>!n.locked&&!n.incognito).reduce((a,n)=>a+n.body.split("\n").filter(l=>/^[-*+]\s+\[ \]/.test(l.trim())).length,0)})`} onPress={() => { closeDrawer(); router.push("/tasks"); }} />
        <DrawerItem icon="timer-outline" label="Focus Timer" onPress={() => { closeDrawer(); router.push("/focus"); }} />
        <DrawerItem icon="time-outline" label="Review Queue" onPress={() => { closeDrawer(); router.push("/review"); }} />
        <DrawerItem icon="stats-chart-outline" label="View your Stats" onPress={() => { closeDrawer(); router.push("/stats"); }} />
        <DrawerItem icon="copy-outline" label="Possible duplicates" onPress={() => { closeDrawer(); router.push("/dupes"); }} />
        <DrawerItem icon="flash-outline" label={STRINGS.quickSwitch} onPress={() => { setSwitcherOpen(true); setSwitcherQ(""); closeDrawer(); }} />
      </DrawerSection>
      <DrawerSection title="FILES" staggerIndex={4}>
        <DrawerItem icon="folder-open-outline" label="All Files" onPress={() => { closeDrawer(); router.push("/files"); }} />
        <DrawerItem icon="play-circle-outline" label="Voice Memos" onPress={() => { closeDrawer(); router.push("/voice"); }} />
      </DrawerSection>
      <DrawerSection title="TAGS" staggerIndex={5}>
          {allTags.map((tag) => {
            const cnt = tagVisibleNotes.filter((n) => n.tags.some((tg) => tg === tag || tg.startsWith(tag + "/"))).length;
            return (
              <DrawerItem key={tag} icon="pricetag-outline" label={`${tag} (${cnt})`} active={tagFilter === tag}
                onPress={() => { setTagFilter(tagFilter === tag ? null : tag); setFileMode(false); closeDrawer(); }}
                onLongPress={() => { setRenameTag(tag); setRenameVal(tag); closeDrawer(); }}
                longPressLabel={`Rename tag ${tag}`} />
            );
          })}
          <DrawerItem icon="options-outline" label="Manage tags" onPress={() => { closeDrawer(); router.push("/tag-manager"); }} />
        </DrawerSection>
      <DrawerSection title="JOURNAL" staggerIndex={6}>
        <DrawerItem icon="journal-outline" label="Today's Entry" onPress={() => {
          const existing = journalEntryFor(store.notes);
          if (existing) { closeDrawer(); router.push(`/note/${existing.id}`); return; }
          const n = store.createNote({ folder: JOURNAL_FOLDER, title: new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }), body: `## ${promptOfDay()}\n\n${JOURNAL_CARD_BODY}` });
          closeDrawer(); router.push(`/note/${n.id}`);
        }} />
      </DrawerSection>
      <DrawerSection title="MORE" staggerIndex={7}>
        <DrawerItem icon="trash-outline" label={`Trash${trashCount ? ` (${trashCount})` : ""}`} onPress={() => router.push("/trash")} />
        <DrawerItem icon="settings-outline" label="Settings" onPress={() => router.push("/settings")} />
      </DrawerSection>
    </>
  );

  const pageTitle = smart ? ("Smart: " + (store.prefs.smartCollections.find((item) => item.id === (smart as any).colKey)?.name ?? BUILTIN_COLLECTIONS.find((item) => item.id === (smart as any).colKey)?.name ?? (smart as any).colKey ?? "filter")) : fileMode ? "File Notes" : archivedMode ? "Archived" : tagFilter ? `#${tagFilter}` : folder ?? "";
  const closeSearch = () => {
    searchInputRef.current?.blur();
    setSearch("");
    setSearchExpanded(false);
  };
  const toggleSearch = () => {
    if (searchExpanded) {
      closeSearch();
      return;
    }
    setSearchExpanded(true);
  };
  const toggleSelectMode = () => {
    searchInputRef.current?.blur();
    setSelectMode((active) => !active);
    setSelected(new Set());
  };
  const selectionActionItems: { icon: string; label: string; disabled?: boolean; danger?: boolean; onPress: () => void }[] = [
        { icon: allVisibleSelected ? "remove-circle-outline" : "checkbox-outline", label: allVisibleSelected ? "Deselect all" : "Select all", disabled: notes.length === 0, onPress: () => setSelected(allVisibleSelected ? new Set() : new Set(notes.map((note) => note.id))) },
        { icon: allSelectedPinned ? "pin" : "pin-outline", label: allSelectedPinned ? "Unpin selected" : "Pin selected", disabled: selected.size === 0, onPress: () => bulkAction("pin") },
        { icon: "folder-outline", label: "Move to folder", disabled: selected.size === 0, onPress: () => bulkAction("move") },
        { icon: "share-outline", label: "Share selected", disabled: selected.size === 0, onPress: shareSelected },
        { icon: allSelectedArchived ? "archive" : "archive-outline", label: allSelectedArchived ? "Unarchive selected" : "Archive selected", disabled: selected.size === 0, onPress: bulkArchive },
        { icon: "color-palette-outline", label: "Set color", disabled: selected.size === 0, onPress: bulkSetColor },
        { icon: "pricetag-outline", label: "Add tag", disabled: selected.size === 0, onPress: bulkAddTag },
        { icon: "pricetags-outline", label: "Remove tag", disabled: selected.size === 0, onPress: bulkRemoveTag },
        { icon: "trash-outline", label: "Move to Trash", disabled: selected.size === 0, danger: true, onPress: () => bulkAction("trash") },
        { icon: "close-circle-outline", label: "Exit select", onPress: toggleSelectMode },
      ];
  const optionMenuItems: { icon: string; label: string; disabled?: boolean; danger?: boolean; accent?: boolean; onPress: () => void }[] = [
        { icon: "search", label: searchExpanded ? "Close search" : "Search", onPress: toggleSearch },
        { icon: selectMode ? "close" : "checkbox-outline", label: selectMode ? "Exit select" : "Select", accent: selectMode, onPress: toggleSelectMode },
        { icon: store.prefs.viewMode === "grid" ? "list" : "grid", label: store.prefs.viewMode === "grid" ? "List view" : "Grid view", onPress: () => store.setPrefs({ viewMode: store.prefs.viewMode === "grid" ? "list" : "grid" }) },
        { icon: "notifications-outline", label: "Notifications", onPress: () => router.push("/notifications") },
        { icon: "add-circle-outline", label: "New Note", accent: true, onPress: () => setTemplateModal(true) },
        { icon: "download-outline", label: "Import notes…", onPress: () => setImportSheet(true) },
        { icon: "mic-outline", label: "Voice Memos", onPress: () => router.push("/voice") },
      ];

  return (
    <Shell
      title={`Homepage ::${pageTitle ? ` ${pageTitle}` : ""}`}
      closeSignal={drawerClose}
      drawer={drawer}
      right={
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="More options"
            accessibilityHint="Opens note list and creation actions"
            accessibilityState={{ expanded: menuOpen }}
            onPress={() => setMenuOpen((v) => !v)}
            hitSlop={6}
            style={({ pressed }) => ({
              width: 28,
              height: 28,
              borderRadius: 14,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: pressed ? t.accent + "20" : t.card + "CC",
              transform: [{ scale: pressed ? 0.95 : 1 }],
            })}
          >
            <Ionicons name="ellipsis-horizontal" size={14} color={menuOpen ? t.accent : t.text} />
          </Pressable>
        </View>
      }
      extensionExpanded={searchExpanded || selectMode}
      extensionHeight={(searchExpanded ? 52 : 0) + (selectMode ? 52 : 0)}
      headerExtension={
        <>
          {searchExpanded && (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10, height: 40, marginHorizontal: 12, marginTop: 4, marginBottom: 8, paddingHorizontal: 12, borderRadius: 12, backgroundColor: t.sidebar }}>
              <SearchGlyph color={t.sub} size={20} />
              <TextInput
                ref={searchInputRef}
                accessibilityRole="search"
                accessibilityLabel="Search notes"
                placeholder="Search notes, tags, folders…"
                placeholderTextColor={t.sub}
                value={search}
                onChangeText={setSearch}
                returnKeyType="search"
                underlineColorAndroid="transparent"
                style={{ flex: 1, color: t.text, fontSize: 15, paddingVertical: 0 }}
              />
              {!!search && (
                <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setSearch("")} hitSlop={8}>
                  <Ionicons name="close-circle" size={18} color={t.sub} />
                </Pressable>
              )}
              <Pressable accessibilityRole="button" accessibilityLabel="Close search" onPress={closeSearch} hitSlop={8}>
                <Ionicons name="close" size={18} color={t.sub} />
              </Pressable>
            </View>
          )}
          {selectMode && (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, height: 40, marginHorizontal: 12, marginTop: 4, marginBottom: 8, paddingHorizontal: 12, borderRadius: 12, backgroundColor: t.accent + "14" }}>
              <Ionicons name="checkmark-circle-outline" size={18} color={t.accent} />
              <Text accessibilityLiveRegion="polite" style={{ flex: 1, color: t.text, fontSize: 14, fontWeight: "600" }}>
                {selected.size} selected
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Selected note actions"
                accessibilityHint="Opens actions for selected notes"
                onPress={() => setSelectionActionsOpen(true)}
                hitSlop={8}
                style={({ pressed }) => ({
                  width: 32,
                  height: 32,
                  borderRadius: 16,
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: pressed ? 0.55 : 1,
                })}
              >
                <Ionicons name="ellipsis-horizontal" size={16} color={t.text} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Done selecting notes"
                onPress={toggleSelectMode}
                hitSlop={8}
                style={({ pressed }) => ({
                  width: 32,
                  height: 32,
                  borderRadius: 16,
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: pressed ? 0.55 : 1,
                })}
              >
                <Ionicons name="close" size={18} color={t.sub} />
              </Pressable>
            </View>
          )}
        </>
      }
    >
      {!search && !folder && !tagFilter && !fileMode && !selectMode && onThisDay(store.notes).length > 0 && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Open on this day note: ${displayTitle(onThisDay(store.notes)[0])}`}
          accessibilityHint="Opens a note created on this date in a previous year"
          onPress={() => { const n = onThisDay(store.notes)[0]; router.push(`/note/${n.id}`); }}
          style={{ flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: 14, marginTop: 8, padding: 10, borderRadius: 10, backgroundColor: t.accent + "14", borderWidth: StyleSheet.hairlineWidth, borderColor: t.accent + "44" }}
        >
          <Ionicons name="time-outline" size={15} color={t.accent} />
          <Text style={{ color: t.accent, fontSize: 12, flex: 1 }} numberOfLines={1}>
            On this day ({new Date(onThisDay(store.notes)[0].createdAt).getFullYear()}): {displayTitle(onThisDay(store.notes)[0])}
          </Text>
        </Pressable>
      )}
      <Animated.View style={{ flex: 1, transform: [{ scaleY: squash }, { scaleX: squashX }] }}>
      {notes.length === 0 ? (
        <View style={styles.empty}>
          <Ionicons name="document-text-outline" size={48} color={t.sub} />
          <Text style={[styles.emptyText, { color: t.sub }]}>
            {search ? "No matches" : fileMode ? "No file notes yet — import files via ⋯ → Import" : tagFilter ? `No notes tagged #${tagFilter}` : folder ? `No notes in "${folder}"` : "No notes yet"}
          </Text>
          {!search && !folder && !tagFilter && !fileMode && (
            <View style={{ flexDirection: "row", gap: 12, marginTop: 14 }}>
              <Pressable accessibilityRole="button" accessibilityLabel="New note" onPress={() => setTemplateModal(true)} style={{ paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20, backgroundColor: t.accent }}>
                <Text style={{ color: t.accentText, fontWeight: "600", fontSize: 13 }}>New Note</Text>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Paste clipboard as a note" onPress={async () => {
                const text = await Clipboard.getStringAsync();
                if (!text?.trim()) { snack.show("Clipboard is empty"); return; }
                const lines = text.trim().split("\n");
                const n = store.createNote({ folder: folder ?? store.prefs.defaultFolder, title: lines[0].slice(0, 60), body: lines.slice(1).join("\n") });
                success(); router.push(`/note/${n.id}`);
              }} style={{ paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20, borderWidth: 1, borderColor: t.border }}>
                <Text style={{ color: t.text, fontWeight: "600", fontSize: 13 }}>Paste</Text>
              </Pressable>
            </View>
          )}
        </View>
      ) : store.prefs.viewMode === "grid" ? (
          <FlatList
            key="grid-rows"
            data={gridRows}
            keyExtractor={(r, i) => (r[0]?.id ?? "x") + "-" + i}
            keyboardShouldPersistTaps="always"
            contentContainerStyle={styles.grid}
            scrollEventThrottle={16}
            windowSize={7}
            maxToRenderPerBatch={10}
            initialNumToRender={10}
            removeClippedSubviews
            onScroll={onListScroll}
            onScrollEndDrag={bounceBack}
            onMomentumScrollEnd={bounceBack}
            renderItem={({ item: row, index: rowIndex }) => (
              <View style={{ flexDirection: "row", gap: 10, marginBottom: 10 }}>
                {row.map((n) => (
                  <View key={n.id} style={{ flex: 1 }}>
                    <SwipeableNote
                      note={n}
                      query={search}
                      selected={selectMode ? selected.has(n.id) : undefined}
                      onPress={() => {
                        if (selectMode) {
                          toggleSelect(n.id);
                        } else {
                          router.push(`/note/${n.id}`);
                        }
                      }}
                      onLongPress={() => noteActions(n)}
                    />
                  </View>
                ))}
              </View>
            )}
          />
        ) : (
          <FlatList
            key="list"
            data={listData}
            keyExtractor={(it, i) => it.type === "header" ? `h-${it.label}` : it.note.id + "-" + i}
            keyboardShouldPersistTaps="always"
            contentContainerStyle={styles.grid}
            scrollEventThrottle={16}
            windowSize={7}
            maxToRenderPerBatch={10}
            initialNumToRender={10}
            removeClippedSubviews
            onScroll={onListScroll}
            onScrollEndDrag={bounceBack}
            onMomentumScrollEnd={bounceBack}
            renderItem={({ item, index }) => item.type === "header" ? (
              <Text style={[styles.sectionHeader, { color: t.sub }]}>{item.label}</Text>
            ) : (
              <SwipeableNote index={index} reorderable={canReorder} note={item.note} query={search} selected={selectMode ? selected.has(item.note.id) : undefined}
                onPress={() => {
                  if (selectMode) {
                    toggleSelect(item.note.id);
                  } else {
                    router.push(`/note/${item.note.id}`);
                  }
                }}
                onLongPress={() => noteActions(item.note)} />
            )}
          />
      )}
      <EdgeFadeOverlay edges={["top", "bottom"]} />
      </Animated.View>

      {/* Header options use the shared bottom-sheet interaction. */}
      <BottomSheet
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        accessibilityLabel="Close options menu"
        sheetStyle={{ width: "100%", backgroundColor: t.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 12, paddingBottom: 28, paddingHorizontal: 16, maxHeight: "70%" }}
      >
        {(closeSheet) => (
          <>
            {optionMenuItems.map((m) => {
              const color = m.danger ? t.danger : m.accent ? t.accent : t.text;
              return (
              <PressableScale
                key={m.label}
                accessibilityRole="button"
                accessibilityLabel={m.label}
                accessibilityState={{ selected: !!m.accent, disabled: !!m.disabled }}
                disabled={!!m.disabled}
                onPress={() => closeSheet(m.onPress)}
                style={{ flexDirection: "row", alignItems: "center", paddingVertical: 12, paddingHorizontal: 12, opacity: m.disabled ? 0.4 : 1 }}
              >
                <Ionicons name={m.icon as any} size={20} color={color} />
                <Text style={{ color, fontSize: 16 }}>{m.label}</Text>
              </PressableScale>
              );
            })}
          </>
        )}
      </BottomSheet>

      <BottomSheet
        visible={selectionActionsOpen}
        onClose={() => setSelectionActionsOpen(false)}
        accessibilityLabel="Close selected note actions"
        sheetStyle={{ width: "100%", backgroundColor: t.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 12, paddingBottom: 28, paddingHorizontal: 16, maxHeight: "70%" }}
      >
        {(closeSheet) => (
          <>
            {selectionActionItems.map((m) => {
              const color = m.danger ? t.danger : t.text;
              return (
                <PressableScale
                  key={m.label}
                  accessibilityRole="button"
                  accessibilityLabel={m.label}
                  accessibilityState={{ disabled: !!m.disabled }}
                  disabled={!!m.disabled}
                  onPress={() => closeSheet(() => {
                    setSelectionActionsOpen(false);
                    m.onPress();
                  })}
                  style={{ flexDirection: "row", alignItems: "center", minHeight: 42, paddingHorizontal: 10, borderRadius: 9, opacity: m.disabled ? 0.4 : 1 }}
                >
                  <Ionicons name={m.icon as any} size={20} color={color} />
                  <Text style={{ marginLeft: 10, color, fontSize: 15 }}>{m.label}</Text>
                </PressableScale>
              );
            })}
          </>
        )}
      </BottomSheet>

      {/* note long-press actions — themed sheet */}
      <BottomSheet
        visible={actionNote !== null}
        onClose={() => setActionNote(null)}
        accessibilityLabel="Close note actions"
        sheetStyle={{ width: "100%", backgroundColor: t.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, padding: 16, paddingBottom: 28, maxHeight: "70%" }}
      >
        {(closeSheet) => (
          <>
            {actionNote && actionStep === "main" ? (<>
              {store.prefs.sortBy === "manual" && [
                { icon: "arrow-up", label: "Move up", fn: () => store.moveNote(actionNote!.id, -1) },
                { icon: "arrow-down", label: "Move down", fn: () => store.moveNote(actionNote!.id, 1) },
              ].map((a: any) => (
                <PressableScale
                  key={a.label}
                  accessibilityRole="button"
                  accessibilityLabel={`${a.label}: ${displayTitle(actionNote!)}`}
                  onPress={() => closeSheet(a.fn)}
                  style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 12, borderRadius: 10 }}
                >
                  <Ionicons name={a.icon as any} size={18} color={t.text} />
                  <Text style={{ color: t.text, fontSize: 15, flex: 1 }}>{a.label}</Text>
                </PressableScale>
              ))}
              {([
                { icon: actionNote?.pinned ? "pin" : "pin-outline", label: actionNote?.pinned ? "Unpin" : "Pin", fn: () => store.updateNote(actionNote!.id, { pinned: !actionNote!.pinned }) },
                { icon: "copy-outline", label: "Duplicate", fn: () => { void duplicateNoteWithAssets(actionNote!).then((ok) => { if (ok) { snack.show("Note duplicated"); success(); } else snack.show(actionNote?.locked ? "Unlock the note before duplicating it" : "Could not duplicate attachments"); }); } },
                { icon: "folder-outline", label: "Move to Folder", fn: () => setActionStep("folder") },
                { icon: "trash-outline", label: "Move to Trash", danger: true, fn: () => store.trashNote(actionNote!.id) },
              ]).map((a: any) => (
                <PressableScale
                  key={a.label}
                  accessibilityRole="button"
                  accessibilityLabel={`${a.label}: ${displayTitle(actionNote!)}`}
                  onPress={() => a.label === "Move to Folder" ? a.fn() : closeSheet(a.fn)}
                  style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 12, borderRadius: 10 }}
                >
                  <Ionicons name={a.icon as any} size={18} color={a.danger ? t.danger : t.text} />
                  <Text style={{ color: a.danger ? t.danger : t.text, fontSize: 15, flex: 1 }}>{a.label}</Text>
                </PressableScale>
              ))}
            </>) : actionNote && actionStep === "folder" ? (<>
              <View accessibilityRole="radiogroup" accessibilityLabel={`Move ${displayTitle(actionNote!)} to folder`}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 12, paddingVertical: 8 }}>
                  <Text style={{ color: t.sub, fontSize: 13, fontWeight: "600" }}>Move to folder</Text>
                  <PressableScale accessibilityRole="button" accessibilityLabel="Back to note actions" onPress={() => setActionStep("main")} style={{ padding: 6 }}>
                    <Text style={{ color: t.sub, fontSize: 13 }}>Back</Text>
                  </PressableScale>
                </View>
                {["", ...store.folderNames()].map((f) => (
                  <PressableScale
                    key={f || "none"}
                    accessibilityRole="radio"
                    accessibilityLabel={f || "No folder"}
                    accessibilityState={{ checked: f === actionNote?.folder }}
                    onPress={() => closeSheet(() => { store.updateNote(actionNote!.id, { folder: f }); setActionNote(null); })}
                    style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 11, borderRadius: 10 }}
                  >
                    <Ionicons name="folder-outline" size={16} color={t.sub} />
                    <Text style={{ color: f === actionNote?.folder ? t.accent : t.text, fontSize: 14, flex: 1 }}>{f || "No folder"}</Text>
                    {f === actionNote?.folder && <Ionicons name="checkmark" size={15} color={t.accent} />}
                  </PressableScale>
                ))}
              </View>
            </>) : null}
          </>
        )}
      </BottomSheet>

      {/* import format sheet */}
      <BottomSheet
        visible={importSheet}
        onClose={() => setImportSheet(false)}
        accessibilityLabel="Close import options"
        sheetStyle={{ width: "100%", backgroundColor: t.bg, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 32 }}
      >
        {(closeSheet) => (
          <>
            {([
              ["images-outline", "Photos (up to 30 per note)", "photos"],
              ["musical-notes-outline", "Audio files", "audio"],
              ["document-text-outline", "Documents (.doc .pages .pdf .txt .md)", "docs"],
              ["code-slash-outline", "Files (any type — code, data, misc)", "text"],
              ["cloud-download-outline", "Backup (.json)", "json"],
            ] as const).map(([icon, label, kind]) => (
              <PressableScale
                key={kind}
                accessibilityRole="button"
                accessibilityLabel={label}
                onPress={() => closeSheet(() => importNotes(kind as any))}
                style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 13 }}
              >
                <Ionicons name={icon as any} size={20} color={t.accent} />
                <Text style={{ color: t.text, fontSize: 15, flex: 1 }}>{label}</Text>
                <Ionicons name="chevron-forward" size={16} color={t.sub} />
              </PressableScale>
            ))}
          </>
        )}
      </BottomSheet>

      {/* import progress overlay */}
      {importing && (
        <View
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel="Importing files"
          accessibilityState={{ busy: true }}
          accessibilityViewIsModal
          style={{ ...StyleSheet.absoluteFill, backgroundColor: "rgba(0,0,0,0.35)", alignItems: "center", justifyContent: "center", zIndex: 50 }}
        >
          <View style={{ backgroundColor: t.card, borderRadius: 16, padding: 24, alignItems: "center", gap: 10, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border }}>
            <ActivityIndicator color={t.accent} size="large" />
            <Text style={{ color: t.text, fontSize: 14, fontWeight: "600" }}>Importing files…</Text>
            <Text style={{ color: t.sub, fontSize: 12 }}>Processing and adding to your notes</Text>
          </View>
        </View>
      )}

      {/* new folder modal */}
      <Modal visible={folderModal} transparent animationType={reduceMotion ? "none" : "fade"} onRequestClose={() => setFolderModal(false)}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close new folder dialog" style={styles.modalBg} onPress={() => setFolderModal(false)}>
          <Pressable
            accessible={false}
            accessibilityViewIsModal
            style={[styles.modalCard, { backgroundColor: t.card, borderColor: t.border }]}
            onPress={(e) => e.stopPropagation()}
          >
            <Text accessibilityRole="header" style={{ color: t.text, fontSize: 16, fontWeight: "600", marginBottom: 10 }}>New Folder</Text>
            <TextInput
              style={[styles.modalInput, { color: t.text, borderColor: t.border }]}
              placeholder="Folder name"
              placeholderTextColor={t.sub}
              accessibilityLabel="Folder name"
              value={folderName}
              onChangeText={setFolderName}
              autoFocus
            />
            <Text style={{ color: t.sub, fontSize: 12, marginTop: 10, marginBottom: 4 }}>Parent folder (optional)</Text>
            <View accessibilityRole="radiogroup" accessibilityLabel="Parent folder" style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              <Pressable
                accessibilityRole="radio"
                accessibilityLabel="No parent folder"
                accessibilityState={{ checked: folderParent === null }}
                onPress={() => setFolderParent(null)}
                style={[styles.chip, { borderColor: folderParent === null ? t.accent : t.border }]}
              >
                <Text style={{ color: folderParent === null ? t.accent : t.text, fontSize: 12 }}>None</Text>
              </Pressable>
              {store.folderNames().map((f) => (
                <Pressable
                  key={f}
                  accessibilityRole="radio"
                  accessibilityLabel={`Parent folder ${f}`}
                  accessibilityState={{ checked: folderParent === f }}
                  onPress={() => setFolderParent(folderParent === f ? null : f)}
                  style={[styles.chip, { borderColor: folderParent === f ? t.accent : t.border }]}
                >
                  <Text style={{ color: folderParent === f ? t.accent : t.text, fontSize: 12 }}>{f}</Text>
                </Pressable>
              ))}
            </View>
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 10, marginTop: 14 }}>
              <Pressable accessibilityRole="button" accessibilityLabel="Cancel new folder" onPress={() => setFolderModal(false)} style={styles.modalBtn}>
                <Text style={{ color: t.sub }}>Cancel</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Create folder"
                accessibilityState={{ disabled: !folderName.trim() }}
                disabled={!folderName.trim()}
                onPress={() => {
                  if (folderName.trim()) { store.addFolder(folderName.trim(), folderParent); snack.show("Folder created"); success(); setFolderName(""); setFolderParent(null); setFolderModal(false); }
                }}
                style={[styles.modalBtn, { opacity: folderName.trim() ? 1 : 0.4 }]}
              >
                <Text style={{ color: t.accent, fontWeight: "600" }}>Create</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* quick switcher + command palette */}
      <Modal visible={switcherOpen} transparent animationType={reduceMotion ? "none" : "fade"} onRequestClose={() => setSwitcherOpen(false)}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close quick switcher"
          style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "flex-start", paddingTop: 90, paddingHorizontal: 20 }}
          onPress={() => setSwitcherOpen(false)}
        >
          <Pressable
            accessible={false}
            accessibilityViewIsModal
            style={{ backgroundColor: t.card, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, padding: 10, maxHeight: "70%" }}
            onPress={(e) => e.stopPropagation()}
          >
            <TextInput
              accessibilityRole="search"
              accessibilityLabel="Search notes and commands"
              value={switcherQ}
              onChangeText={setSwitcherQ}
              placeholder="Type to find a note or run a command…"
              placeholderTextColor={t.sub}
              autoFocus
              style={{ color: t.text, fontSize: 15, paddingHorizontal: 10, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }} />
            <ScrollView keyboardShouldPersistTaps="handled">
              {/* commands */}
              {[["add-circle-outline","New note",()=>{const n=store.createNote({folder:folder??store.prefs.defaultFolder});setSwitcherOpen(false);router.push(`/note/${n.id}`);}],
                ["brush-outline","New sketch",()=>{setSwitcherOpen(false);router.push("/sketch");}],
                ["journal-outline","Open today's journal",()=>{const j=journalEntryFor(store.notes);setSwitcherOpen(false);router.push(j?`/note/${j.id}`:"/settings");}],
                ["trash-outline","Open trash",()=>{setSwitcherOpen(false);router.push("/trash");}],
                ["settings-outline","Open settings",()=>{setSwitcherOpen(false);router.push("/settings");}],
               ].filter(([, ,]) => !switcherQ || (switcherQ.length < 2)).map(([icon,label,fn]:any)=>(
                <PressableScale
                  key={label}
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  onPress={fn}
                  style={{ flexDirection:"row", alignItems:"center", gap:10, paddingHorizontal:10, paddingVertical:11, borderRadius:10 }}
                >
                  <Ionicons name={icon} size={16} color={t.accent} /><Text style={{color:t.text,fontSize:14}}>{label}</Text>
                </PressableScale>
              ))}
              {/* notes */}
              {store.query({ search: switcherQ }).filter((n) => !n.incognito).slice(0,12).map((n)=>(
                <PressableScale
                  key={n.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${displayTitle(n)}${n.locked ? ", locked note" : ""}`}
                  onPress={()=>{setSwitcherOpen(false);router.push(`/note/${n.id}`);}}
                  style={{ flexDirection:"row", alignItems:"center", gap:10, paddingHorizontal:10, paddingVertical:11, borderRadius:10 }}
                >
                  <Ionicons name="document-text-outline" size={15} color={t.sub} />
                  <View style={{flex:1}}><Text style={{color:t.text,fontSize:14}} numberOfLines={1}>{displayTitle(n)}</Text>
                  <Text style={{color:t.sub,fontSize:11}} numberOfLines={1}>{n.folder||""}</Text></View>
                </PressableScale>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {/* tag rename modal */}
      <Modal visible={renameTag !== null} transparent animationType={reduceMotion ? "none" : "fade"} onRequestClose={() => setRenameTag(null)}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close rename tag dialog"
          style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "center", padding: 40 }}
          onPress={() => setRenameTag(null)}
        >
          <Pressable
            accessible={false}
            accessibilityViewIsModal
            style={{ backgroundColor: t.card, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, padding: 16 }}
            onPress={(e) => e.stopPropagation()}
          >
            <Text accessibilityRole="header" style={{ color: t.sub, fontSize: 11, fontWeight: "700", letterSpacing: 1, marginBottom: 8 }}>RENAME TAG</Text>
            <TextInput
              accessibilityLabel="Tag name"
              value={renameVal}
              onChangeText={setRenameVal}
              autoFocus
              placeholder={renameTag ?? ""}
              placeholderTextColor={t.sub}
              style={{ color: t.text, fontSize: 15, borderWidth: 1, borderColor: t.border, borderRadius: 10, padding: 10, marginBottom: 12 }} />
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 10 }}>
              <Pressable accessibilityRole="button" accessibilityLabel="Cancel renaming tag" onPress={() => setRenameTag(null)} style={{ paddingHorizontal: 14, paddingVertical: 8 }}><Text style={{ color: t.sub }}>Cancel</Text></Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Rename tag"
                accessibilityState={{ disabled: !renameVal.trim() }}
                disabled={!renameVal.trim()}
                onPress={() => { if (renameTag && renameVal.trim()) { store.renameTag(renameTag, renameVal.trim()); if (tagFilter === renameTag) setTagFilter(renameVal.trim().toLowerCase().replace(/\s+/g, "-")); } setRenameTag(null); }}
                style={{ backgroundColor: t.accent, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8, opacity: renameVal.trim() ? 1 : 0.4 }}
              ><Text style={{ color: t.accentText, fontWeight: "600" }}>Rename</Text></Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* template chooser */}
      <Modal visible={templateModal} transparent animationType={reduceMotion ? "none" : "fade"} onRequestClose={() => setTemplateModal(false)}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close template chooser" style={styles.modalBg} onPress={() => setTemplateModal(false)}>
          <Pressable accessible={false} accessibilityViewIsModal style={[styles.modalCard, { backgroundColor: t.card, borderColor: t.border, maxHeight: "90%" }]} onPress={(e) => e.stopPropagation()}>
            <Text accessibilityRole="header" style={{ color: t.text, fontSize: 16, fontWeight: "700", marginBottom: 10 }}>New Note</Text>
            <TextInput accessibilityLabel="Search templates" placeholder="Search templates…" placeholderTextColor={t.sub} value={templateSearch} onChangeText={setTemplateSearch} style={[styles.modalInput, { color: t.text, borderColor: t.border, marginBottom: 10 }]} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7, paddingBottom: 10 }}>
              {templateCategories.map((category) => (
                <Pressable key={category} accessibilityRole="button" accessibilityState={{ selected: templateCategory === category }} onPress={() => setTemplateCategory(category)} style={{ borderWidth: 1, borderColor: templateCategory === category ? t.accent : t.border, borderRadius: 16, paddingHorizontal: 11, minHeight: 34, justifyContent: "center", backgroundColor: templateCategory === category ? t.accent + "18" : "transparent" }}>
                  <Text style={{ color: templateCategory === category ? t.accent : t.text, fontSize: 12 }}>{category}</Text>
                </Pressable>
              ))}
            </ScrollView>
            <ScrollView style={{ maxHeight: 330 }} keyboardShouldPersistTaps="handled">
              {templateOptions.map((tp) => (
                <View key={tp.id} style={{ flexDirection: "row", alignItems: "center", borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }}>
                  <PressableScale
                    style={{ flex: 1, paddingVertical: 11, flexDirection: "column", alignItems: "flex-start" }}
                    accessibilityRole="button"
                    accessibilityLabel={tp.id === "voice-memo" ? "Start a voice memo" : "Create note from " + tp.name + " template"}
                    accessibilityHint={tp.id === "voice-memo" ? "Opens the standalone voice recording workspace" : "Creates and opens a note using this template"}
                    onPress={() => {
                      setTemplateModal(false);
                      if (tp.id === "voice-memo") {
                        router.push("/voice?workspace=record");
                        return;
                      }
                      const n = store.createNote({ folder: folder ?? store.prefs.defaultFolder, title: tp.title, body: expandTemplate(tp.body) });
                      success();
                      router.push("/note/" + n.id);
                    }}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, width: "100%" }}>
                      <Ionicons name={tp.icon as any} size={18} color={t.accent} />
                      <Text style={{ color: t.text, fontSize: 14, flex: 1, fontWeight: "600" }}>{tp.name}</Text>
                      <Text style={{ color: t.sub, fontSize: 10 }}>{tp.category}</Text>
                    </View>
                    {!!tp.body && <Text style={{ color: t.sub, fontSize: 12, marginTop: 4, marginLeft: 26 }} numberOfLines={2}>{tp.body}</Text>}
                  </PressableScale>
                  {tp.customIndex >= 0 && (
                    <Pressable accessibilityRole="button" accessibilityLabel={"Delete custom template " + tp.name} onPress={() => deleteCustomTemplate(tp.customIndex)} hitSlop={8} style={{ padding: 10 }}>
                      <Ionicons name="trash-outline" size={16} color={t.danger} />
                    </Pressable>
                  )}
                </View>
              ))}
              {!templateOptions.length && <Text style={{ color: t.sub, paddingVertical: 20, textAlign: "center" }}>No templates match this search.</Text>}
            </ScrollView>
            <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border, paddingTop: 10, marginTop: 10, gap: 9 }}>
              <Pressable accessibilityRole="button" accessibilityState={{ expanded: customTemplateEditor }} onPress={() => setCustomTemplateEditor((value) => !value)} style={{ minHeight: 40, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 }}>
                <Ionicons name={customTemplateEditor ? "chevron-up" : "add-circle-outline"} size={18} color={t.accent} />
                <Text style={{ color: t.accent, fontWeight: "700" }}>{customTemplateEditor ? "Close custom template editor" : "Create custom template"}</Text>
              </Pressable>
              {customTemplateEditor && (
                <View style={{ gap: 8 }}>
                  <TextInput accessibilityLabel="Custom template name" accessibilityHint="Maximum 60 characters" placeholder="Template name" placeholderTextColor={t.sub} value={customTemplateName} onChangeText={setCustomTemplateName} maxLength={60} style={[styles.modalInput, { color: t.text, borderColor: t.border }]} />
                  <Text style={{ color: t.sub, fontSize: 10, textAlign: "right" }}>{customTemplateName.length}/60 characters</Text>
                  <TextInput accessibilityLabel="Custom template content" accessibilityHint="Maximum 20,000 characters. Date, time, and weekday placeholders are supported." placeholder="Template content… (use {{date}}, {{time}}, or {{weekday}})" placeholderTextColor={t.sub} value={customTemplateBody} onChangeText={setCustomTemplateBody} multiline maxLength={20_000} textAlignVertical="top" style={[styles.modalInput, { color: t.text, borderColor: t.border, minHeight: 110, maxHeight: 180 }]} />
                  <Text style={{ color: t.sub, fontSize: 10, textAlign: "right" }}>{customTemplateBody.length.toLocaleString()}/20,000 characters</Text>
                  <Pressable accessibilityRole="button" accessibilityState={{ disabled: !customTemplateName.trim() || !customTemplateBody.trim() }} disabled={!customTemplateName.trim() || !customTemplateBody.trim()} onPress={saveCustomTemplate} style={{ minHeight: 42, borderRadius: 9, alignItems: "center", justifyContent: "center", backgroundColor: t.accent, opacity: !customTemplateName.trim() || !customTemplateBody.trim() ? 0.45 : 1 }}>
                    <Text style={{ color: t.accentText, fontWeight: "700" }}>Save custom template</Text>
                  </Pressable>
                </View>
              )}
            </View>
          </Pressable>
        </Pressable>
      </Modal>
      {/* rename folder modal */}
      <Modal visible={renameModal !== null} transparent animationType={reduceMotion ? "none" : "fade"} onRequestClose={() => setRenameModal(null)}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close rename folder dialog" style={styles.modalBg} onPress={() => setRenameModal(null)}>
          <Pressable
            accessible={false}
            accessibilityViewIsModal
            style={[styles.modalCard, { backgroundColor: t.card, borderColor: t.border }]}
            onPress={(e) => e.stopPropagation()}
          >
            <Text accessibilityRole="header" style={{ color: t.text, fontSize: 16, fontWeight: "600", marginBottom: 10 }}>Rename Folder</Text>
            <TextInput
              accessibilityLabel="Folder name"
              style={[styles.modalInput, { color: t.text, borderColor: t.border }]}
              value={renameValue}
              onChangeText={setRenameValue}
              autoFocus
            />
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 10, marginTop: 14 }}>
              <Pressable accessibilityRole="button" accessibilityLabel="Cancel renaming folder" onPress={() => setRenameModal(null)} style={styles.modalBtn}><Text style={{ color: t.sub }}>Cancel</Text></Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Save folder name"
                accessibilityState={{ disabled: !renameValue.trim() }}
                disabled={!renameValue.trim()}
                onPress={() => {
                  const nn = renameValue.trim();
                  if (nn && renameModal) {
                    if (!store.renameFolder(renameModal, nn)) { snack.show("A folder with that name already exists"); warn(); }
                    else if (folder === renameModal) setFolder(nn);
                  }
                  setRenameModal(null);
                }}
                style={[styles.modalBtn, { opacity: renameValue.trim() ? 1 : 0.4 }]}
              ><Text style={{ color: t.accent, fontWeight: "600" }}>Save</Text></Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {!selectMode && (
        <PressableScale
          onPress={() => {
            const n = store.createNote({ folder: folder ?? store.prefs.defaultFolder });
            success();
            router.push(`/note/${n.id}`);
          }}
          hitSlop={6}
          accessibilityLabel="New note"
          accessibilityRole="button"
          style={[styles.fab, { backgroundColor: t.accent + "18" }]}
        >
          <Text style={{ color: t.accent, fontSize: 20, fontWeight: "300", marginTop: -1 }}>+</Text>
        </PressableScale>
      )}
    </Shell>
  );


  function saveCurrentSearch() {
    const query = search.trim();
    if (!query) return;
    const descriptor = JSON.stringify([query, folder, tagFilter, archivedMode]);
    if (store.prefs.savedSearches.some((item) => JSON.stringify([item.query, item.folder, item.tag, item.archived]) === descriptor)) {
      snack.show("This search is already saved"); return;
    }
    if (store.prefs.savedSearches.length >= 30) { snack.show("You can save up to 30 searches"); return; }
    const scope = [folder && `Folder: ${folder}`, tagFilter && `Tag: ${tagFilter}`, archivedMode && "Archived"].filter(Boolean).join(" · ");
    store.setPrefs({ savedSearches: [...store.prefs.savedSearches, { id: uid(), name: (scope ? `${query} (${scope})` : query).slice(0, 120), query, folder, tag: tagFilter, archived: archivedMode }] });
    snack.show("Search saved"); success();
  }
  function applySavedSearch(id: string) {
    const saved = store.prefs.savedSearches.find((item) => item.id === id);
    if (!saved) return;
    setSearch(saved.query); setFolder(saved.folder); setTagFilter(saved.tag); setArchivedMode(saved.archived);
    setFileMode(false); setSmart(null); setSelectMode(false); setSelected(new Set());
  }
  function toggleSelect(id: string) {
    setSelected((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }
  function finishBulk(count: number) {
    snack.show(`${count} note(s) updated`); success();
    setSelectMode(false); setSelected(new Set());
  }
  function bulkAction(kind: "pin" | "trash" | "move") {
    const ids = [...selected];
    if (!ids.length) return;
    if (kind === "pin") {
      const allPinned = ids.every((id) => store.note(id)?.pinned);
      finishBulk(store.bulkUpdateNotes(ids, { pinned: !allPinned }));
      return;
    }
    if (kind === "trash") {
      const count = store.bulkUpdateNotes(ids, { deletedAt: Date.now() });
      finishBulk(count);
      return;
    }
    if (kind === "move") {
      Alert.alert("Move to folder", undefined, [
        { text: "No folder", onPress: () => finishBulk(store.bulkUpdateNotes(ids, { folder: "" })) },
        ...store.folderNames().map((f) => ({ text: f, onPress: () => finishBulk(store.bulkUpdateNotes(ids, { folder: f })) })),
        { text: "Cancel", style: "cancel" as const },
      ]);
      return;
    }
  }
  async function shareSelected() {
    const picked = store.notes.filter((note) => selected.has(note.id) && !note.locked && !note.incognito);
    if (!picked.length) { snack.show("Locked and incognito notes cannot be bulk shared"); return; }
    if (picked.length !== selected.size) snack.show("Skipped locked and incognito notes");
    const markdown = picked.map((note) => `# ${note.title || "Untitled"}\n\n${note.body}\n`).join("\n---\n\n");
    try {
      await Share.share({ message: markdown });
    } catch {
      snack.show("Couldn't share selected notes");
      warn();
    }
  }
  function bulkArchive() {
    const ids = [...selected];
    if (!ids.length) return;
    const allArchived = ids.every((id) => !!store.note(id)?.archivedAt);
    finishBulk(store.bulkUpdateNotes(ids, { archivedAt: allArchived ? null : Date.now() }));
  }
  function bulkSetColor() {
    const ids = [...selected];
    if (!ids.length) return;
    Alert.alert("Note color", undefined, [
      { text: "None", onPress: () => finishBulk(store.bulkUpdateNotes(ids, { color: "" })) },
      ...NOTE_COLOR_KEYS.filter((key) => key !== "dark").map((key) => ({ text: key, onPress: () => finishBulk(store.bulkUpdateNotes(ids, { color: key })) })),
      { text: "Cancel", style: "cancel" as const },
    ]);
  }
  function bulkAddTag() {
    const ids = [...selected];
    if (!ids.length) return;
    const tags = [...new Set(store.activeNotes().filter((note) => !isPrivateNote(note)).flatMap((note) => note.tags))].sort();
    if (!tags.length) { snack.show("Create a tag on a note first"); return; }
    Alert.alert("Add tag", undefined, [
      ...tags.map((tag) => ({ text: tag, onPress: () => finishBulk(store.bulkAddTag(ids, tag)) })),
      { text: "Cancel", style: "cancel" as const },
    ]);
  }
  function bulkRemoveTag() {
    const ids = [...selected];
    if (!ids.length) return;
    const tags = [...new Set(ids.flatMap((id) => store.note(id)?.tags ?? []))].sort();
    if (!tags.length) { snack.show("Selected notes have no tags"); return; }
    Alert.alert("Remove tag", undefined, [
      ...tags.map((tag) => ({ text: tag, onPress: () => finishBulk(store.bulkRemoveTag(ids, tag)) })),
      { text: "Cancel", style: "cancel" as const },
    ]);
  }

  function noteActions(note: Note) {
    setActionStep("main"); setActionNote(note);
  }
}

/** Recursive drawer node — renders folder + nested children to any depth. */
function FolderDrawerNode({ node, depth, folder, collapsed, setCollapsed, countFor, folderColorOf, folderActions, onSelect, t }: any) {
  const hasKids = node.children.length > 0;
  const isCollapsed = collapsed.has(node.name);
  return (
    <>
      <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: depth * 18 }}>
        {hasKids ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${isCollapsed ? "Expand" : "Collapse"} folder ${node.name}`}
            accessibilityState={{ expanded: !isCollapsed }}
            onPress={() => setCollapsed((prev: Set<string>) => { const n = new Set(prev); if (n.has(node.name)) n.delete(node.name); else n.add(node.name); return n; })}
            hitSlop={8}
            style={{ paddingHorizontal: 4 }}
          >
            <Ionicons name={isCollapsed ? "chevron-forward" : "chevron-down"} size={14} color={t.sub} />
          </Pressable>
        ) : <View style={{ width: 22 }} />}
        <View style={{ flex: 1 }}>
          <DrawerItem
            icon={node.children.length ? "folder" : "folder-open-outline"}
            label={`${node.icon ? node.icon + " " : ""}${node.name} (${countFor(node.name)})`}
            active={folder === node.name}
            onPress={() => onSelect(node.name)}
            onLongPress={() => folderActions(node.name)}
            longPressLabel={`Folder options for ${node.name}`}
            iconColor={NOTE_COLORS[folderColorOf(node.name)] ?? undefined}
          />
        </View>
      </View>
      {!isCollapsed && node.children.map((c: any) => (
        <FolderDrawerNode key={c.name} node={c} depth={depth + 1} folder={folder} collapsed={collapsed} setCollapsed={setCollapsed}
          countFor={countFor} folderColorOf={folderColorOf} folderActions={folderActions} onSelect={onSelect} t={t} />
      ))}
    </>
  );
}

function SwipeableNote({ note, query, selected, index = 0, reorderable = false, onPress, onLongPress }: { note: Note; query?: string; selected?: boolean; index?: number; reorderable?: boolean; onPress: () => void; onLongPress?: () => void }) {
  const store = useStore();
  const t = useTheme();
  const isGrid = store.prefs.viewMode === "grid";
  const titleText = displayTitle(note);
  const bodyText = displayBody(note);
  const accessibilityLabel = noteAccessibilityLabel(note);
  const onAccessibilityAction = (event: any) => {
    switch (event.nativeEvent.actionName) {
      case "togglePin": appStore.updateNote(note.id, { pinned: !note.pinned }); break;
      case "trashNote": appStore.trashNote(note.id); break;
      case "moveUp": reorderVisible(note.id, -1); break;
      case "moveDown": reorderVisible(note.id, 1); break;
      case "noteActions": onLongPress?.(); break;
    }
  };
  return (
    <FadeIn delay={Math.min(index * 40, 320)} distance={8}>
      <View style={selected ? { borderWidth: 1, borderColor: t.accent + "99", borderRadius: 14, overflow: "hidden" } : undefined}>
        {isGrid ? (
          <NoteCard note={note} titleText={titleText} bodyText={bodyText} accessibilityLabel={accessibilityLabel}
            query={query} selected={selected} onPress={onPress} onLongPress={onLongPress} />
        ) : (
          <NoteRow note={note} titleText={titleText} bodyText={bodyText} accessibilityLabel={accessibilityLabel}
            query={query} selected={selected} onPress={onPress} onLongPress={onLongPress}
            reorderable={reorderable} dragHandle={reorderable ? <DragHandle noteId={note.id} /> : null}
            onAccessibilityAction={onAccessibilityAction} />
        )}
        {selected && (
          <>
            <View pointerEvents="none" style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: t.accent + "10" }} />
            <View pointerEvents="none" style={{ position: "absolute", top: 8, right: 8, width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: t.card, backgroundColor: t.accent, alignItems: "center", justifyContent: "center" }}>
              <Ionicons name="checkmark" size={14} color={t.accentText} />
            </View>
          </>
        )}
      </View>
    </FadeIn>
  );
}

async function duplicateNoteWithAssets(src: Note): Promise<boolean> {
  if (src.locked) return false;
  const copied: string[] = [];
  try {
    const dir = `${FileSystem.documentDirectory}dup/`;
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
    const copyAsset = async (p: string, name: string) => {
      if (!p || !(p.startsWith("file") || p.startsWith("content") || p.startsWith("/"))) throw new Error("Unsupported attachment");
      const dest = `${dir}${uid()}_${name.replace(/[^\w.-]/g, "_")}`;
      await FileSystem.copyAsync({ from: p, to: dest });
      copied.push(dest);
      return dest;
    };
    const images: string[] = [];
    for (const im of src.images ?? []) {
      if (typeof im !== "string") continue;
      images.push(im.startsWith("data:image") ? im : await copyAsset(im, im.split("/").pop() ?? "img.jpg"));
    }
    const files = [...(src.files ?? [])];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      files[i] = { ...f, id: uid(), path: await copyAsset(f.path, f.name || "file") };
    }
    let filePath = src.filePath;
    if (filePath && ![...images, ...files.map((f) => f.path)].includes(filePath)) {
      filePath = await copyAsset(filePath, src.fileName || "file");
    }
    appStore.createNote({ title: (src.title || "Untitled") + " copy", body: src.body, folder: src.folder, tags: src.tags, color: src.color, ...duplicateNotePrivacy(src), images, files, fileName: src.fileName, filePath, fileKind: src.fileKind });
    return true;
  } catch {
    await Promise.all(copied.map((p) => FileSystem.deleteAsync(p, { idempotent: true }).catch(() => {})));
    return false;
  }
}

const ROW_H = 72;
/** Move a note by N positions in the currently displayed (query-ordered) list. */
function reorderVisible(noteId: string, deltaRows: number) {
  const vis = appStore.query({});
  const i = vis.findIndex((n) => n.id === noteId);
  if (i < 0) return;
  const j = Math.max(0, Math.min(vis.length - 1, i + deltaRows));
  if (j === i) return;
  const ti = appStore.notes.findIndex((n) => n.id === vis[j].id);
  if (ti >= 0) appStore.moveNoteTo(noteId, ti);
}
function SearchGlyph({ color, size }: { color: string; size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <Path
        d="M43.5 23.96c-10.963 2.334-15.395 14.903-24.662 14.646S4.5 32.137 4.5 24.212S11.1 9.411 18.833 9.39c4.835-.012 8.135 1.763 11.444 5.192"
        fill="none"
        stroke={color}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
      />
    </Svg>
  );
}

function DragHandle({ noteId }: { noteId: string }) {
  const [dy, setDy] = useState(0);
  const [pan] = useState(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderMove: (_e, g) => setDy(g.dy),
    onPanResponderRelease: (_e, g) => {
      const delta = Math.round(g.dy / ROW_H);
      setDy(0);
      if (delta !== 0) reorderVisible(noteId, delta);
    },
    onPanResponderTerminate: () => setDy(0),
  }));
  return (
    <View
      {...pan.panHandlers}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={{ justifyContent: "center", paddingHorizontal: 4, transform: [{ translateY: dy }] }}
    >
      <Ionicons name="reorder-three" size={18} color="#94A3B8" />
    </View>
  );
}

const styles = StyleSheet.create({
  hbtn: { padding: 8 },
  fab: {
    position: "absolute", right: 28, bottom: 24, width: 37, height: 37, borderRadius: 18.5,
    alignItems: "center", justifyContent: "center", overflow: "hidden",
    zIndex: 5,
  },
  menuPanel: { borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, minWidth: 200, paddingVertical: 4, elevation: 12 },
  menuItem: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 11 },
  search: { paddingHorizontal: 16, paddingVertical: 10, fontSize: 15, borderBottomWidth: StyleSheet.hairlineWidth },
  grid: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 96, gap: 10 },
  sectionHeader: { fontSize: 12, fontWeight: "700", letterSpacing: 0.8, textTransform: "uppercase", marginTop: 8, marginBottom: 2, marginLeft: 4 },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10 },
  emptyText: { fontSize: 14 },
  modalBg: { flex: 1, backgroundColor: "rgba(0,0,0,0.4)", alignItems: "center", justifyContent: "center", padding: 24 },
  modalCard: { width: "100%", borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, padding: 18 },
  modalInput: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 },
  modalBtn: { paddingVertical: 8, paddingHorizontal: 14 },
  chip: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5 },
  tplRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth },
});
