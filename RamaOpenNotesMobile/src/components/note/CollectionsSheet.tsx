import React, { useState } from "react";
import { View, Text, TextInput, Pressable, StyleSheet, Modal, Alert, ScrollView, Dimensions } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { GestureDetector, Gesture } from "react-native-gesture-handler";
import { NoteCollection, DEFAULT_COLLECTION_NAME } from "../../lib/types";

interface CollectionsSheetProps {
  visible: boolean;
  theme: { bg: string; card: string; border: string; text: string; sub: string; accent: string; sidebar: string };
  onClose: () => void;
  onCreateCollection: (name: string) => void;
  onCreateNote: (collectionId: string, title: string, content: string) => void;
  collections: NoteCollection[];
  onRenameCollection: (collectionId: string, name: string) => void;
  onDeleteCollection: (collectionId: string) => void;
}

const { height: SCREEN_HEIGHT } = Dimensions.get("window");

export function CollectionsSheet({
  visible,
  theme,
  onClose,
  onCreateCollection,
  onCreateNote,
  collections,
  onRenameCollection,
  onDeleteCollection,
}: CollectionsSheetProps) {
  const [showCreateCollection, setShowCreateCollection] = useState(false);
  const [showCreateNote, setShowCreateNote] = useState<string | null>(null);
  const [collectionName, setCollectionName] = useState("");
  const [noteTitle, setNoteTitle] = useState("");
  const [noteContent, setNoteContent] = useState("");
  const [editingCollectionId, setEditingCollectionId] = useState<string | null>(null);
  const [editingCollectionName, setEditingCollectionName] = useState("");

  const handleCreateCollection = () => {
    if (!collectionName.trim()) {
      Alert.alert("Name required", "Please enter a name for your collection.");
      return;
    }
    onCreateCollection(collectionName.trim());
    setCollectionName("");
    setShowCreateCollection(false);
  };

  const handleCreateNote = () => {
    if (!noteTitle.trim()) {
      Alert.alert("Title required", "Please enter a title for your note.");
      return;
    }
    if (showCreateNote) {
      onCreateNote(showCreateNote, noteTitle.trim(), noteContent.trim());
      setNoteTitle("");
      setNoteContent("");
      setShowCreateNote(null);
    }
  };

  const handleStartRename = (collectionId: string, currentName: string) => {
    if (currentName === DEFAULT_COLLECTION_NAME) {
      Alert.alert("Cannot Rename", "The Default collection cannot be renamed.");
      return;
    }
    setEditingCollectionId(collectionId);
    setEditingCollectionName(currentName);
  };

  const handleSaveRename = () => {
    if (editingCollectionId && editingCollectionName.trim()) {
      onRenameCollection(editingCollectionId, editingCollectionName.trim());
    }
    setEditingCollectionId(null);
    setEditingCollectionName("");
  };

  const handleDeleteCollection = (collectionId: string) => {
    const collection = collections.find((c) => c.id === collectionId);
    if (collection?.name === DEFAULT_COLLECTION_NAME) {
      Alert.alert("Cannot Delete", "The Default collection cannot be deleted.");
      return;
    }
    Alert.alert(
      "Delete Collection",
      "Are you sure you want to delete this collection? All notes inside will be permanently deleted.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => onDeleteCollection(collectionId),
        },
      ]
    );
  };

  const swipeDownGesture = Gesture.Pan()
    .onEnd((e) => {
      if (e.translationY > 50) {
        onClose();
      }
    });

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.overlay} onPress={onClose}>
        <GestureDetector gesture={swipeDownGesture}>
          <Pressable
            style={[styles.sheet, { backgroundColor: theme.card, borderTopColor: theme.border, maxHeight: SCREEN_HEIGHT * 0.9 }]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.header}>
              <Text style={[styles.headerTitle, { color: theme.text }]}>Notes Collections</Text>
            </View>

            <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
              {/* Create Collection Button */}
              <Pressable
                style={({ pressed }) => [
                  styles.createCollectionButton,
                  { backgroundColor: pressed ? theme.border : theme.bg, borderColor: theme.border },
                ]}
                onPress={() => setShowCreateCollection(true)}
              >
                <Ionicons name="add-circle-outline" size={24} color={theme.accent} />
                <Text style={[styles.createCollectionText, { color: theme.text }]}>Create New Collection</Text>
              </Pressable>

              {/* Create Collection Input */}
              {showCreateCollection && (
                <View style={[styles.inputSection, { backgroundColor: theme.bg, borderColor: theme.border }]}>
                  <TextInput
                    style={[styles.input, { color: theme.text, borderColor: theme.border }]}
                    placeholder="Collection name"
                    placeholderTextColor={theme.sub}
                    value={collectionName}
                    onChangeText={setCollectionName}
                    autoFocus
                  />
                  <View style={styles.buttonRow}>
                    <Pressable
                      style={[styles.secondaryButton, { borderColor: theme.border }]}
                      onPress={() => { setShowCreateCollection(false); setCollectionName(""); }}
                    >
                      <Text style={[styles.secondaryButtonText, { color: theme.text }]}>Cancel</Text>
                    </Pressable>
                    <Pressable
                      style={[styles.primaryButton, { backgroundColor: theme.accent }]}
                      onPress={handleCreateCollection}
                    >
                      <Text style={styles.primaryButtonText}>Create</Text>
                    </Pressable>
                  </View>
                </View>
              )}

              {/* Collections List */}
              {collections
                .sort((a, b) => {
                  if (a.name === DEFAULT_COLLECTION_NAME) return -1;
                  if (b.name === DEFAULT_COLLECTION_NAME) return 1;
                  return a.name.localeCompare(b.name);
                })
                .map((collection) => (
                <View key={collection.id} style={[styles.collectionCard, { backgroundColor: theme.bg, borderColor: theme.border }]}>
                  <View style={styles.collectionHeader}>
                    {editingCollectionId === collection.id ? (
                      <TextInput
                        style={[styles.renameInput, { color: theme.text, borderColor: theme.border }]}
                        value={editingCollectionName}
                        onChangeText={setEditingCollectionName}
                        autoFocus
                        onSubmitEditing={handleSaveRename}
                        onBlur={handleSaveRename}
                      />
                    ) : (
                      <Text style={[styles.collectionName, { color: theme.text }]}>{collection.name}</Text>
                    )}
                    {collection.name !== DEFAULT_COLLECTION_NAME && (
                      <View style={styles.collectionActions}>
                        <Pressable onPress={() => handleStartRename(collection.id, collection.name)} hitSlop={8}>
                          <Ionicons name="create-outline" size={18} color={theme.sub} />
                        </Pressable>
                        <Pressable onPress={() => handleDeleteCollection(collection.id)} hitSlop={8}>
                          <Ionicons name="trash-outline" size={18} color={theme.sub} />
                        </Pressable>
                      </View>
                    )}
                  </View>
                  <Text style={[styles.collectionCount, { color: theme.sub }]}>
                    {collection.notes.length} / 8 notes
                  </Text>
                </View>
              ))}

              {collections.length === 0 && !showCreateCollection && (
                <View style={styles.emptyState}>
                  <Ionicons name="folder-open-outline" size={48} color={theme.sub} />
                  <Text style={[styles.emptyText, { color: theme.sub }]}>No collections yet</Text>
                  <Text style={[styles.emptySubtext, { color: theme.sub }]}>Create a collection to organize your notes</Text>
                </View>
              )}
            </ScrollView>
          </Pressable>
        </GestureDetector>
      </Pressable>

      {/* Create Note Modal */}
      <Modal visible={showCreateNote !== null} transparent animationType="fade">
        <Pressable style={styles.overlay} onPress={() => { setShowCreateNote(null); setNoteTitle(""); setNoteContent(""); }}>
          <View style={[styles.noteModal, { backgroundColor: theme.card }]}>
            <Text style={[styles.noteModalTitle, { color: theme.text }]}>New Note</Text>
            <TextInput
              style={[styles.input, { color: theme.text, borderColor: theme.border }]}
              placeholder="Note title"
              placeholderTextColor={theme.sub}
              value={noteTitle}
              onChangeText={setNoteTitle}
              autoFocus
            />
            <TextInput
              style={[styles.textArea, { color: theme.text, borderColor: theme.border }]}
              placeholder="Note content (optional)"
              placeholderTextColor={theme.sub}
              value={noteContent}
              onChangeText={setNoteContent}
              multiline
            />
            <View style={styles.buttonRow}>
              <Pressable
                style={[styles.secondaryButton, { borderColor: theme.border }]}
                onPress={() => { setShowCreateNote(null); setNoteTitle(""); setNoteContent(""); }}
              >
                <Text style={[styles.secondaryButtonText, { color: theme.text }]}>Cancel</Text>
              </Pressable>
              <Pressable
                style={[styles.primaryButton, { backgroundColor: theme.accent }]}
                onPress={handleCreateNote}
              >
                <Text style={styles.primaryButtonText}>Create Note</Text>
              </Pressable>
            </View>
          </View>
        </Pressable>
      </Modal>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "flex-end",
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
    paddingVertical: 18,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(0,0,0,0.1)",
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: "700",
  },
  content: {
    padding: 16,
  },
  createCollectionButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 16,
  },
  createCollectionText: {
    fontSize: 16,
    fontWeight: "600",
  },
  inputSection: {
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 16,
  },
  input: {
    fontSize: 16,
    fontWeight: "600",
    padding: 14,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 12,
  },
  textArea: {
    fontSize: 14,
    padding: 14,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 12,
    minHeight: 100,
    textAlignVertical: "top",
  },
  buttonRow: {
    flexDirection: "row",
    gap: 10,
  },
  primaryButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: "center",
  },
  primaryButtonText: {
    color: "#fff",
    fontSize: 16,
    fontWeight: "600",
  },
  secondaryButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: "center",
    borderWidth: 1,
  },
  secondaryButtonText: {
    fontSize: 16,
    fontWeight: "600",
  },
  collectionCard: {
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 12,
  },
  collectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 6,
  },
  collectionName: {
    fontSize: 16,
    fontWeight: "700",
    flex: 1,
  },
  renameInput: {
    fontSize: 16,
    fontWeight: "700",
    padding: 8,
    borderRadius: 8,
    borderWidth: 1,
    flex: 1,
  },
  collectionActions: {
    flexDirection: "row",
    gap: 16,
  },
  collectionCount: {
    fontSize: 13,
    fontWeight: "500",
  },
  emptyState: {
    alignItems: "center",
    paddingVertical: 48,
    gap: 12,
  },
  emptyText: {
    fontSize: 18,
    fontWeight: "600",
  },
  emptySubtext: {
    fontSize: 14,
  },
  noteModal: {
    margin: 32,
    padding: 24,
    borderRadius: 20,
    gap: 16,
  },
  noteModalTitle: {
    fontSize: 20,
    fontWeight: "700",
  },
});
