import React, { useEffect, useRef, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { EnrichedMarkdownText } from "react-native-enriched-markdown";
import { DEFAULT_COLLECTION_NAME, MAX_NOTES_PER_COLLECTION, NoteCollection } from "../../lib/types";

type CollectionsTheme = {
  bg: string;
  card: string;
  border: string;
  text: string;
  sub: string;
  accent: string;
  accentText: string;
  sidebar: string;
  danger: string;
};

interface CollectionsSheetProps {
  visible: boolean;
  theme: CollectionsTheme;
  onClose: () => void;
  onCreateCollection: (name: string) => void;
  onCreateNote: (collectionId: string, title: string, content: string) => void;
  onOpenNote: (collectionId: string, noteId: string) => void;
  onDeleteNote: (collectionId: string, noteId: string) => void;
  collections: NoteCollection[];
  onRenameCollection: (collectionId: string, name: string) => void;
  onDeleteCollection: (collectionId: string) => void;
}

type Screen = "list" | "detail" | "notePreview" | "collectionForm" | "noteForm";

export function CollectionsSheet({
  visible,
  theme,
  onClose,
  onCreateCollection,
  onCreateNote,
  onOpenNote,
  onDeleteNote,
  collections,
  onRenameCollection,
  onDeleteCollection,
}: CollectionsSheetProps) {
  const [screen, setScreen] = useState<Screen>("list");
  const [collectionFormReturn, setCollectionFormReturn] = useState<"list" | "detail">("list");
  const [selectedCollectionId, setSelectedCollectionId] = useState<string | null>(null);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [editingCollectionId, setEditingCollectionId] = useState<string | null>(null);
  const [collectionName, setCollectionName] = useState("");
  const [noteTitle, setNoteTitle] = useState("");
  const [noteContent, setNoteContent] = useState("");
  const closeAction = useRef<(() => void) | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const selectedCollection = collections.find((collection) => collection.id === selectedCollectionId) ?? null;
  const selectedNote = selectedCollection?.notes.find((note) => note.id === selectedNoteId) ?? null;
  const sortedCollections = [...collections].sort((a, b) => {
    if (a.name === DEFAULT_COLLECTION_NAME) return -1;
    if (b.name === DEFAULT_COLLECTION_NAME) return 1;
    return a.name.localeCompare(b.name);
  });

  const resetPanel = () => {
    setScreen("list");
    setSelectedCollectionId(null);
    setSelectedNoteId(null);
    setEditingCollectionId(null);
    setCollectionName("");
    setNoteTitle("");
    setNoteContent("");
  };

  const closePanel = () => {
    resetPanel();
    onClose();
  };

  useEffect(() => () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
  }, []);

  const finishClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
    const action = closeAction.current;
    closeAction.current = null;
    action?.();
  };

  const closeAndRun = (action: () => void) => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeAction.current = action;
    closePanel();
    closeTimer.current = setTimeout(finishClose, 500);
  };

  const openCollection = (collectionId: string) => {
    setSelectedCollectionId(collectionId);
    setScreen("detail");
  };

  const openNotePreview = (noteId: string) => {
    setSelectedNoteId(noteId);
    setScreen("notePreview");
  };

  const startCreateCollection = () => {
    setEditingCollectionId(null);
    setCollectionFormReturn("list");
    setCollectionName("");
    setScreen("collectionForm");
  };

  const startRenameCollection = (collection: NoteCollection) => {
    if (collection.name === DEFAULT_COLLECTION_NAME) {
      Alert.alert("Cannot rename", "The Default collection cannot be renamed.");
      return;
    }
    setCollectionFormReturn(screen === "detail" ? "detail" : "list");
    setEditingCollectionId(collection.id);
    setCollectionName(collection.name);
    setScreen("collectionForm");
  };

  const saveCollection = () => {
    const name = collectionName.trim();
    if (!name) {
      Alert.alert("Name required", "Enter a name for this collection.");
      return;
    }
    const duplicate = collections.some((collection) =>
      collection.id !== editingCollectionId && collection.name.trim().toLocaleLowerCase() === name.toLocaleLowerCase(),
    );
    if (duplicate) {
      Alert.alert("Name already used", "Choose a different collection name.");
      return;
    }
    if (editingCollectionId) onRenameCollection(editingCollectionId, name);
    else onCreateCollection(name);
    setScreen(collectionFormReturn);
    setEditingCollectionId(null);
    setCollectionName("");
  };

  const confirmDeleteCollection = (collection: NoteCollection) => {
    if (collection.name === DEFAULT_COLLECTION_NAME) {
      Alert.alert("Cannot delete", "The Default collection cannot be deleted.");
      return;
    }
    Alert.alert(
      "Delete collection?",
      `This permanently deletes ${collection.notes.length} note${collection.notes.length === 1 ? "" : "s"} in "${collection.name}".`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            onDeleteCollection(collection.id);
            if (selectedCollectionId === collection.id) {
              setSelectedCollectionId(null);
              setScreen("list");
            }
          },
        },
      ],
    );
  };

  const startCreateNote = () => {
    if (!selectedCollection) return;
    if (selectedCollection.notes.length >= MAX_NOTES_PER_COLLECTION) {
      Alert.alert("Collection full", `A collection can contain up to ${MAX_NOTES_PER_COLLECTION} notes.`);
      return;
    }
    setNoteTitle("");
    setNoteContent("");
    setScreen("noteForm");
  };

  const createNote = () => {
    const title = noteTitle.trim();
    if (!title) {
      Alert.alert("Title required", "Enter a title for this note.");
      return;
    }
    if (!selectedCollection) return;
    onCreateNote(selectedCollection.id, title, noteContent.trim());
    setNoteTitle("");
    setNoteContent("");
    setScreen("detail");
  };

  const confirmDeleteNote = (collection: NoteCollection, noteId: string, title: string) => {
    Alert.alert(
      "Delete note?",
      `Delete "${title || "Untitled"}" from "${collection.name}"?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => onDeleteNote(collection.id, noteId),
        },
      ],
    );
  };

  const header = (title: string, backAction?: () => void, right?: React.ReactNode) => (
    <View style={[styles.header, { borderBottomColor: theme.border }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={backAction ? "Back" : "Close Notes"}
        onPress={backAction ?? closePanel}
        style={styles.headerAction}
      >
        <Ionicons name={backAction ? "chevron-back" : "close"} size={24} color={theme.text} />
      </Pressable>
      <Text accessibilityRole="header" style={[styles.headerTitle, { color: theme.text }]} numberOfLines={1}>{title}</Text>
      {right ?? <View style={styles.headerAction} />}
    </View>
  );

  return (
    <Modal
      accessibilityViewIsModal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={() => {
        if (screen === "list") closePanel();
        else if (screen === "noteForm") setScreen("detail");
        else if (screen === "notePreview") setScreen("detail");
        else if (screen === "collectionForm") setScreen(collectionFormReturn);
        else setScreen("list");
      }}
      onDismiss={finishClose}
    >
      <SafeAreaView style={{ flex: 1, backgroundColor: theme.bg }} edges={["top", "right", "bottom", "left"]}>
        {screen === "list" && (
          <>
            {header("Notes")}
            <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
              <Pressable
                accessibilityRole="button"
                onPress={startCreateCollection}
                style={({ pressed }) => [styles.createCollection, { backgroundColor: pressed ? theme.sidebar : theme.card, borderColor: theme.border }]}
              >
                <View style={[styles.createIcon, { backgroundColor: theme.accent + "22" }]}>
                  <Ionicons name="add" size={23} color={theme.accent} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: theme.text, fontSize: 16, fontWeight: "700" }}>Create collection</Text>
                  <Text style={{ color: theme.sub, fontSize: 12, marginTop: 3 }}>Organize related notes together</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={theme.sub} />
              </Pressable>

              <Text style={[styles.sectionLabel, { color: theme.sub }]}>
                COLLECTIONS · {collections.length}
              </Text>
              {sortedCollections.map((collection) => (
                <View key={collection.id} style={[styles.collectionCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Open ${collection.name} collection, ${collection.notes.length} notes`}
                    onPress={() => openCollection(collection.id)}
                    style={styles.collectionMain}
                  >
                    <View style={[styles.folderIcon, { backgroundColor: theme.accent + "18" }]}>
                      <Ionicons name="folder" size={22} color={theme.accent} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={{ color: theme.text, fontSize: 16, fontWeight: "700" }} numberOfLines={1}>{collection.name}</Text>
                      <Text style={{ color: theme.sub, fontSize: 12, marginTop: 4 }}>
                        {collection.notes.length} / {MAX_NOTES_PER_COLLECTION} notes
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={theme.sub} />
                  </Pressable>
                  <View style={[styles.collectionActions, { borderTopColor: theme.border }]}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Rename ${collection.name}`}
                      disabled={collection.name === DEFAULT_COLLECTION_NAME}
                      onPress={() => startRenameCollection(collection)}
                      style={styles.collectionAction}
                    >
                      <Ionicons name="create-outline" size={18} color={collection.name === DEFAULT_COLLECTION_NAME ? theme.border : theme.sub} />
                      <Text style={{ color: collection.name === DEFAULT_COLLECTION_NAME ? theme.border : theme.sub, fontSize: 12 }}>Rename</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Delete ${collection.name}`}
                      disabled={collection.name === DEFAULT_COLLECTION_NAME}
                      onPress={() => confirmDeleteCollection(collection)}
                      style={styles.collectionAction}
                    >
                      <Ionicons name="trash-outline" size={17} color={collection.name === DEFAULT_COLLECTION_NAME ? theme.border : theme.danger} />
                      <Text style={{ color: collection.name === DEFAULT_COLLECTION_NAME ? theme.border : theme.danger, fontSize: 12 }}>Delete</Text>
                    </Pressable>
                  </View>
                </View>
              ))}
              {collections.length === 0 && (
                <View style={styles.emptyState}>
                  <Ionicons name="file-tray-outline" size={44} color={theme.sub} />
                  <Text style={{ color: theme.text, fontSize: 16, fontWeight: "600", marginTop: 12 }}>No collections yet</Text>
                  <Text style={{ color: theme.sub, fontSize: 13, textAlign: "center", marginTop: 5 }}>Create one to start organizing notes.</Text>
                </View>
              )}
            </ScrollView>
          </>
        )}

        {screen === "detail" && (
          <>
            {header(selectedCollection?.name ?? "Collection", () => setScreen("list"), selectedCollection && selectedCollection.name !== DEFAULT_COLLECTION_NAME ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Collection options for ${selectedCollection.name}`}
                onPress={() => Alert.alert(selectedCollection.name, "Manage this collection", [
                  { text: "Rename", onPress: () => startRenameCollection(selectedCollection) },
                  { text: "Delete", style: "destructive", onPress: () => confirmDeleteCollection(selectedCollection) },
                  { text: "Cancel", style: "cancel" },
                ])}
                style={styles.headerAction}
              >
                <Ionicons name="ellipsis-horizontal" size={22} color={theme.text} />
              </Pressable>
            ) : <View style={styles.headerAction} />)}
            {selectedCollection ? (
              <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
                <View style={[styles.collectionSummary, { backgroundColor: theme.card, borderColor: theme.border }]}>
                  <View style={[styles.summaryIcon, { backgroundColor: theme.accent + "18" }]}>
                    <Ionicons name="folder-open" size={26} color={theme.accent} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: theme.text, fontSize: 19, fontWeight: "700" }}>{selectedCollection.name}</Text>
                    <Text style={{ color: theme.sub, fontSize: 13, marginTop: 4 }}>
                      {selectedCollection.notes.length} of {MAX_NOTES_PER_COLLECTION} notes
                    </Text>
                  </View>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Add note to collection"
                  disabled={selectedCollection.notes.length >= MAX_NOTES_PER_COLLECTION}
                  onPress={startCreateNote}
                  style={({ pressed }) => [
                    styles.addNoteButton,
                    {
                      backgroundColor: selectedCollection.notes.length >= MAX_NOTES_PER_COLLECTION
                        ? theme.sidebar
                        : pressed ? theme.accent + "30" : theme.accent + "18",
                      borderColor: selectedCollection.notes.length >= MAX_NOTES_PER_COLLECTION ? theme.border : theme.accent + "66",
                    },
                  ]}
                >
                  <Ionicons name={selectedCollection.notes.length >= MAX_NOTES_PER_COLLECTION ? "checkmark-circle-outline" : "add-circle-outline"} size={22} color={selectedCollection.notes.length >= MAX_NOTES_PER_COLLECTION ? theme.sub : theme.accent} />
                  <Text style={{ color: selectedCollection.notes.length >= MAX_NOTES_PER_COLLECTION ? theme.sub : theme.accent, fontSize: 15, fontWeight: "700", flex: 1 }}>
                    {selectedCollection.notes.length >= MAX_NOTES_PER_COLLECTION ? "Collection full" : "Add new note"}
                  </Text>
                  {selectedCollection.notes.length < MAX_NOTES_PER_COLLECTION && <Ionicons name="chevron-forward" size={18} color={theme.accent} />}
                </Pressable>

                <Text style={[styles.sectionLabel, { color: theme.sub }]}>NOTES</Text>
                {selectedCollection.notes.map((note) => (
                  <View key={note.id} style={[styles.noteCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Preview note ${note.title || "Untitled"}`}
                      onPress={() => openNotePreview(note.id)}
                      style={styles.noteMain}
                    >
                      <View style={[styles.noteIcon, { backgroundColor: theme.sidebar }]}>
                        <Ionicons name="document-text-outline" size={20} color={theme.accent} />
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={{ color: theme.text, fontSize: 15, fontWeight: "700" }} numberOfLines={1}>{note.title || "Untitled"}</Text>
                        <Text style={{ color: theme.sub, fontSize: 12, marginTop: 4 }} numberOfLines={2}>
                          {note.content.trim() || "No preview available"}
                        </Text>
                      </View>
                      <Ionicons name="chevron-forward" size={17} color={theme.sub} />
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Delete note ${note.title || "Untitled"}`}
                      onPress={() => confirmDeleteNote(selectedCollection, note.id, note.title)}
                      style={[styles.deleteNoteButton, { borderTopColor: theme.border }]}
                    >
                      <Ionicons name="trash-outline" size={16} color={theme.danger} />
                      <Text style={{ color: theme.danger, fontSize: 12 }}>Delete note</Text>
                    </Pressable>
                  </View>
                ))}
                {selectedCollection.notes.length === 0 && (
                  <View style={styles.emptyState}>
                    <Ionicons name="document-text-outline" size={40} color={theme.sub} />
                    <Text style={{ color: theme.text, fontSize: 15, fontWeight: "600", marginTop: 12 }}>This collection is empty</Text>
                    <Text style={{ color: theme.sub, fontSize: 13, textAlign: "center", marginTop: 5 }}>Add a note to start building this collection.</Text>
                  </View>
                )}
              </ScrollView>
            ) : (
              <View style={styles.emptyState}>
                <Text style={{ color: theme.sub, fontSize: 14 }}>This collection is no longer available.</Text>
              </View>
            )}
          </>
        )}

        {screen === "notePreview" && (
          <>
            {header(
              selectedNote?.title || "Note preview",
              () => setScreen("detail"),
              selectedNote && selectedCollection ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Edit note"
                  onPress={() => closeAndRun(() => onOpenNote(selectedCollection.id, selectedNote.id))}
                  style={[styles.headerSave, { backgroundColor: theme.accent }]}
                >
                  <Text style={{ color: theme.accentText, fontSize: 13, fontWeight: "700" }}>Edit</Text>
                </Pressable>
              ) : null,
            )}
            {selectedNote ? (
              <ScrollView
                style={styles.scroll}
                contentContainerStyle={styles.notePreviewContent}
                showsVerticalScrollIndicator={false}
              >
                <Text style={{ color: theme.sub, fontSize: 12, marginBottom: 8 }}>
                  {selectedCollection?.name ?? "Notes"}
                </Text>
                {selectedNote.content.trim() ? (
                  <EnrichedMarkdownText
                    markdown={selectedNote.content}
                    markdownStyle={{
                      paragraph: { color: theme.text, fontSize: 16, lineHeight: 25, marginBottom: 12 },
                      h1: { color: theme.text, fontSize: 28, lineHeight: 34, fontWeight: "700", marginTop: 18, marginBottom: 10 },
                      h2: { color: theme.text, fontSize: 23, lineHeight: 29, fontWeight: "700", marginTop: 16, marginBottom: 8 },
                      h3: { color: theme.text, fontSize: 19, lineHeight: 25, fontWeight: "700", marginTop: 14, marginBottom: 6 },
                      blockquote: { color: theme.sub, backgroundColor: theme.card, borderColor: theme.accent, borderWidth: 3, borderRadius: 8, padding: 10, marginTop: 8, marginBottom: 12 },
                      list: { color: theme.text, fontSize: 16, lineHeight: 24, itemSpacing: 4, marginBottom: 12 },
                      code: { color: theme.accent, backgroundColor: theme.card },
                      codeBlock: { color: theme.text, backgroundColor: theme.card, borderColor: theme.border, borderRadius: 10, padding: 12, marginTop: 8, marginBottom: 12 },
                      link: { color: theme.accent, underline: true },
                      thematicBreak: { color: theme.border, marginTop: 12, marginBottom: 12 },
                      table: { color: theme.text, borderColor: theme.border, headerBackgroundColor: theme.card, headerTextColor: theme.text, rowEvenBackgroundColor: theme.card },
                    }}
                  />
                ) : (
                  <Text style={{ color: theme.sub, fontSize: 15 }}>Empty note</Text>
                )}
              </ScrollView>
            ) : (
              <View style={styles.emptyState}>
                <Text style={{ color: theme.sub, fontSize: 14 }}>This note is no longer available.</Text>
              </View>
            )}
          </>
        )}

        {screen === "collectionForm" && (
          <>
            {header(editingCollectionId ? "Rename collection" : "New collection", () => setScreen(collectionFormReturn), (
              <Pressable accessibilityRole="button" accessibilityLabel="Save collection" onPress={saveCollection} style={[styles.headerSave, { backgroundColor: theme.accent }]}>
                <Text style={{ color: theme.accentText, fontSize: 13, fontWeight: "700" }}>Save</Text>
              </Pressable>
            ))}
            <View style={styles.formContent}>
              <Text style={[styles.formLabel, { color: theme.sub }]}>COLLECTION NAME</Text>
              <TextInput
                accessibilityLabel="Collection name"
                value={collectionName}
                onChangeText={setCollectionName}
                placeholder="e.g. Project ideas"
                placeholderTextColor={theme.sub}
                autoFocus
                returnKeyType="done"
                onSubmitEditing={saveCollection}
                style={[styles.formInput, { color: theme.text, backgroundColor: theme.card, borderColor: theme.border }]}
              />
            </View>
          </>
        )}

        {screen === "noteForm" && selectedCollection && (
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
            {header("New note", () => setScreen("detail"), (
              <Pressable accessibilityRole="button" accessibilityLabel="Create note" onPress={createNote} style={[styles.headerSave, { backgroundColor: theme.accent }]}>
                <Text style={{ color: theme.accentText, fontSize: 13, fontWeight: "700" }}>Create</Text>
              </Pressable>
            ))}
            <View style={styles.formContent}>
              <Text style={{ color: theme.sub, fontSize: 12, marginBottom: 8 }}>{selectedCollection.name}</Text>
              <TextInput
                accessibilityLabel="Note title"
                value={noteTitle}
                onChangeText={setNoteTitle}
                placeholder="Note title"
                placeholderTextColor={theme.sub}
                autoFocus
                returnKeyType="next"
                style={[styles.noteTitleInput, { color: theme.text, borderBottomColor: theme.border }]}
              />
              <TextInput
                accessibilityLabel="Note content"
                value={noteContent}
                onChangeText={setNoteContent}
                placeholder="Start writing..."
                placeholderTextColor={theme.sub}
                multiline
                textAlignVertical="top"
                style={[styles.noteContentInput, { color: theme.text }]}
              />
            </View>
          </KeyboardAvoidingView>
        )}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  header: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerAction: {
    width: 42,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: 18,
    fontWeight: "700",
  },
  headerSave: {
    minWidth: 66,
    minHeight: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 11,
    paddingHorizontal: 12,
  },
  scroll: { flex: 1 },
  content: { padding: 18, paddingBottom: 32, gap: 12 },
  createCollection: {
    minHeight: 78,
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 18,
    padding: 14,
    marginBottom: 8,
  },
  createIcon: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
  },
  sectionLabel: {
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1.3,
    marginTop: 10,
    marginBottom: 2,
  },
  collectionCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 18,
    overflow: "hidden",
  },
  collectionMain: {
    minHeight: 82,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
  },
  folderIcon: {
    width: 46,
    height: 46,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 15,
  },
  collectionActions: {
    minHeight: 42,
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 22,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
  },
  collectionAction: {
    minHeight: 42,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  collectionSummary: {
    minHeight: 86,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    padding: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 18,
  },
  summaryIcon: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 16,
  },
  addNoteButton: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 16,
    marginTop: 2,
  },
  noteCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 17,
    overflow: "hidden",
  },
  noteMain: {
    minHeight: 82,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingHorizontal: 13,
    paddingVertical: 11,
  },
  noteIcon: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 13,
  },
  deleteNoteButton: {
    minHeight: 39,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 7,
    paddingHorizontal: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  emptyState: {
    alignItems: "center",
    paddingHorizontal: 26,
    paddingVertical: 48,
  },
  formContent: {
    flex: 1,
    paddingHorizontal: 22,
    paddingTop: 24,
  },
  notePreviewContent: {
    paddingHorizontal: 22,
    paddingTop: 20,
    paddingBottom: 40,
  },
  formLabel: {
    fontSize: 10,
    letterSpacing: 1.2,
    fontWeight: "700",
    marginBottom: 9,
  },
  formInput: {
    minHeight: 54,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    paddingHorizontal: 15,
    fontSize: 16,
  },
  noteTitleInput: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 13,
    fontSize: 24,
    fontWeight: "600",
  },
  noteContentInput: {
    flex: 1,
    minHeight: 220,
    paddingTop: 18,
    fontSize: 16,
    lineHeight: 24,
  },
});
