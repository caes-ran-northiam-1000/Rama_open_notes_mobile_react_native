import React, { useMemo, useState } from "react";
import { View, Text, Pressable, StyleSheet, TextInput, Modal } from "react-native";
import { PillScrollView as ScrollView } from "../components/PillScroll";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useStore } from "../lib/useStore";
import { useTheme, useHeaderInset } from "../lib/hooks";
import { useReduceMotion } from "../components/Animated";
import { BottomSheet } from "../components/BottomSheet";
import { NOTE_COLORS, NOTE_COLOR_KEYS } from "../lib/noteColors";
import { useSnackbar } from "../components/Snackbar";
import { success, warn } from "../lib/haptics";
import { Note } from "../lib/types";
import { MAX_FOLDER_NAME_LENGTH, normalizeFolderName, validateFolderName, type FolderTreeNode } from "../lib/folderModel";

const FOLDER_ICONS = ["", "📁", "🗂️", "💼", "🎓", "🏠", "💡", "❤️", "⭐", "🚀"];

/** Map stored folder emoji icons to vector glyphs for a consistent look. */
const FOLDER_GLYPHS: Record<string, string> = {
  "📁": "folder",
  "🗂️": "file-tray-stacked",
  "💼": "briefcase",
  "🎓": "school",
  "🏠": "home",
  "💡": "bulb",
  "❤️": "heart",
  "⭐": "star",
  "🚀": "rocket",
};

function wordCountOf(notes: Note[]): number {
  return notes.reduce((a, n) => a + (n.title + " " + n.body).split(/\s+/).filter(Boolean).length, 0);
}

/** All folders as a 2-column card grid; tap a card to open that folder's notes. */
export default function FoldersScreen() {
  const store = useStore();
  const t = useTheme();
  const headerInset = useHeaderInset();
  const reduceMotion = useReduceMotion();
  const snack = useSnackbar();
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [parent, setParent] = useState<string | null>(null);
  const [renameTarget, setRenameTarget] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [menuFolder, setMenuFolder] = useState<string | null>(null);
  const [menuStep, setMenuStep] = useState<"main" | "color" | "icon" | "move" | "delete">("main");
  const [search, setSearch] = useState("");
  const createNameError = validateFolderName(name, store.folders, parent);
  const renameParent = renameTarget ? store.folders.find((folder) => folder.name === renameTarget)?.parent ?? null : null;
  const renameNameError = renameTarget ? validateFolderName(renameValue, store.folders, renameParent, renameTarget) : null;

  const folderRows = useMemo(() => {
    const notes = store.activeNotes().filter((n) => !n.locked && !n.incognito);
    const rows: {
      name: string;
      icon: string;
      color: string | null;
      parent: string | null;
      depth: number;
      count: number;
      words: number;
      children: number;
    }[] = [];
    const visit = (nodes: FolderTreeNode[], depth: number) => {
      for (const folder of [...nodes].sort((a, b) => a.name.localeCompare(b.name))) {
        const family = store.folderFamily(folder.name);
        const inFamily = notes.filter((note) => note.folder && family.has(note.folder));
        rows.push({
          name: folder.name,
          icon: folder.icon || "",
          color: NOTE_COLORS[folder.color ?? ""] ?? null,
          parent: folder.parent && store.folders.some((candidate) => candidate.name === folder.parent) ? folder.parent : null,
          depth,
          count: inFamily.length,
          words: wordCountOf(inFamily),
          children: folder.children.length,
        });
        visit(folder.children, depth + 1);
      }
    };
    visit(store.folderTree(), 0);
    return rows;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- store.rev is the change signal
  }, [store.rev]);
  const visibleFolders = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return query ? folderRows.filter((folder) => folder.name.toLocaleLowerCase().includes(query)) : folderRows;
  }, [folderRows, search]);
  const folderNameSet = useMemo(() => new Set(folderRows.map((folder) => folder.name)), [folderRows]);
  const visibleNoteCount = store.activeNotes().filter((note) => !note.locked && !note.incognito && !!note.folder && folderNameSet.has(note.folder)).length;

  const openFolder = (n: string) =>
    router.push({ pathname: "/", params: { folder: n } });

  const showCreate = (inside: string | null = null) => {
    setName("");
    setParent(inside);
    setCreateOpen(true);
  };

  const createFolder = () => {
    const clean = normalizeFolderName(name);
    if (createNameError) { snack.show(createNameError); warn(); return; }
    if (!store.addFolder(clean, parent)) {
      snack.show("This folder could not be created. Check its name and parent."); warn(); return;
    }
    success(); snack.show("Folder created");
    setName(""); setParent(null); setCreateOpen(false);
  };

  const closeMenu = () => { setMenuFolder(null); setMenuStep("main"); };
  const moveFolderTo = (destination: string | null) => {
    if (!menuFolder) return;
    const name = menuFolder;
    if (!store.moveFolder(name, destination)) {
      snack.show("This folder cannot be moved to that location."); warn(); return;
    }
    success();
    snack.show(destination ? `Moved under ${destination}` : "Moved to top level");
    closeMenu();
  };

  const duplicateFolder = (fname: string) => {
    const src = store.folders.find((f) => f.name === fname);
    const copy = fname + " copy";
    if (store.addFolder(copy, src?.parent ?? null)) {
      if (src?.color) store.setFolderColor(copy, src.color);
      if (src?.icon) store.setFolderIcon(copy, src.icon);
      snack.show("Folder duplicated"); success();
    } else { snack.show("A folder with that name already exists"); warn(); }
  };

  const deleteFolderNow = (fname: string) => {
    store.deleteFolder(fname);
    snack.show("Folder deleted"); warn();
    closeMenu();
  };

  const submitRename = () => {
    const nn = normalizeFolderName(renameValue);
    if (!renameTarget) return;
    if (renameNameError) { snack.show(renameNameError); warn(); return; }
    if (nn !== renameTarget) {
      if (!store.renameFolder(renameTarget, nn)) { snack.show("This folder could not be renamed. Check its name."); warn(); return; }
      success();
    }
    setRenameTarget(null);
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: headerInset }}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={() => router.back()} hitSlop={10} style={styles.backButton}>
          <Ionicons name="chevron-back" size={22} color={t.text} />
        </Pressable>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text accessibilityRole="header" style={{ color: t.text, fontSize: 20, fontWeight: "800", letterSpacing: -0.4 }}>Manage folders</Text>
          <Text style={{ color: t.sub, fontSize: 12, marginTop: 3 }}>
            {folderRows.length} folders · {visibleNoteCount} filed notes
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="New folder"
          onPress={() => showCreate()}
          hitSlop={8}
          style={[styles.createButton, { backgroundColor: t.accent }]}
        >
          <Ionicons name="add" size={21} color={t.accentText} />
          <Text style={{ color: t.accentText, fontSize: 13, fontWeight: "700" }}>New folder</Text>
        </Pressable>
      </View>
      <View style={[styles.searchBox, { backgroundColor: t.card, borderColor: t.border }]}>
        <Ionicons name="search-outline" size={18} color={t.sub} />
        <TextInput
          accessibilityLabel="Search folders"
          placeholder="Search folders"
          placeholderTextColor={t.sub}
          value={search}
          onChangeText={setSearch}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          style={{ flex: 1, color: t.text, fontSize: 14, paddingVertical: 8 }}
        />
        {!!search && (
          <Pressable accessibilityRole="button" accessibilityLabel="Clear folder search" onPress={() => setSearch("")} hitSlop={8}>
            <Ionicons name="close-circle" size={18} color={t.sub} />
          </Pressable>
        )}
      </View>
      <ScrollView contentContainerStyle={styles.folderList}>
        {!folderRows.length ? (
          <View style={styles.emptyState}>
            <View style={[styles.emptyIcon, { backgroundColor: t.accent + "18" }]}>
              <Ionicons name="folder-open-outline" size={26} color={t.accent} />
            </View>
            <Text style={{ color: t.text, fontSize: 17, fontWeight: "700" }}>Your folders start here</Text>
            <Text style={{ color: t.sub, fontSize: 13, lineHeight: 19, textAlign: "center", maxWidth: 290 }}>
              Create folders to organize notes, then add subfolders whenever you need more structure.
            </Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Create your first folder" onPress={() => showCreate()} style={[styles.emptyAction, { backgroundColor: t.accent }]}>
              <Ionicons name="add" size={18} color={t.accentText} />
              <Text style={{ color: t.accentText, fontSize: 13, fontWeight: "700" }}>Create folder</Text>
            </Pressable>
          </View>
        ) : !visibleFolders.length ? (
          <View style={styles.emptyState}>
            <Text style={{ color: t.text, fontSize: 15, fontWeight: "700" }}>No matching folders</Text>
            <Text style={{ color: t.sub, fontSize: 12 }}>Try another name or clear your search.</Text>
          </View>
        ) : (
          visibleFolders.map((folder) => (
            <View key={folder.name} style={{ marginLeft: search.trim() ? 0 : Math.min(folder.depth, 4) * 18 }}>
              <View style={[styles.folderRow, { borderBottomColor: t.border }]}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Open folder ${folder.name}, ${folder.count} notes`}
                  onPress={() => openFolder(folder.name)}
                  style={styles.folderMain}
                >
                  <View style={[styles.iconWrap, { backgroundColor: (folder.color ?? t.accent) + "20" }]}>
                    <Ionicons name={(FOLDER_GLYPHS[folder.icon] ?? "folder") as any} size={20} color={folder.color ?? t.accent} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ color: t.text, fontSize: 14, fontWeight: "700" }} numberOfLines={1}>{folder.name}</Text>
                    <Text style={{ color: t.sub, fontSize: 11, marginTop: 3 }} numberOfLines={1}>
                      {folder.parent ? `Inside ${folder.parent}` : "Top-level folder"}
                    </Text>
                    <Text style={{ color: t.sub, fontSize: 11, marginTop: 4 }} numberOfLines={1}>
                      {folder.count} {folder.count === 1 ? "note" : "notes"} · {folder.children} {folder.children === 1 ? "subfolder" : "subfolders"} · {folder.words.toLocaleString()} words
                    </Text>
                  </View>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Folder options for ${folder.name}`}
                  onPress={() => { setMenuFolder(folder.name); setMenuStep("main"); }}
                  hitSlop={8}
                  style={styles.folderOptions}
                >
                  <Ionicons name="ellipsis-horizontal" size={20} color={t.sub} />
                </Pressable>
              </View>
            </View>
          ))
        )}
      </ScrollView>

      {/* new folder modal */}
      <Modal visible={createOpen} transparent animationType={reduceMotion ? "none" : "fade"} onRequestClose={() => setCreateOpen(false)}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close new folder dialog"
          style={modalBg}
          onPress={() => setCreateOpen(false)}
        >
          <Pressable
            accessible={false}
            accessibilityViewIsModal
            style={[modalCard, { backgroundColor: t.card, borderColor: t.border }]}
            onPress={(e) => e.stopPropagation()}
          >
            <Text accessibilityRole="header" style={{ color: t.text, fontSize: 16, fontWeight: "700", marginBottom: 12 }}>
              {parent ? `New subfolder in ${parent}` : "New top-level folder"}
            </Text>
            <TextInput
              accessibilityLabel="Folder name"
              placeholder="Folder name"
              placeholderTextColor={t.sub}
              value={name}
              onChangeText={setName}
              maxLength={MAX_FOLDER_NAME_LENGTH}
              autoCapitalize="words"
              autoCorrect={false}
              returnKeyType="done"
              autoFocus
              onSubmitEditing={createFolder}
              accessibilityHint={`Use up to ${MAX_FOLDER_NAME_LENGTH} characters. Folder names must be unique.`}
              style={[modalInput, { borderColor: t.border, color: t.text, backgroundColor: t.bg }]}
            />
            <Text accessibilityLiveRegion="polite" style={{ color: name.trim() && createNameError ? t.danger : t.sub, fontSize: 11, marginTop: 6 }}>
              {name.trim() && createNameError ? createNameError : `${name.trim().length}/${MAX_FOLDER_NAME_LENGTH} characters · Unique folder name`}
            </Text>
            {store.folders.length > 0 && (
              <>
                <Text style={{ color: t.sub, fontSize: 12, fontWeight: "700", letterSpacing: 0.6, marginTop: 14, marginBottom: 8 }}>INSIDE</Text>
                <ScrollView style={{ maxHeight: 160 }}>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="No parent folder"
                      accessibilityState={{ selected: parent === null }}
                      onPress={() => setParent(null)}
                      style={[styles.chip, { borderColor: parent === null ? t.accent : t.border }]}
                    >
                      <Text style={{ color: parent === null ? t.accent : t.text, fontSize: 12 }}>None</Text>
                    </Pressable>
                    {store.folderNames().map((f) => (
                      <Pressable
                        key={f}
                        accessibilityRole="button"
                        accessibilityLabel={`Inside ${f}`}
                        accessibilityState={{ selected: parent === f }}
                        onPress={() => setParent(parent === f ? null : f)}
                        style={[styles.chip, { borderColor: parent === f ? t.accent : t.border }]}
                      >
                        <Text style={{ color: parent === f ? t.accent : t.text, fontSize: 12 }}>{f}</Text>
                      </Pressable>
                    ))}
                  </View>
                </ScrollView>
              </>
            )}
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cancel"
                onPress={() => setCreateOpen(false)}
                style={modalBtn}
              ><Text style={{ color: t.sub, fontWeight: "600" }}>Cancel</Text></Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Create folder"
                accessibilityState={{ disabled: !!createNameError }}
                disabled={!!createNameError}
                onPress={createFolder}
                style={[modalBtn, { opacity: createNameError ? 0.4 : 1 }]}
              ><Text style={{ color: t.accent, fontWeight: "600" }}>Create</Text></Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* folder options — themed bottom sheet */}
      <BottomSheet
        visible={menuFolder !== null}
        onClose={closeMenu}
        accessibilityLabel="Close folder options"
        sheetStyle={{ width: "100%", backgroundColor: t.bg, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 32, maxHeight: "70%" }}
      >
        {(closeSheet) => (
          <>
            {menuFolder && menuStep === "main" && (
              <>
                {([
                  { icon: "folder-open-outline", label: "New subfolder", fn: () => showCreate(menuFolder) },
                  { icon: "move-outline", label: "Move to", stayOpen: true, fn: () => setMenuStep("move") },
                  { icon: "create-outline", label: "Rename", fn: () => { setRenameValue(menuFolder); setRenameTarget(menuFolder); } },
                  { icon: "color-palette-outline", label: "Set Color", stayOpen: true, fn: () => setMenuStep("color") },
                  { icon: "happy-outline", label: "Set Icon", stayOpen: true, fn: () => setMenuStep("icon") },
                  { icon: "copy-outline", label: "Duplicate", fn: () => duplicateFolder(menuFolder) },
                  { icon: "trash-outline", label: "Delete Folder", danger: true, stayOpen: true, fn: () => setMenuStep("delete") },
                ] as { icon: string; label: string; danger?: boolean; stayOpen?: boolean; fn: () => void }[]).map((a) => (
                  <Pressable
                    key={a.label}
                    accessibilityRole="button"
                    accessibilityLabel={a.label}
                    onPress={() => a.stayOpen ? a.fn() : closeSheet(a.fn)}
                    style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 13 }}
                  >
                    <Ionicons name={a.icon as any} size={19} color={a.danger ? t.danger : t.accent} />
                    <Text style={{ color: a.danger ? t.danger : t.text, fontSize: 15, flex: 1 }}>{a.label}</Text>
                    <Ionicons name="chevron-forward" size={15} color={t.sub} />
                  </Pressable>
                ))}
              </>
            )}

            {menuFolder && menuStep === "color" && (
              <View>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                  <Text style={{ color: t.sub, fontSize: 13, fontWeight: "600" }}>Folder color</Text>
                  <Pressable accessibilityRole="button" accessibilityLabel="Back to folder options" onPress={() => setMenuStep("main")} style={{ padding: 8 }}>
                    <Text style={{ color: t.sub, fontSize: 13 }}>Back</Text>
                  </Pressable>
                </View>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, paddingVertical: 8 }}>
                {["", ...NOTE_COLOR_KEYS.filter((k) => k !== "dark")].map((k) => {
                  const cur = store.folders.find((f) => f.name === menuFolder)?.color ?? "";
                  const hex = k ? NOTE_COLORS[k] : null;
                  return (
                    <Pressable
                      key={k || "none"}
                      accessibilityRole="button"
                      accessibilityLabel={k ? `Color ${k}` : "No color"}
                      accessibilityState={{ selected: cur === k }}
                      onPress={() => closeSheet(() => store.setFolderColor(menuFolder, k))}
                      style={{
                        width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center",
                        backgroundColor: hex ?? "transparent",
                        borderWidth: 2,
                        borderColor: cur === k ? t.accent : t.border,
                      }}
                    >
                      {!k && <Ionicons name="ban" size={16} color={t.sub} />}
                    </Pressable>
                  );
                })}
                </View>
              </View>
            )}

            {menuFolder && menuStep === "icon" && (
              <View>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                  <Text style={{ color: t.sub, fontSize: 13, fontWeight: "600" }}>Folder icon</Text>
                  <Pressable accessibilityRole="button" accessibilityLabel="Back to folder options" onPress={() => setMenuStep("main")} style={{ padding: 8 }}>
                    <Text style={{ color: t.sub, fontSize: 13 }}>Back</Text>
                  </Pressable>
                </View>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, paddingVertical: 8 }}>
                {FOLDER_ICONS.map((ic) => {
                  const cur = store.folders.find((f) => f.name === menuFolder)?.icon ?? "";
                  return (
                    <Pressable
                      key={ic || "none"}
                      accessibilityRole="button"
                      accessibilityLabel={ic ? `Icon ${ic}` : "No icon"}
                      accessibilityState={{ selected: cur === ic }}
                      onPress={() => closeSheet(() => store.setFolderIcon(menuFolder, ic))}
                      style={{
                        width: 46, height: 46, borderRadius: 12, alignItems: "center", justifyContent: "center",
                        backgroundColor: t.card, borderWidth: 2,
                        borderColor: cur === ic ? t.accent : t.border,
                      }}
                    >
                      <Ionicons name={(FOLDER_GLYPHS[ic] ?? "folder") as any} size={20} color={cur === ic ? t.accent : t.text} />
                    </Pressable>
                  );
                })}
                </View>
              </View>
            )}

            {menuFolder && menuStep === "move" && (
              <View>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
                  <View>
                    <Text style={{ color: t.text, fontSize: 16, fontWeight: "700" }}>Move folder</Text>
                    <Text style={{ color: t.sub, fontSize: 12, marginTop: 3 }} numberOfLines={1}>{menuFolder}</Text>
                  </View>
                  <Pressable accessibilityRole="button" accessibilityLabel="Back to folder options" onPress={() => setMenuStep("main")} style={{ padding: 8 }}>
                    <Text style={{ color: t.sub, fontSize: 13 }}>Back</Text>
                  </Pressable>
                </View>
                <ScrollView style={{ maxHeight: 300 }} contentContainerStyle={{ paddingBottom: 6 }}>
                  {[
                    { name: null as string | null, label: "Top level", icon: "folder-outline" },
                    ...store.folders
                      .filter((folder) => !store.folderFamily(menuFolder).has(folder.name))
                      .sort((a, b) => a.name.localeCompare(b.name))
                      .map((folder) => ({ name: folder.name, label: folder.name, icon: "folder-outline" })),
                  ].map((destination) => {
                    const currentParent = store.folders.find((folder) => folder.name === menuFolder)?.parent ?? null;
                    const selected = destination.name === currentParent;
                    return (
                      <Pressable
                        key={destination.name ?? "__root__"}
                        accessibilityRole="button"
                        accessibilityLabel={`Move ${menuFolder} to ${destination.label}`}
                        accessibilityState={{ selected }}
                        onPress={() => moveFolderTo(destination.name)}
                        style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 8, borderRadius: 12, backgroundColor: selected ? t.accent + "14" : "transparent" }}
                      >
                        <Ionicons name={destination.icon as any} size={18} color={selected ? t.accent : t.sub} />
                        <Text style={{ color: selected ? t.accent : t.text, fontSize: 14, flex: 1 }}>{destination.label}</Text>
                        {selected && <Ionicons name="checkmark" size={18} color={t.accent} />}
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
            )}

            {menuFolder && menuStep === "delete" && (
              <>
                <Text style={{ color: t.sub, fontSize: 13, lineHeight: 19, marginBottom: 14 }}>
                  Delete &quot;{menuFolder}&quot;? Its subfolders move to its parent, and notes directly inside move to the top level. Nothing is erased.
                </Text>
                <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
                  <Pressable accessibilityRole="button" accessibilityLabel="Cancel" onPress={() => setMenuStep("main")} style={{ paddingVertical: 8, paddingHorizontal: 14 }}>
                    <Text style={{ color: t.sub, fontWeight: "600" }}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Delete folder ${menuFolder}`}
                    onPress={() => closeSheet(() => deleteFolderNow(menuFolder))}
                    style={{ paddingVertical: 8, paddingHorizontal: 14 }}
                  >
                    <Text style={{ color: t.danger, fontWeight: "700" }}>Delete</Text>
                  </Pressable>
                </View>
              </>
            )}

          </>
        )}
      </BottomSheet>

      {/* rename folder modal */}
      <Modal visible={renameTarget !== null} transparent animationType={reduceMotion ? "none" : "fade"} onRequestClose={() => setRenameTarget(null)}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close rename folder dialog"
          style={modalBg}
          onPress={() => setRenameTarget(null)}
        >
          <Pressable
            accessible={false}
            accessibilityViewIsModal
            style={[modalCard, { backgroundColor: t.card, borderColor: t.border }]}
            onPress={(e) => e.stopPropagation()}
          >
            <Text accessibilityRole="header" style={{ color: t.text, fontSize: 16, fontWeight: "700", marginBottom: 12 }}>Rename Folder</Text>
            <TextInput
              accessibilityLabel="Folder name"
              value={renameValue}
              onChangeText={setRenameValue}
              maxLength={MAX_FOLDER_NAME_LENGTH}
              autoCapitalize="words"
              autoCorrect={false}
              returnKeyType="done"
              autoFocus
              onSubmitEditing={submitRename}
              accessibilityHint={`Use up to ${MAX_FOLDER_NAME_LENGTH} characters. Folder names must be unique.`}
              style={[modalInput, { borderColor: t.border, color: t.text, backgroundColor: t.bg }]}
            />
            <Text accessibilityLiveRegion="polite" style={{ color: renameValue.trim() && renameNameError ? t.danger : t.sub, fontSize: 11, marginTop: 6 }}>
              {renameValue.trim() && renameNameError ? renameNameError : `${renameValue.trim().length}/${MAX_FOLDER_NAME_LENGTH} characters · Unique folder name`}
            </Text>
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
              <Pressable accessibilityRole="button" accessibilityLabel="Cancel" onPress={() => setRenameTarget(null)} style={modalBtn}>
                <Text style={{ color: t.sub, fontWeight: "600" }}>Cancel</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Save"
                accessibilityState={{ disabled: !!renameNameError }}
                disabled={!!renameNameError}
                onPress={submitRename}
                style={[modalBtn, { opacity: renameNameError ? 0.4 : 1 }]}
              >
                <Text style={{ color: t.accent, fontWeight: "600" }}>Save</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingBottom: 14 },
  backButton: { minWidth: 34, minHeight: 40, alignItems: "center", justifyContent: "center" },
  createButton: { minHeight: 42, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 12, borderRadius: 14 },
  searchBox: { minHeight: 46, flexDirection: "row", alignItems: "center", gap: 10, marginHorizontal: 16, marginBottom: 8, paddingHorizontal: 12, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth },
  folderList: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 32 },
  folderRow: { minHeight: 84, flexDirection: "row", alignItems: "center", borderBottomWidth: StyleSheet.hairlineWidth },
  folderMain: { minHeight: 82, flex: 1, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, paddingRight: 8 },
  folderOptions: { width: 42, height: 48, alignItems: "center", justifyContent: "center", borderRadius: 14 },
  iconWrap: { width: 44, height: 44, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  emptyState: { minHeight: 300, alignItems: "center", justifyContent: "center", gap: 12, paddingHorizontal: 24 },
  emptyIcon: { width: 64, height: 64, borderRadius: 21, alignItems: "center", justifyContent: "center", marginBottom: 3 },
  emptyAction: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 14, borderRadius: 14, marginTop: 4 },
  chip: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5 },
});

const modalBg = { flex: 1, backgroundColor: "rgba(0,0,0,0.4)", alignItems: "center", justifyContent: "center", padding: 24 } as const;
const modalCard = { width: "100%", maxWidth: 420, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, padding: 18 } as const;
const modalInput = { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 } as const;
const modalBtn = { paddingVertical: 8, paddingHorizontal: 14 } as const;
