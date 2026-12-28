import React, { useState } from "react";
import { View, Text, Pressable, StyleSheet, Modal, Alert, TextInput, KeyboardAvoidingView, Platform } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { NoteCollection, MAX_NOTES_PER_COLLECTION } from "../../lib/types";

interface CollectionCardProps {
  collection: NoteCollection;
  theme: { bg: string; card: string; border: string; text: string; sub: string; accent: string; accentText: string; sidebar: string };
  onNotePress: (noteId: string) => void;
  onAddNote: (title: string, content: string) => void;
  onNoteDelete?: (noteId: string) => void;
}

export function CollectionCard({ collection, theme, onNotePress, onAddNote, onNoteDelete }: CollectionCardProps) {
  const [showCreateNote, setShowCreateNote] = useState(false);
  const [noteTitle, setNoteTitle] = useState("");
  const [noteContent, setNoteContent] = useState("");

  const handleCreateNote = () => {
    if (!noteTitle.trim()) {
      Alert.alert("Title required", "Please enter a title for your note.");
      return;
    }
    onAddNote(noteTitle.trim(), noteContent.trim());
    setNoteTitle("");
    setNoteContent("");
    setShowCreateNote(false);
  };

  const handleNoteDelete = (noteId: string) => {
    Alert.alert(
      "Delete Note",
      "Are you sure you want to delete this note?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            if (onNoteDelete) onNoteDelete(noteId);
          },
        },
      ]
    );
  };

  const canAddMore = collection.notes.length < MAX_NOTES_PER_COLLECTION;

  return (
    <View style={{ marginBottom: 16 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
        <Text accessibilityRole="header" style={{ color: theme.text, fontSize: 15, fontWeight: "700" }}>{collection.name}</Text>
        <Text style={{ color: theme.sub, fontSize: 12 }}>{collection.notes.length} / {MAX_NOTES_PER_COLLECTION}</Text>
      </View>

      <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
        <View style={styles.list}>
          {collection.notes.map((note) => (
            <Pressable
              key={note.id}
              accessibilityRole="button"
              accessibilityLabel={`View note: ${note.title}`}
              onPress={() => onNotePress(note.id)}
              onLongPress={() => handleNoteDelete(note.id)}
              style={({ pressed }) => [
                styles.noteRow,
                { backgroundColor: pressed ? theme.border : theme.sidebar },
              ]}
            >
              <View style={styles.noteCopy}>
                <Text style={[styles.noteTitle, { color: theme.text }]} numberOfLines={1}>
                  {note.title}
                </Text>
                {!!note.content && (
                  <Text style={[styles.notePreview, { color: theme.sub }]} numberOfLines={1}>
                    {note.content}
                  </Text>
                )}
              </View>
              <Ionicons name="chevron-forward" size={16} color={theme.sub} />
            </Pressable>
          ))}

          {canAddMore && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add new note"
              onPress={() => setShowCreateNote(true)}
              style={({ pressed }) => [
                styles.addRow,
                { borderColor: theme.border, backgroundColor: pressed ? theme.border : "transparent" },
              ]}
            >
              <Ionicons name="add" size={20} color={theme.sub} />
              <Text style={[styles.addText, { color: theme.sub }]}>Add new note</Text>
            </Pressable>
          )}

          {!canAddMore && (
            <View style={[styles.fullRow, { backgroundColor: theme.sidebar }]}>
              <Ionicons name="checkmark-circle" size={18} color={theme.sub} />
              <Text style={[styles.fullText, { color: theme.sub }]}>Collection full</Text>
            </View>
          )}
        </View>
      </View>

      {/* Create Note Modal */}
      <Modal
        visible={showCreateNote}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={() => { setShowCreateNote(false); setNoteTitle(""); setNoteContent(""); }}
      >
        <SafeAreaView style={[styles.createScreen, { backgroundColor: theme.bg }]} edges={["top", "right", "bottom", "left"]}>
          <KeyboardAvoidingView style={styles.createKeyboard} behavior={Platform.OS === "ios" ? "padding" : "height"}>
            <View style={[styles.createHeader, { borderBottomColor: theme.border }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cancel new note"
                onPress={() => { setShowCreateNote(false); setNoteTitle(""); setNoteContent(""); }}
                style={styles.headerAction}
              >
                <Ionicons name="close" size={24} color={theme.text} />
              </Pressable>
              <View style={styles.headerTitle}>
                <Text style={[styles.modalTitle, { color: theme.text }]}>New note</Text>
                <Text style={[styles.collectionName, { color: theme.sub }]} numberOfLines={1}>{collection.name}</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Create note"
                onPress={handleCreateNote}
                style={[styles.createButton, { backgroundColor: theme.accent }]}
              >
                <Text style={[styles.primaryButtonText, { color: theme.accentText }]}>Create</Text>
              </Pressable>
            </View>
            <View style={styles.createContent}>
              <TextInput
                style={[styles.titleInput, { color: theme.text, borderBottomColor: theme.border }]}
                placeholder="Note title"
                placeholderTextColor={theme.sub}
                value={noteTitle}
                onChangeText={setNoteTitle}
                autoFocus
                returnKeyType="next"
              />
              <TextInput
                style={[styles.contentInput, { color: theme.text }]}
                placeholder="Start writing..."
                placeholderTextColor={theme.sub}
                value={noteContent}
                onChangeText={setNoteContent}
                multiline
                textAlignVertical="top"
              />
            </View>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
  },
  list: {
    gap: 6,
  },
  noteRow: {
    width: "100%",
    minHeight: 54,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  noteCopy: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  noteTitle: {
    fontSize: 14,
    fontWeight: "700",
    textAlign: "left",
  },
  notePreview: {
    fontSize: 11,
    textAlign: "left",
  },
  addRow: {
    width: "100%",
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: "dashed",
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 8,
  },
  addText: {
    fontSize: 12,
    fontWeight: "600",
  },
  fullRow: {
    width: "100%",
    minHeight: 46,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
  },
  fullText: {
    fontSize: 12,
    fontWeight: "600",
  },
  createScreen: {
    flex: 1,
  },
  createKeyboard: {
    flex: 1,
  },
  createHeader: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    gap: 10,
  },
  headerAction: {
    width: 40,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: {
    flex: 1,
    minWidth: 0,
  },
  collectionName: {
    fontSize: 11,
    marginTop: 1,
  },
  createButton: {
    minHeight: 38,
    borderRadius: 10,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  createContent: {
    flex: 1,
    paddingHorizontal: 22,
    paddingTop: 14,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: "700",
  },
  titleInput: {
    fontSize: 24,
    fontWeight: "600",
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  contentInput: {
    flex: 1,
    fontSize: 16,
    paddingTop: 18,
    minHeight: 220,
    textAlignVertical: "top",
  },
  primaryButtonText: {
    fontSize: 14,
    fontWeight: "600",
  },
});
