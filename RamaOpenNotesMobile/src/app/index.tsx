import React, { useEffect, useMemo, useRef, useState } from "react";
import { View, Text, TextInput, FlatList, Pressable, StyleSheet, Alert, Modal, Animated, Image, ActivityIndicator, Share, ScrollView, PanResponder } from "react-native";
import { router } from "expo-router";
import ReanimatedSwipeable from "react-native-gesture-handler/ReanimatedSwipeable";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { useStore } from "../lib/useStore";
import { store as appStore } from "../lib/store";
import { useTheme } from "../lib/hooks";
import { NOTE_COLORS, NOTE_COLOR_KEYS } from "../lib/noteColors";
import { renderInline } from "../components/MarkdownText";
import { importFiles, kindOf, KIND_ICONS, isTextKind, isImageKind, saveImageToDisk, downscaleImageUri, saveImageUriToDisk } from "../lib/fileNotes";
import { Note } from "../lib/types";
import { Shell, DrawerSection, DrawerItem } from "../components/shell/Shell";
import { useSnackbar } from "../components/Snackbar";
import { PressableScale, FadeIn, PopIn } from "../components/Animated";
import { EdgeFadeOverlay } from "../components/EdgeFade";
import { useShareIntent } from "expo-share-intent";
import { JOURNAL_FOLDER, promptOfDay, journalEntryFor, onThisDay, JOURNAL_CARD_BODY } from "../lib/journal";
import { expandTemplate } from "../lib/template";
import { STRINGS } from "../lib/strings";
import { success, warn } from "../lib/haptics";

function displayTitle(n: Note): string {
  if (n.locked) return "Locked note";
  if (n.title.trim()) return n.title;
  const first = n.body.split("\n").map((l) => l.replace(/^[#>*\-\[\]\s]+/, "").trim()).find(Boolean);
  return first ? first.slice(0, 60) : "Untitled";
}
function displayBody(n: Note): string {
  return n.locked ? "" : n.body;
}

const TEMPLATES: { name: string; icon: string; title: string; body: string }[] = [
  { name: "Blank", icon: "document-outline", title: "", body: "" },
  { name: "Meeting Notes", icon: "people-outline", title: "Meeting — ", body: "## Agenda\n- \n\n## Notes\n- \n\n## Action Items\n- [ ] \n" },
  { name: "Journal", icon: "journal-outline", title: "Journal — ", body: "## Today\n\nHow did today go?\n\n## Tomorrow\n- \n" },
  { name: "Todo List", icon: "checkbox-outline", title: "Todos", body: "- [ ] \n- [ ] \n- [ ] \n" },
  { name: "Reading Notes", icon: "book-outline", title: "Reading — ", body: "## Summary\n\n## Key Ideas\n- \n\n## Quotes\n> \n" },
  { name: "Voice Memo", icon: "mic-outline", title: "Voice memo — ", body: "" },
];

function needsLightText(hex: string): boolean {
  const h = (NOTE_COLORS[hex] ?? "").replace("#", "");
  if (h.length !== 6) return false;
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) < 140;
}

export default function HomeScreen() {
  const store = useStore();
  const t = useTheme();
  const snack = useSnackbar();
  // whole-list squash: compresses subtly with scroll speed, springs back on release
  const [squash] = useState(() => new Animated.Value(1));
  const squashX = squash.interpolate({ inputRange: [0.975, 1], outputRange: [1.012, 1] });
  const lastSY = useRef(0);
  const onListScroll = (e: any) => {
    const y = e.nativeEvent.contentOffset.y;
    const dy = Math.abs(y - lastSY.current);
    lastSY.current = y;
    squash.setValue(Math.max(0.975, 1 - Math.min(dy * 0.006, 0.025)));
  };
  const bounceBack = () => Animated.spring(squash, { toValue: 1, speed: 12, bounciness: 10, useNativeDriver: true }).start();
  const [folder, setFolder] = useState<string | null>(null);
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [fileMode, setFileMode] = useState(false);
  const [archivedMode, setArchivedMode] = useState(false);
  const [renameTag, setRenameTag] = useState<string | null>(null);
  const [renameVal, setRenameVal] = useState("");
  const [smart, setSmart] = useState<((n: Note) => boolean) | null>(null);
  const [drawerClose, setDrawerClose] = useState(0);
  const [recentOpen, setRecentOpen] = useState(true);
  const closeDrawer = () => setDrawerClose((c) => c + 1);

  // share-sheet intake: shared text → note, shared files → file-notes
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntent();
  useEffect(() => {
    if (!hasShareIntent || !shareIntent) return;
    (async () => {
      try {
        const files = shareIntent.files ?? [];
        if (files.length) {
          const imported = await importFiles(files.map((f: any) => ({ uri: f.path ?? f.uri, name: f.fileName ?? f.name })));
          for (const f of imported) {
            store.createNote({ title: f.name.replace(/\.[^.]+$/, ""), body: isTextKind(f.kind) ? f.body : "", fileName: f.name, filePath: f.path, fileKind: f.kind, folder: folder ?? store.prefs.defaultFolder });
          }
          snack.show(`Imported ${imported.length} shared file${imported.length === 1 ? "" : "s"}`); success();
        } else if (shareIntent.text?.trim()) {
          const lines = shareIntent.text.trim().split("\n");
          store.createNote({ title: lines[0].slice(0, 60) || "Shared note", body: lines.slice(1).join("\n"), folder: (store.prefs as any).shareToJournal ? JOURNAL_FOLDER : (folder ?? store.prefs.defaultFolder) });
          snack.show("Shared text saved as note"); success();
        }
      } catch {}
      resetShareIntent();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasShareIntent]);
  const [search, setSearch] = useState("");
  const [showSearch, setShowSearch] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importSheet, setImportSheet] = useState(false);
  const [actionNote, setActionNote] = useState<Note | null>(null);
  const [actionStep, setActionStep] = useState<"main" | "folder">("main");
  const [folderModal, setFolderModal] = useState(false);
  const [folderName, setFolderName] = useState("");
  const [folderParent, setFolderParent] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [templateModal, setTemplateModal] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [switcherQ, setSwitcherQ] = useState("");
  const [renameModal, setRenameModal] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  const notes = useMemo(
    () => {
      const q = archivedMode ? store.archivedNotes().filter((n) => (!folder || n.folder === folder) && (!tagFilter || n.tags.includes(tagFilter)) && (!search || (n.title + " " + n.body).toLowerCase().includes(search.toLowerCase()))) : store.query({ folder: folder ?? undefined, search, tag: tagFilter ?? undefined });
      const base = fileMode ? q.filter((n) => !!n.fileName) : q;
      return smart ? base.filter(smart) : base;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- store.rev is the change signal; store.notes mutates in place
    [store, store.rev, folder, search, tagFilter, fileMode, smart, archivedMode]
  );
  // group list-mode notes into date buckets
  const listData = useMemo(() => {
    if (store.prefs.viewMode !== "list") return [] as ({ type: "header"; label: string } | { type: "note"; note: Note })[];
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
  const folderTree = store.folderTree();
  const allTags = [...new Set(store.activeNotes().flatMap((n) => n.tags))].sort();
  const trashCount = store.notes.filter((n) => n.deletedAt !== null).length;
  const folderColorOf = (name: string) => store.folders.find((f) => f.name === name)?.color ?? "";

  const countFor = (f: string | null) => {
    if (f === null) return store.activeNotes().length;
    const names = store.folderFamily(f);
    return store.activeNotes().filter((n) => names.has(n.folder)).length;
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
      } catch { snack.show("Import failed — not a valid backup"); warn(); }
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

  const drawer = (
    <>
      <DrawerSection title="FOLDERS">
        <DrawerItem icon="albums-outline" label={`All Notes (${countFor(null)})`} active={folder === null} onPress={() => { setFolder(null); setFileMode(false); closeDrawer(); }} />
        {folderTree.map((f) => (
          <FolderDrawerNode key={f.name} node={f as any} depth={0} folder={folder} collapsed={collapsed} setCollapsed={setCollapsed}
            countFor={countFor} folderColorOf={folderColorOf} folderActions={folderActions}
            onSelect={(name: string) => { setFolder(name); setFileMode(false); closeDrawer(); }} t={t} />
        ))}
        <DrawerItem icon="add-circle-outline" label={STRINGS.newFolder} onPress={() => { setFolderModal(true); closeDrawer(); }} />
      </DrawerSection>
      <DrawerSection title="SMART">
        {([["pin", "Pinned", (n: Note) => n.pinned], ["musical-notes", "With audio", (n: Note) => n.files.some((f) => /\.(m4a|mp3|wav|aac|ogg)$/i.test(f.path))], ["image", "With photos", (n: Note) => n.images.length > 0], ["time", "Stale 30d", (n: Note) => Date.now() - n.updatedAt > 30 * 86400_000]] as const).map(([icon, label, pred]) => (
          <DrawerItem key={label} icon={icon as any} label={label} onPress={() => { setSmart(pred as any); setFolder(null); setTagFilter(null); setFileMode(false); closeDrawer(); }} />
        ))}
      </DrawerSection>
      <DrawerItem icon="git-network-outline" label="Graph" onPress={() => { setSwitcherOpen(false); router.push("/graph"); closeDrawer(); }} />
      <DrawerItem icon="checkbox-outline" label={`Tasks (${store.activeNotes().reduce((a,n)=>a+n.body.split("\n").filter(l=>/^[-*+]\s+\[ \]/.test(l.trim())).length,0)})`} onPress={() => { setSwitcherOpen(false); router.push("/tasks"); closeDrawer(); }} />
      <DrawerItem icon="archive-outline" label={`Archived (${store.archivedNotes().length})`} active={archivedMode}
        onPress={() => { setArchivedMode((v) => !v); setFolder(null); setTagFilter(null); setFileMode(false); setSmart(null); closeDrawer(); }} />
      <DrawerItem icon="copy-outline" label="Possible duplicates" onPress={() => { setSwitcherOpen(false); router.push("/dupes"); closeDrawer(); }} />
      <DrawerItem icon="flash-outline" label={STRINGS.quickSwitch} onPress={() => { setSwitcherOpen(true); setSwitcherQ(""); closeDrawer(); }} />
      <DrawerSection title="FILES">
        <DrawerItem icon="attach" label={`File Notes (${store.notes.filter((n) => !!n.fileName).length})`} active={fileMode}
          onPress={() => { setFileMode((v) => !v); setFolder(null); setTagFilter(null); closeDrawer(); }} />
      </DrawerSection>
      {allTags.length > 0 && (
      <DrawerSection title="TAGS">
          {allTags.map((tag) => {
            const cnt = store.activeNotes().filter((n) => n.tags.some((tg) => tg === tag || tg.startsWith(tag + "/"))).length;
            return (
              <DrawerItem key={tag} icon="pricetag-outline" label={`${tag} (${cnt})`} active={tagFilter === tag}
                onPress={() => { setTagFilter(tagFilter === tag ? null : tag); setFileMode(false); closeDrawer(); }}
                onLongPress={() => { setRenameTag(tag); setRenameVal(tag); closeDrawer(); }} />
            );
          })}
        </DrawerSection>
      )}
      <DrawerSection title="JOURNAL">
        <DrawerItem icon="mic-circle-outline" label="Voice Journal" onPress={() => {
          const n = store.createNote({ folder: JOURNAL_FOLDER, title: `Journal — ${new Date().toLocaleDateString()}`, body: JOURNAL_CARD_BODY });
          closeDrawer(); router.push(`/note/${n.id}?record=1`);
        }} />
        <DrawerItem icon="journal-outline" label="Today's Entry" onPress={() => {
          const existing = journalEntryFor(store.notes);
          if (existing) { closeDrawer(); router.push(`/note/${existing.id}`); return; }
          const n = store.createNote({ folder: JOURNAL_FOLDER, title: new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }), body: `## ${promptOfDay()}\n\n${JOURNAL_CARD_BODY}` });
          closeDrawer(); router.push(`/note/${n.id}`);
        }} />
      </DrawerSection>
      <DrawerSection title="CREATE">
        <DrawerItem icon="create-outline" label="New Note" onPress={() => { setTemplateModal(true); closeDrawer(); }} />
        <DrawerItem icon="clipboard-outline" label="Paste as Note" onPress={async () => {
          const text = await Clipboard.getStringAsync();
          if (!text?.trim()) { snack.show("Clipboard is empty"); return; }
          const lines = text.trim().split("\n");
          const title = lines[0].slice(0, 60);
          const body = lines.length > 1 ? lines.slice(1).join("\n") : "";
          const n = store.createNote({ folder: folder ?? store.prefs.defaultFolder, title, body });
          success(); snack.show("Note created from clipboard");
          router.push(`/note/${n.id}`);
        }} />
      </DrawerSection>
      <DrawerSection title="SORT">
        <View style={{ flexDirection: "row", gap: 6, paddingHorizontal: 12, paddingBottom: 8 }}>
          {(["updated", "created", "title", "folder", "manual"] as const).map((o) => (
            <Pressable key={o} onPress={() => store.setPrefs({ sortBy: o })}
              style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12, backgroundColor: store.prefs.sortBy === o ? t.accent + "33" : "transparent", borderWidth: 1, borderColor: store.prefs.sortBy === o ? t.accent : t.border }}>
              <Text style={{ color: store.prefs.sortBy === o ? t.accent : t.sub, fontSize: 11 }}>{o}</Text>
            </Pressable>
          ))}
          <Pressable onPress={() => store.setPrefs({ sortAsc: !store.prefs.sortAsc })}
            style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12, backgroundColor: "transparent", borderWidth: 1, borderColor: t.border }}>
            <Ionicons name={store.prefs.sortAsc ? "arrow-up" : "arrow-down"} size={12} color={t.sub} />
          </Pressable>
        </View>
      </DrawerSection>
    </>
  );


  return (
    <Shell
      title={smart ? "Smart filter" : fileMode ? "File Notes" : archivedMode ? "Archived" : tagFilter ? `#${tagFilter}` : folder ?? "Rama Notes"}
      closeSignal={drawerClose}
      drawer={drawer}
      drawerFooter={
        <DrawerSection title="">
          <DrawerItem icon="trash-outline" label={`Trash${trashCount ? ` (${trashCount})` : ""}`} onPress={() => router.push("/trash")} />
          <DrawerItem icon="settings-outline" label="Settings" onPress={() => router.push("/settings")} />
        </DrawerSection>
      }
      right={
        <Pressable onPress={() => setMenuOpen((v) => !v)} hitSlop={8} style={styles.hbtn}>
          <Ionicons name="ellipsis-vertical" size={20} color={menuOpen ? t.accent : t.text} />
        </Pressable>
      }
    >
      {/* eslint-disable-next-line react-hooks/purity */}
      {store.prefs.lastExportAt > 0 && Date.now() - store.prefs.lastExportAt > 7 * 86400_000 && (
        <Pressable onPress={() => router.push("/settings")} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: t.accent + "18", borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }}>
          <Ionicons name="cloud-upload-outline" size={15} color={t.accent} />
          <Text style={{ color: t.accent, fontSize: 12, flex: 1 }}>No backup in over a week — export your notes</Text>
        </Pressable>
      )}
      {selectMode && (
        <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 8, gap: 10, backgroundColor: t.card, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }}>
          <Pressable onPress={() => setSelected(new Set(notes.map((n) => n.id)))} hitSlop={6}>
            <Text style={{ color: t.accent, fontSize: 13, fontWeight: "600" }}>All</Text>
          </Pressable>
          <Text style={{ color: t.sub, fontSize: 13, flex: 1 }}>{selected.size} selected</Text>
          <Pressable onPress={() => bulkAction("pin")} hitSlop={6} style={{ padding: 6 }}><Ionicons name="pin" size={18} color={t.text} /></Pressable>
          <Pressable onPress={() => bulkAction("trash")} hitSlop={6} style={{ padding: 6 }}><Ionicons name="trash-outline" size={18} color={t.danger} /></Pressable>
          <Pressable onPress={() => bulkAction("move")} hitSlop={6} style={{ padding: 6 }}><Ionicons name="folder-outline" size={18} color={t.text} /></Pressable>
          <Pressable onPress={async () => {
            const picked = store.notes.filter((n) => selected.has(n.id));
            const md = picked.map((n) => `# ${n.title || "Untitled"}\n\n${n.body}\n`).join("\n---\n\n");
            try { await Share.share({ message: md }); } catch {}
          }} hitSlop={6} style={{ padding: 6 }}><Ionicons name="share-outline" size={18} color={t.accent} /></Pressable>
        </View>
      )}
      {showSearch && (
        <TextInput
          style={[styles.search, { color: t.text, borderBottomColor: t.border }]}
          placeholder="Search notes, tags, folders…"
          placeholderTextColor={t.sub}
          value={search}
          onChangeText={setSearch}
          autoFocus
        />
      )}
      {!search && !folder && !tagFilter && !fileMode && !selectMode && onThisDay(store.notes).length > 0 && (
        <Pressable onPress={() => { const n = onThisDay(store.notes)[0]; router.push(`/note/${n.id}`); }}
          style={{ flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: 14, marginTop: 8, padding: 10, borderRadius: 10, backgroundColor: t.accent + "14", borderWidth: StyleSheet.hairlineWidth, borderColor: t.accent + "44" }}>
          <Ionicons name="time-outline" size={15} color={t.accent} />
          <Text style={{ color: t.accent, fontSize: 12, flex: 1 }} numberOfLines={1}>
            On this day ({new Date(onThisDay(store.notes)[0].createdAt).getFullYear()}): {displayTitle(onThisDay(store.notes)[0])}
          </Text>
        </Pressable>
      )}
      {!search && !folder && !tagFilter && !fileMode && !selectMode && (
        <View>
          <Pressable onPress={() => setRecentOpen((v) => !v)} style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 14, paddingTop: 10, paddingBottom: 4 }}>
            <Text style={{ color: t.sub, fontSize: 11, fontWeight: "700", letterSpacing: 0.8, textTransform: "uppercase", flex: 1 }}>Recently edited</Text>
            <Ionicons name={recentOpen ? "chevron-down" : "chevron-up"} size={14} color={t.sub} />
          </Pressable>
          {recentOpen && <FlatList
            horizontal
            data={notes.slice(0, 6)}
            keyExtractor={(n) => "r" + n.id}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 14, gap: 8 }}
            renderItem={({ item }) => (
              <Pressable onPress={() => router.push(`/note/${item.id}`)}
                style={{ width: 150, minHeight: 100, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, backgroundColor: t.card, padding: 10, justifyContent: "center" }}>
                <Text style={{ color: t.text, fontSize: 13, fontWeight: "600", fontFamily: "RamaDefault" }} numberOfLines={1}>{displayTitle(item)}</Text>
                <Text style={{ color: t.sub, fontSize: 11, marginTop: 3, fontFamily: "RamaDefault" }} numberOfLines={2}>{item.body}</Text>
              </Pressable>
            )}
          />}
        </View>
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
              <Pressable onPress={() => setTemplateModal(true)} style={{ paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20, backgroundColor: t.accent }}>
                <Text style={{ color: "#fff", fontWeight: "600", fontSize: 13 }}>New Note</Text>
              </Pressable>
              <Pressable onPress={async () => {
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
                    <SwipeableNote note={n} query={search} onPress={() => router.push(`/note/${n.id}`)} onLongPress={() => noteActions(n)} />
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
              <SwipeableNote index={index} note={item.note} query={search} selected={selectMode && selected.has(item.note.id)}
                onPress={() => selectMode ? toggleSelect(item.note.id) : router.push(`/note/${item.note.id}`)}
                onLongPress={() => selectMode ? toggleSelect(item.note.id) : noteActions(item.note)} />
            )}
          />
      )}
      <EdgeFadeOverlay edges={["top", "bottom"]} />
      </Animated.View>

      {/* header options menu — right-side popup */}
      <Modal visible={menuOpen} transparent animationType="fade" onRequestClose={() => setMenuOpen(false)}>
        <View style={{ flex: 1 }}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setMenuOpen(false)} />
          <View style={{ position: "absolute", top: 104, right: 8 }}>
            <PopIn>
            <View style={[styles.menuPanel, { backgroundColor: t.card, borderColor: t.border }]}>
              {([
                { icon: selectMode ? "close" : "checkbox-outline", label: selectMode ? "Exit select" : "Select", accent: selectMode, onPress: () => { setSelectMode((v) => !v); setSelected(new Set()); } },
                { icon: store.prefs.viewMode === "grid" ? "list" : "grid", label: store.prefs.viewMode === "grid" ? "List view" : "Grid view", onPress: () => store.setPrefs({ viewMode: store.prefs.viewMode === "grid" ? "list" : "grid" }) },
                { icon: showSearch ? "close" : "search", label: showSearch ? "Hide search" : "Search", accent: showSearch, onPress: () => setShowSearch((v) => !v) },
                { icon: "create-outline", label: "New Note", accent: true, onPress: () => setTemplateModal(true) },
                { icon: "download-outline", label: "Import notes…", onPress: () => setImportSheet(true) },
              ]).map((m: any) => (
                <PressableScale key={m.label} onPress={() => { setMenuOpen(false); m.onPress(); }} style={styles.menuItem}>
                  <Ionicons name={m.icon as any} size={17} color={m.accent ? t.accent : t.text} />
                  <Text style={{ color: m.accent ? t.accent : t.text, fontSize: 14, flex: 1 }}>{m.label}</Text>
                </PressableScale>
              ))}
            </View>
            </PopIn>
          </View>
        </View>
      </Modal>

      {/* note long-press actions — themed sheet */}
      <Modal visible={actionNote !== null} transparent animationType="fade" onRequestClose={() => setActionNote(null)}>
        <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "center", padding: 32 }} onPress={() => setActionNote(null)}>
          <Pressable style={{ backgroundColor: t.card, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, padding: 8 }} onPress={(e) => e.stopPropagation()}>
            <Text style={{ color: t.sub, fontSize: 11, fontWeight: "700", letterSpacing: 1, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 4 }}>
              {actionStep === "folder" ? "MOVE TO FOLDER" : (actionNote?.title || "UNTITLED").toUpperCase()}
            </Text>
            {actionStep === "main" ? (<>
              {store.prefs.sortBy === "manual" && [
                { icon: "arrow-up", label: "Move up", fn: () => store.moveNote(actionNote!.id, -1) },
                { icon: "arrow-down", label: "Move down", fn: () => store.moveNote(actionNote!.id, 1) },
              ].map((a: any) => (
                <PressableScale key={a.label} onPress={() => { setActionNote(null); a.fn(); }} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 12, borderRadius: 10 }}>
                  <Ionicons name={a.icon as any} size={18} color={t.text} />
                  <Text style={{ color: t.text, fontSize: 15, flex: 1 }}>{a.label}</Text>
                </PressableScale>
              ))}
              {([
                { icon: actionNote?.pinned ? "pin" : "pin-outline", label: actionNote?.pinned ? "Unpin" : "Pin", fn: () => store.updateNote(actionNote!.id, { pinned: !actionNote!.pinned }) },
                { icon: "copy-outline", label: "Duplicate", fn: () => store.createNote({ title: (actionNote!.title || "Untitled") + " copy", body: actionNote!.body, folder: actionNote!.folder, tags: actionNote!.tags, color: actionNote!.color }) },
                { icon: "folder-outline", label: "Move to Folder", fn: () => setActionStep("folder") },
                { icon: "trash-outline", label: "Move to Trash", danger: true, fn: () => store.trashNote(actionNote!.id) },
              ]).map((a: any) => (
                <PressableScale key={a.label} onPress={() => { setActionNote(null); a.fn(); }} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 12, borderRadius: 10 }}>
                  <Ionicons name={a.icon as any} size={18} color={a.danger ? t.danger : t.text} />
                  <Text style={{ color: a.danger ? t.danger : t.text, fontSize: 15, flex: 1 }}>{a.label}</Text>
                </PressableScale>
              ))}
            </>) : (<>
              {["", ...store.folderNames()].map((f) => (
                <PressableScale key={f || "none"} onPress={() => { store.updateNote(actionNote!.id, { folder: f }); setActionNote(null); }} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 11, borderRadius: 10 }}>
                  <Ionicons name="folder-outline" size={16} color={t.sub} />
                  <Text style={{ color: f === actionNote?.folder ? t.accent : t.text, fontSize: 14, flex: 1 }}>{f || "No folder"}</Text>
                  {f === actionNote?.folder && <Ionicons name="checkmark" size={15} color={t.accent} />}
                </PressableScale>
              ))}
              <PressableScale onPress={() => setActionStep("main")} style={{ paddingHorizontal: 12, paddingVertical: 10 }}>
                <Text style={{ color: t.sub, fontSize: 13 }}>← Back</Text>
              </PressableScale>
            </>)}
          </Pressable>
        </Pressable>
      </Modal>

      {/* import format sheet */}
      <Modal visible={importSheet} transparent animationType="fade" onRequestClose={() => setImportSheet(false)}>
        <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "flex-end" }} onPress={() => setImportSheet(false)}>
          <Pressable style={{ backgroundColor: t.bg, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 32 }} onPress={(e) => e.stopPropagation()}>
            <Text style={{ color: t.sub, fontSize: 11, fontWeight: "700", letterSpacing: 1, marginBottom: 12 }}>IMPORT AS</Text>
            {([
              ["images-outline", "Photos (up to 30 per note)", "photos"],
              ["musical-notes-outline", "Audio files", "audio"],
              ["document-text-outline", "Documents (.doc .pages .pdf .txt .md)", "docs"],
              ["code-slash-outline", "Files (any type — code, data, misc)", "text"],
              ["cloud-download-outline", "Backup (.json)", "json"],
            ] as const).map(([icon, label, kind]) => (
              <PressableScale key={kind} onPress={() => { setImportSheet(false); importNotes(kind as any); }} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 13 }}>
                <Ionicons name={icon as any} size={20} color={t.accent} />
                <Text style={{ color: t.text, fontSize: 15, flex: 1 }}>{label}</Text>
                <Ionicons name="chevron-forward" size={16} color={t.sub} />
              </PressableScale>
            ))}
          </Pressable>
        </Pressable>
      </Modal>

      {/* import progress overlay */}
      {importing && (
        <View style={{ ...StyleSheet.absoluteFill, backgroundColor: "rgba(0,0,0,0.35)", alignItems: "center", justifyContent: "center", zIndex: 50 }}>
          <View style={{ backgroundColor: t.card, borderRadius: 16, padding: 24, alignItems: "center", gap: 10, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border }}>
            <ActivityIndicator color={t.accent} size="large" />
            <Text style={{ color: t.text, fontSize: 14, fontWeight: "600" }}>Importing files…</Text>
            <Text style={{ color: t.sub, fontSize: 12 }}>Processing and adding to your notes</Text>
          </View>
        </View>
      )}

      {/* new folder modal */}
      <Modal visible={folderModal} transparent animationType="fade" onRequestClose={() => setFolderModal(false)}>
        <Pressable style={styles.modalBg} onPress={() => setFolderModal(false)}>
          <Pressable style={[styles.modalCard, { backgroundColor: t.card, borderColor: t.border }]} onPress={(e) => e.stopPropagation()}>
            <Text style={{ color: t.text, fontSize: 16, fontWeight: "600", marginBottom: 10 }}>New Folder</Text>
            <TextInput
              style={[styles.modalInput, { color: t.text, borderColor: t.border }]}
              placeholder="Folder name"
              placeholderTextColor={t.sub}
              value={folderName}
              onChangeText={setFolderName}
              autoFocus
            />
            <Text style={{ color: t.sub, fontSize: 12, marginTop: 10, marginBottom: 4 }}>Parent folder (optional)</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              <Pressable onPress={() => setFolderParent(null)} style={[styles.chip, { borderColor: folderParent === null ? t.accent : t.border }]}>
                <Text style={{ color: folderParent === null ? t.accent : t.text, fontSize: 12 }}>None</Text>
              </Pressable>
              {store.folderNames().map((f) => (
                <Pressable key={f} onPress={() => setFolderParent(folderParent === f ? null : f)} style={[styles.chip, { borderColor: folderParent === f ? t.accent : t.border }]}>
                  <Text style={{ color: folderParent === f ? t.accent : t.text, fontSize: 12 }}>{f}</Text>
                </Pressable>
              ))}
            </View>
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 10, marginTop: 14 }}>
              <Pressable onPress={() => setFolderModal(false)} style={styles.modalBtn}>
                <Text style={{ color: t.sub }}>Cancel</Text>
              </Pressable>
              <Pressable onPress={() => {
                if (folderName.trim()) { store.addFolder(folderName.trim(), folderParent); snack.show("Folder created"); success(); setFolderName(""); setFolderParent(null); setFolderModal(false); }
              }} style={styles.modalBtn}>
                <Text style={{ color: t.accent, fontWeight: "600" }}>Create</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* quick switcher + command palette */}
      <Modal visible={switcherOpen} transparent animationType="fade" onRequestClose={() => setSwitcherOpen(false)}>
        <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "flex-start", paddingTop: 90, paddingHorizontal: 20 }} onPress={() => setSwitcherOpen(false)}>
          <Pressable style={{ backgroundColor: t.card, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, padding: 10, maxHeight: "70%" }} onPress={(e) => e.stopPropagation()}>
            <TextInput value={switcherQ} onChangeText={setSwitcherQ} placeholder="Type to find a note or run a command…" placeholderTextColor={t.sub} autoFocus
              style={{ color: t.text, fontSize: 15, paddingHorizontal: 10, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }} />
            <ScrollView keyboardShouldPersistTaps="handled">
              {/* commands */}
              {[["add-circle-outline","New note",()=>{const n=store.createNote({folder:folder??store.prefs.defaultFolder});setSwitcherOpen(false);router.push(`/note/${n.id}`);}],
                ["brush-outline","New sketch",()=>{setSwitcherOpen(false);router.push("/sketch");}],
                ["journal-outline","Open today's journal",()=>{const j=journalEntryFor(store.notes);setSwitcherOpen(false);router.push(j?`/note/${j.id}`:"/settings");}],
                ["trash-outline","Open trash",()=>{setSwitcherOpen(false);router.push("/trash");}],
                ["settings-outline","Open settings",()=>{setSwitcherOpen(false);router.push("/settings");}],
                ["contrast-outline","Toggle theme",()=>{store.setPrefs({themeId:store.prefs.themeId==="dark"?"light":store.prefs.themeId==="light"?"dark":"system"});setSwitcherOpen(false);}],
               ].filter(([, ,]) => !switcherQ || (switcherQ.length < 2)).map(([icon,label,fn]:any)=>(
                <PressableScale key={label} onPress={fn} style={{ flexDirection:"row", alignItems:"center", gap:10, paddingHorizontal:10, paddingVertical:11, borderRadius:10 }}>
                  <Ionicons name={icon} size={16} color={t.accent} /><Text style={{color:t.text,fontSize:14}}>{label}</Text>
                </PressableScale>
              ))}
              {/* notes */}
              {store.activeNotes().filter((n)=>!n.incognito && (()=>{const q=switcherQ.trim().toLowerCase();if(!q)return false;return (n.title+" "+n.body).toLowerCase().includes(q)||n.tags.some(tg=>tg.includes(q));})()).slice(0,12).map((n)=>(
                <PressableScale key={n.id} onPress={()=>{setSwitcherOpen(false);router.push(`/note/${n.id}`);}} style={{ flexDirection:"row", alignItems:"center", gap:10, paddingHorizontal:10, paddingVertical:11, borderRadius:10 }}>
                  <Ionicons name="document-text-outline" size={15} color={t.sub} />
                  <View style={{flex:1}}><Text style={{color:t.text,fontSize:14}} numberOfLines={1}>{n.title||"Untitled"}</Text>
                  <Text style={{color:t.sub,fontSize:11}} numberOfLines={1}>{n.folder||""}</Text></View>
                </PressableScale>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {/* tag rename modal */}
      <Modal visible={renameTag !== null} transparent animationType="fade" onRequestClose={() => setRenameTag(null)}>
        <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "center", padding: 40 }} onPress={() => setRenameTag(null)}>
          <Pressable style={{ backgroundColor: t.card, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, padding: 16 }} onPress={(e) => e.stopPropagation()}>
            <Text style={{ color: t.sub, fontSize: 11, fontWeight: "700", letterSpacing: 1, marginBottom: 8 }}>RENAME TAG</Text>
            <TextInput value={renameVal} onChangeText={setRenameVal} autoFocus placeholder={renameTag ?? ""} placeholderTextColor={t.sub}
              style={{ color: t.text, fontSize: 15, borderWidth: 1, borderColor: t.border, borderRadius: 10, padding: 10, marginBottom: 12 }} />
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 10 }}>
              <Pressable onPress={() => setRenameTag(null)} style={{ paddingHorizontal: 14, paddingVertical: 8 }}><Text style={{ color: t.sub }}>Cancel</Text></Pressable>
              <Pressable onPress={() => { if (renameTag && renameVal.trim()) { store.renameTag(renameTag, renameVal.trim()); if (tagFilter === renameTag) setTagFilter(renameVal.trim().toLowerCase().replace(/\s+/g, "-")); } setRenameTag(null); }}
                style={{ backgroundColor: t.accent, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8 }}><Text style={{ color: "#fff", fontWeight: "600" }}>Rename</Text></Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* template chooser */}
      <Modal visible={templateModal} transparent animationType="fade" onRequestClose={() => setTemplateModal(false)}>
        <Pressable style={styles.modalBg} onPress={() => setTemplateModal(false)}>
          <Pressable style={[styles.modalCard, { backgroundColor: t.card, borderColor: t.border }]} onPress={(e) => e.stopPropagation()}>
            <Text style={{ color: t.text, fontSize: 16, fontWeight: "600", marginBottom: 12 }}>New Note</Text>
            {[...TEMPLATES, ...store.prefs.customTemplates.map((ct) => ({ name: ct.name, icon: "star-outline", title: "", body: ct.body }))].map((tp) => (
              <PressableScale key={tp.name} onPress={() => {
                setTemplateModal(false);
                const n = store.createNote({ folder: folder ?? store.prefs.defaultFolder, title: tp.title, body: expandTemplate(tp.body) }); success();
                router.push(`/note/${n.id}${tp.name === "Voice Memo" ? "?record=1" : ""}`);
              }} style={[styles.tplRow, { borderBottomColor: t.border, flexDirection: "column", alignItems: "flex-start" }]}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8, width: "100%" }}>
                  <Ionicons name={tp.icon as any} size={18} color={t.accent} />
                  <Text style={{ color: t.text, fontSize: 15, flex: 1 }}>{tp.name}</Text>
                </View>
                {!!tp.body && <Text style={{ color: t.sub, fontSize: 12, marginTop: 4, marginLeft: 26 }} numberOfLines={2}>{tp.body}</Text>}
              </PressableScale>
            ))}
          </Pressable>
        </Pressable>
      </Modal>

      {/* rename folder modal */}
      <Modal visible={renameModal !== null} transparent animationType="fade" onRequestClose={() => setRenameModal(null)}>
        <Pressable style={styles.modalBg} onPress={() => setRenameModal(null)}>
          <Pressable style={[styles.modalCard, { backgroundColor: t.card, borderColor: t.border }]} onPress={(e) => e.stopPropagation()}>
            <Text style={{ color: t.text, fontSize: 16, fontWeight: "600", marginBottom: 10 }}>Rename Folder</Text>
            <TextInput style={[styles.modalInput, { color: t.text, borderColor: t.border }]}
              value={renameValue} onChangeText={setRenameValue} autoFocus />
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 10, marginTop: 14 }}>
              <Pressable onPress={() => setRenameModal(null)} style={styles.modalBtn}><Text style={{ color: t.sub }}>Cancel</Text></Pressable>
              <Pressable onPress={() => {
                const nn = renameValue.trim();
                if (nn && renameModal) {
                  if (!store.renameFolder(renameModal, nn)) { snack.show("A folder with that name already exists"); warn(); }
                  else if (folder === renameModal) setFolder(nn);
                }
                setRenameModal(null);
              }} style={styles.modalBtn}><Text style={{ color: t.accent, fontWeight: "600" }}>Save</Text></Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <PressableScale
        onPress={() => {
          const n = store.createNote({ folder: folder ?? store.prefs.defaultFolder });
          success();
          router.push(`/note/${n.id}`);
        }}
        hitSlop={6}
        accessibilityLabel="New note"
        accessibilityRole="button"
        style={[styles.fab, { borderColor: t.border }]}
      >
        <View style={[StyleSheet.absoluteFill, { backgroundColor: t.card, opacity: 0.72, borderRadius: 28 }]} />
        <Ionicons name="add" size={28} color={t.accent} />
      </PressableScale>
    </Shell>
  );

  function folderActions(name: string) {
    Alert.alert(name, undefined, [
      { text: "Duplicate", onPress: () => {
        const copy = name + " copy";
        store.addFolder(copy, store.folders.find((f) => f.name === name)?.parent ?? null);
        store.setFolderColor(copy, folderColorOf(name));
        snack.show("Folder duplicated");
      } },
      { text: "Set Color", onPress: () => {
        Alert.alert("Folder color", undefined, [
          { text: "None", onPress: () => store.setFolderColor(name, "") },
          ...NOTE_COLOR_KEYS.filter((k) => k !== "dark").map((k) => ({
            text: k, onPress: () => store.setFolderColor(name, k),
          })),
          { text: "Cancel", style: "cancel" as const },
        ]);
      } },
      { text: "Rename", onPress: () => { setRenameValue(name); setRenameModal(name); } },
      { text: "Set Icon", onPress: () => {
        const icons = ["", "📁", "🗂️", "💼", "🎓", "🏠", "💡", "❤️", "⭐", "🚀"];
        Alert.alert("Folder icon", undefined, [
          ...icons.map((ic) => ({ text: ic || "None", onPress: () => store.setFolderIcon(name, ic) })),
          { text: "Cancel", style: "cancel" as const },
        ]);
      } },
      { text: "Delete Folder", style: "destructive", onPress: () => {
        store.deleteFolder(name); if (folder === name) setFolder(null);
        snack.show("Folder deleted");
      } },
      { text: "Cancel", style: "cancel" },
    ]);
  }

  function toggleSelect(id: string) {
    setSelected((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }
  function bulkAction(kind: "pin" | "trash" | "move") {
    const ids = [...selected];
    if (!ids.length) return;
    if (kind === "pin") ids.forEach((id) => store.updateNote(id, { pinned: true }));
    if (kind === "trash") ids.forEach((id) => store.trashNote(id));
    if (kind === "move") {
      Alert.alert("Move to folder", undefined, [
        { text: "No folder", onPress: () => ids.forEach((id) => store.updateNote(id, { folder: "" })) },
        ...store.folderNames().map((f) => ({ text: f, onPress: () => ids.forEach((id) => store.updateNote(id, { folder: f })) })),
        { text: "Cancel", style: "cancel" as const },
      ]);
      setSelectMode(false); setSelected(new Set()); return;
    }
    snack.show(`${ids.length} note(s) updated`); success();
    setSelectMode(false); setSelected(new Set());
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
          <Pressable onPress={() => setCollapsed((prev: Set<string>) => { const n = new Set(prev); if (n.has(node.name)) n.delete(node.name); else n.add(node.name); return n; })} hitSlop={8} style={{ paddingHorizontal: 4 }}>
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

function SwipeableNote({ note, query, selected, index = 0, onPress, onLongPress }: { note: Note; query?: string; selected?: boolean; index?: number; onPress: () => void; onLongPress?: () => void }) {
  const store = useStore();
  const t = useTheme();
  const isGrid = store.prefs.viewMode === "grid";
  return (
    <FadeIn delay={Math.min(index * 40, 320)} distance={8}>
      <View style={selected ? { borderWidth: 2, borderColor: t.accent, borderRadius: 14 } : undefined}>
        {isGrid
          ? <NoteCard note={note} query={query} onPress={onPress} onLongPress={onLongPress} />
          : <NoteRow note={note} query={query} onPress={onPress} onLongPress={onLongPress} />}
      </View>
    </FadeIn>
  );
}

const NoteCard = React.memo(function NoteCard({ note, query, onPress, onLongPress }: { note: Note; query?: string; onPress: () => void; onLongPress?: () => void }) {
  const t = useTheme();
  const bg = NOTE_COLORS[note.color] ?? "transparent";
  const isDarkCard = needsLightText(note.color);
  return (
    <PressableScale
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
      style={[
        styles.card,
        {
          backgroundColor: bg === "transparent" ? t.card : bg,
          borderColor: note.color ? "transparent" : t.border,
        },
      ]}
    >
      <View style={styles.cardTop}>
        {note.pinned && <Ionicons name="pin" size={12} color={t.accent} />}
        {note.locked && <Ionicons name="lock-closed" size={11} color={t.sub} />}
        {note.remindAt != null && <Ionicons name="notifications-outline" size={11} color={isDarkCard ? "#FBBF24" : t.accent} />}
        {(note.images?.length ?? 0) > 0 && <Ionicons name="image-outline" size={11} color={isDarkCard ? "#CBD5E1" : t.sub} />}
        {(note.files?.length ?? 0) > 0 && <Ionicons name="document-attach-outline" size={11} color={isDarkCard ? "#CBD5E1" : t.sub} />}
        {!!note.folder && (
          <Text style={[styles.cardFolder, { color: isDarkCard ? "#CBD5E1" : t.sub }]} numberOfLines={1}>{note.folder}</Text>
        )}
      </View>
      <Text style={[styles.cardTitle, { color: isDarkCard ? "#F1F5F9" : t.text }]} numberOfLines={2}>
        {displayTitle(note)}
      </Text>
      {!note.fileName && (note.images?.length ?? 0) > 0 && (
        <Image source={{ uri: note.images[0] }} style={{ width: "100%", height: 90, borderRadius: 8, marginTop: 6, backgroundColor: isDarkCard ? "#0F172A" : t.sidebar }} resizeMode="cover" />
      )}
      {note.fileName ? (
        <View style={{ marginTop: 6 }}>
          {isImageKind(note.fileKind ?? kindOf(note.fileName)) && note.filePath ? (
            <Image source={{ uri: note.filePath }} style={{ width: "100%", height: 110, borderRadius: 8, backgroundColor: isDarkCard ? "#0F172A" : t.sidebar }} resizeMode="cover" />
          ) : (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: isDarkCard ? "#0F172A88" : t.sidebar, borderRadius: 8, padding: 8 }}>
              <Ionicons name={(KIND_ICONS[note.fileKind ?? kindOf(note.fileName)] ?? "attach") as any} size={18} color={isDarkCard ? "#93C5FD" : t.accent} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: isDarkCard ? "#E2E8F0" : t.text, fontSize: 12, fontWeight: "600" }} numberOfLines={1}>{note.fileName}</Text>
                <Text style={{ color: isDarkCard ? "#94A3B8" : t.sub, fontSize: 10, textTransform: "uppercase" }}>{note.fileKind || "file"}</Text>
              </View>
            </View>
          )}
          {!!note.body && (
            <Text style={[styles.cardBody, { color: isDarkCard ? "#CBD5E1" : t.sub, marginTop: 6 }]} numberOfLines={4}>
              {renderInline(note.body.slice(0, 220), "", query)}
            </Text>
          )}
        </View>
      ) : !!displayBody(note) && (
        <Text style={[styles.cardBody, { color: isDarkCard ? "#CBD5E1" : t.sub }]} numberOfLines={5}>
          {renderInline(displayBody(note).slice(0, 160), "", query)}
        </Text>
      )}
      {(note.tags?.length ?? 0) > 0 && !note.locked && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 6 }}>
          {note.tags.slice(0, 3).map((tag) => (
            <Text key={tag} style={{ color: t.accent, fontSize: 10, fontWeight: "600" }}>#{tag}</Text>
          ))}
        </View>
      )}
      <Text style={[styles.cardDate, { color: isDarkCard ? "#94A3B8" : t.sub }]}>
        {new Date(note.updatedAt).toLocaleDateString()}
      </Text>
    </PressableScale>
  );
});

const NoteRow = React.memo(function NoteRow({ note, query, onPress, onLongPress, reorderable = false, rowIndex = 0 }: { note: Note; query?: string; onPress: () => void; onLongPress?: () => void; reorderable?: boolean; rowIndex?: number }) {
  const swipeRef = React.useRef<any>(null);
  const t = useTheme();
  const bg = NOTE_COLORS[note.color] ?? "transparent";
  const isDarkCard = needsLightText(note.color);
  return (
    <ReanimatedSwipeable
      ref={swipeRef}
      renderLeftActions={() => (
        <Pressable onPress={() => { swipeRef.current?.close(); appStore.updateNote(note.id, { pinned: !note.pinned }); }}
          style={{ backgroundColor: "#3B82F6", justifyContent: "center", paddingHorizontal: 20 }}>
          <Ionicons name={note.pinned ? "pin-outline" : "pin"} size={18} color="#fff" />
        </Pressable>
      )}
      renderRightActions={() => (
        <Pressable onPress={() => { swipeRef.current?.close(); appStore.trashNote(note.id); }}
          style={{ backgroundColor: "#EF4444", justifyContent: "center", paddingHorizontal: 20 }}>
          <Ionicons name="trash-outline" size={18} color="#fff" />
        </Pressable>
      )}
      overshootLeft={false} overshootRight={false}>
    <PressableScale onPress={onPress} onLongPress={onLongPress} delayLongPress={350}
      style={[styles.rowCard, { backgroundColor: bg === "transparent" ? t.card : bg, borderColor: note.color ? "transparent" : t.border }]}>
      {reorderable && <DragHandle noteId={note.id} rowIndex={rowIndex} />}
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          {note.pinned && <Ionicons name="pin" size={11} color={t.accent} />}
          {note.locked && <Ionicons name="lock-closed" size={10} color={t.sub} />}
          {note.incognito && <Ionicons name="eye-off" size={10} color={t.sub} />}
          {note.remindAt != null && <Ionicons name="notifications-outline" size={10} color={t.accent} />}
          {(note.images?.length ?? 0) > 0 && <Ionicons name="image-outline" size={11} color={t.sub} />}
          {(note.files?.length ?? 0) > 0 && <Ionicons name="document-attach-outline" size={10} color={t.sub} />}
          <Text style={{ color: isDarkCard ? "#F1F5F9" : t.text, fontSize: 15, fontWeight: "600", flex: 1 }} numberOfLines={1}>
            {displayTitle(note)}
          </Text>
        </View>
        {note.fileName ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 }}>
            {isImageKind(note.fileKind ?? kindOf(note.fileName)) && note.filePath ? (
              <Image source={{ uri: note.filePath }} style={{ width: 34, height: 34, borderRadius: 6 }} resizeMode="cover" />
            ) : (
              <Ionicons name={(KIND_ICONS[note.fileKind ?? kindOf(note.fileName)] ?? "attach") as any} size={14} color={isDarkCard ? "#93C5FD" : t.accent} />
            )}
            <Text style={{ color: isDarkCard ? "#CBD5E1" : t.sub, fontSize: 12, flex: 1 }} numberOfLines={1}>{note.fileName}</Text>
          </View>
        ) : (note.images?.length ?? 0) > 0 ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 }}>
            <Image source={{ uri: note.images[0] }} style={{ width: 34, height: 34, borderRadius: 6 }} resizeMode="cover" />
            <Ionicons name="images-outline" size={13} color={isDarkCard ? "#CBD5E1" : t.sub} />
            <Text style={{ color: isDarkCard ? "#CBD5E1" : t.sub, fontSize: 12 }}>{note.images.length} photo{note.images.length === 1 ? "" : "s"}</Text>
          </View>
        ) : !!displayBody(note) && (
          <Text style={{ color: isDarkCard ? "#CBD5E1" : t.sub, fontSize: 13, marginTop: 2 }} numberOfLines={2}>
            {renderInline(displayBody(note).slice(0, 140), "", query)}
          </Text>
        )}
        {(note.tags?.length ?? 0) > 0 && !note.locked && (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 3 }}>
            {note.tags.slice(0, 4).map((tag) => (
              <Text key={tag} style={{ color: t.accent, fontSize: 10, fontWeight: "600" }}>#{tag}</Text>
            ))}
          </View>
        )}
        <Text style={{ color: isDarkCard ? "#94A3B8" : t.sub, fontSize: 10, marginTop: 4 }}>
          {note.folder ? note.folder + " · " : ""}{new Date(note.updatedAt).toLocaleDateString()}
        </Text>
      </View>
    </PressableScale>
    </ReanimatedSwipeable>
  );
});

const ROW_H = 72;
function DragHandle({ noteId, rowIndex }: { noteId: string; rowIndex: number }) {
  const [dy, setDy] = useState(0);
  const startIdx = useRef(rowIndex);
  // eslint-disable-next-line react-hooks/refs -- gesture callbacks only
  const [pan] = useState(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant: () => { startIdx.current = rowIndex; },
    onPanResponderMove: (_e, g) => setDy(g.dy),
    onPanResponderRelease: (_e, g) => {
      const delta = Math.round(g.dy / ROW_H);
      setDy(0);
      if (delta !== 0) appStore.moveNoteTo(noteId, startIdx.current + delta);
    },
    onPanResponderTerminate: () => setDy(0),
  }));
  return (
    <View {...pan.panHandlers} style={{ justifyContent: "center", paddingHorizontal: 4, transform: [{ translateY: dy }] }}>
      <Ionicons name="reorder-three" size={18} color="#94A3B8" />
    </View>
  );
}

const styles = StyleSheet.create({
  hbtn: { padding: 8 },
  fab: {
    position: "absolute", right: 20, bottom: 24, width: 56, height: 56, borderRadius: 28,
    alignItems: "center", justifyContent: "center", overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth, zIndex: 5,
    elevation: 8, shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 8, shadowOffset: { width: 0, height: 3 },
  },
  menuPanel: { borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, minWidth: 200, paddingVertical: 4, elevation: 12 },
  menuItem: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 11 },
  search: { paddingHorizontal: 16, paddingVertical: 10, fontSize: 15, borderBottomWidth: StyleSheet.hairlineWidth },
  grid: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 96, gap: 10 },
  card: { flex: 1, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, padding: 12, minHeight: 180, justifyContent: "space-between" },
  cardTop: { flexDirection: "row", alignItems: "center", gap: 4 },
  cardFolder: { fontSize: 11, flex: 1 },
  cardTitle: { fontSize: 15, fontWeight: "600", marginTop: 4, fontFamily: "RamaDefault" },
  cardBody: { fontSize: 12, marginTop: 4, lineHeight: 17, fontFamily: "RamaDefault" },
  cardDate: { fontSize: 10, marginTop: 8, fontFamily: "RamaDefault" },
  rowCard: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, padding: 14 },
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
