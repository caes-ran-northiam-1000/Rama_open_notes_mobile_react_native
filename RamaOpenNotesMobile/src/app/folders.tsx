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
import { MAX_FOLDER_NAME_LENGTH, normalizeFolderName, validateFolderName } from "../lib/folderModel";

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
  const [menuStep, setMenuStep] = useState<"main" | "color" | "icon" | "delete">("main");
  const createNameError = validateFolderName(name, store.folders, parent);
  const renameParent = renameTarget ? store.folders.find((folder) => folder.name === renameTarget)?.parent ?? null : null;
  const renameNameError = renameTarget ? validateFolderName(renameValue, store.folders, renameParent, renameTarget) : null;

  const cards = useMemo(() => {
    const notes = store.activeNotes().filter((n) => !n.locked && !n.incognito);
    return [...store.folders]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((f) => {
        const family = store.folderFamily(f.name);
        const inFamily = notes.filter((n) => n.folder && family.has(n.folder));
        const par = f.parent && store.folders.some((p) => p.name === f.parent) ? f.parent : null;
        const preview = [...inFamily].sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? null;
        return {
          name: f.name,
          icon: f.icon || "",
          color: NOTE_COLORS[f.color ?? ""] ?? null,
          parent: par,
          createdAt: f.createdAt,
          count: inFamily.length,
          words: wordCountOf(inFamily),
          children: store.folders.filter((c) => c.parent === f.name).length,
          preview,
        };
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- store.rev is the change signal
  }, [store.rev]);

  const openFolder = (n: string) =>
    router.push({ pathname: "/", params: { folder: n } });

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
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingBottom: 5 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={() => router.back()} hitSlop={10} style={{ minWidth: 34, minHeight: 32, alignItems: "center", justifyContent: "center" }}>
          <Ionicons name="chevron-back" size={22} color={t.text} />
        </Pressable>
        <Text accessibilityRole="header" style={{ color: t.text, fontSize: 18, fontWeight: "700", marginLeft: 8 }}>Folders</Text>
        <Text style={{ color: t.sub, fontSize: 13, marginLeft: 8 }}>{cards.length}</Text>
        <View style={{ flex: 1 }} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="New folder"
          onPress={() => { setName(""); setParent(null); setCreateOpen(true); }}
          hitSlop={8}
          style={{ padding: 8 }}
        >
          <Ionicons name="add" size={24} color={t.accent} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32 }}>
        <View style={styles.grid}>
          {cards.map((f) => (
            <View
              key={f.name}
              style={[styles.card, { backgroundColor: t.card, borderColor: t.border }]}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Open folder ${f.name}, ${f.count} notes`}
                onPress={() => openFolder(f.name)}
                style={{ flex: 1 }}
              >
                <View style={{ flexDirection: "row", alignItems: "center" }}>
                  <View style={[styles.iconWrap, { backgroundColor: (f.color ?? t.accent) + "22" }]}>
                    <Ionicons name={(FOLDER_GLYPHS[f.icon] ?? "folder") as any} size={20} color={f.color ?? t.accent} />
                  </View>
                  <View style={{ flex: 1, marginLeft: 10 }}>
                    <Text style={{ color: t.text, fontSize: 14, fontWeight: "600" }} numberOfLines={1}>{f.name}</Text>
                    {f.parent ? (
                      <Text style={{ color: t.sub, fontSize: 11, marginTop: 1 }} numberOfLines={1}>in {f.parent}</Text>
                    ) : null}
                  </View>
                </View>

                {/* first-note preview bubble */}
                {f.preview ? (
                  <View style={[styles.preview, { backgroundColor: t.bg, borderColor: t.border }]}>
                    <Text style={{ color: t.sub, fontSize: 9, fontWeight: "700", letterSpacing: 0.6, marginBottom: 3 }}>LATEST NOTE</Text>
                    <Text style={{ color: t.text, fontSize: 12, fontWeight: "600" }} numberOfLines={1}>
                      {f.preview.title || "Untitled"}
                    </Text>
                    {!!f.preview.body && (
                      <Text style={{ color: t.sub, fontSize: 11, marginTop: 2, lineHeight: 15 }} numberOfLines={2}>
                        {f.preview.body.replace(/[#>*`\-[\]]/g, "").replace(/\s+/g, " ").trim()}
                      </Text>
                    )}
                  </View>
                ) : (
                  <View style={[styles.preview, { backgroundColor: t.bg, borderColor: t.border, alignItems: "center", justifyContent: "center", minHeight: 32 }]}>
                    <Text style={{ color: t.sub, fontSize: 11 }}>No notes yet</Text>
                  </View>
                )}

                <View style={{ flexDirection: "row", alignItems: "center", gap: 4, marginTop: 8, flexWrap: "wrap" }}>
                  <Ionicons name="document-text-outline" size={12} color={t.sub} />
                  <Text style={{ color: t.sub, fontSize: 12 }}>{f.count} note{f.count === 1 ? "" : "s"}</Text>
                  <Text style={{ color: t.border }}>·</Text>
                  <Ionicons name="chatbubble-ellipses-outline" size={12} color={t.sub} />
                  <Text style={{ color: t.sub, fontSize: 12 }}>{f.words.toLocaleString()} words</Text>
                  {f.children > 0 && (
                    <>
                      <Text style={{ color: t.border }}>·</Text>
                      <Ionicons name="folder-outline" size={12} color={t.sub} />
                      <Text style={{ color: t.sub, fontSize: 12 }}>{f.children}</Text>
                    </>
                  )}
                </View>
                <Text style={{ color: t.sub, fontSize: 10, marginTop: 4 }}>
                  Created {new Date(f.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Folder options for ${f.name}`}
                onPress={() => { setMenuFolder(f.name); setMenuStep("main"); }}
                hitSlop={8}
                style={{ position: "absolute", top: 8, right: 8, padding: 6 }}
              >
                <Ionicons name="ellipsis-horizontal" size={16} color={t.sub} />
              </Pressable>
            </View>
          ))}
          {!cards.length && (
            <Text style={{ color: t.sub, fontSize: 14, marginTop: 40, width: "100%", textAlign: "center" }}>
              No folders yet — tap + to create one
            </Text>
          )}
        </View>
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
            <Text accessibilityRole="header" style={{ color: t.text, fontSize: 16, fontWeight: "700", marginBottom: 12 }}>New Folder</Text>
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

            {menuFolder && menuStep === "delete" && (
              <>
                <Text style={{ color: t.sub, fontSize: 13, lineHeight: 19, marginBottom: 14 }}>
                  Delete &quot;{menuFolder}&quot;? Notes inside are moved to the top level — nothing is erased.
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
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  card: {
    width: "47%", flexGrow: 1,
    borderWidth: StyleSheet.hairlineWidth, borderRadius: 14,
    padding: 14,
  },
  iconWrap: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  preview: {
    borderWidth: StyleSheet.hairlineWidth, borderRadius: 10,
    padding: 8, marginTop: 10,
  },
  chip: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5 },
});

const modalBg = { flex: 1, backgroundColor: "rgba(0,0,0,0.4)", alignItems: "center", justifyContent: "center", padding: 24 } as const;
const modalCard = { width: "100%", maxWidth: 420, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, padding: 18 } as const;
const modalInput = { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 } as const;
const modalBtn = { paddingVertical: 8, paddingHorizontal: 14 } as const;
