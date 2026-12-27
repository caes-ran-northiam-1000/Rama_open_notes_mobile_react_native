import React, { useState } from "react";
import { View, Text, Pressable, StyleSheet, Modal, Alert, TextInput } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { NoteCollection, MAX_NOTES_PER_COLLECTION } from "../../lib/types";

interface CollectionCardProps {
  collection: NoteCollection;
  theme: { bg: string; card: string; border: string; text: string; sub: string; accent: string; sidebar: string };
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
        <View style={styles.grid}>
          {collection.notes.map((note) => (
            <Pressable
              key={note.id}
              accessibilityRole="button"
              accessibilityLabel={`View note: ${note.title}`}
              onPress={() => onNotePress(note.id)}
              onLongPress={() => handleNoteDelete(note.id)}
              style={({ pressed }) => [
                styles.noteCard,
                { backgroundColor: pressed ? theme.border : theme.sidebar },
              ]}
            >
              <Text style={[styles.noteTitle, { color: theme.text }]} numberOfLines={2}>
                {note.title}
              </Text>
              {note.content && (
                <Text style={[styles.notePreview, { color: theme.sub }]} numberOfLines={2}>
                  {note.content}
                </Text>
              )}
            </Pressable>
          ))}

          {canAddMore && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add new note"
              onPress={() => setShowCreateNote(true)}
              style={({ pressed }) => [
                styles.addCard,
                { borderColor: theme.border, backgroundColor: pressed ? theme.border : "transparent" },
              ]}
            >
              <Ionicons name="add" size={28} color={theme.sub} />
              <Text style={[styles.addText, { color: theme.sub }]}>Add new</Text>
            </Pressable>
          )}

          {!canAddMore && (
            <View style={[styles.fullCard, { backgroundColor: theme.sidebar }]}>
              <Ionicons name="checkmark-circle" size={24} color={theme.sub} />
              <Text style={[styles.fullText, { color: theme.sub }]}>Full</Text>
            </View>
          )}
        </View>
      </View>

      {/* Create Note Modal */}
      <Modal visible={showCreateNote} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: theme.card }]}>
            <Text style={[styles.modalTitle, { color: theme.text }]}>New Note in {collection.name}</Text>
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
                onPress={() => { setShowCreateNote(false); setNoteTitle(""); setNoteContent(""); }}
              >
                <Text style={[styles.secondaryButtonText, { color: theme.text }]}>Cancel</Text>
              </Pressable>
              <Pressable
                style={[styles.primaryButton, { backgroundColor: theme.accent }]}
                onPress={handleCreateNote}
              >
                <Text style={styles.primaryButtonText}>Create</Text>
              </Pressable>
            </View>
          </View>
        </View>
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
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  noteCard: {
    width: "23%",
    aspectRatio: 1,
    borderRadius: 10,
    padding: 8,
    justifyContent: "center",
  },
  noteTitle: {
    fontSize: 11,
    fontWeight: "700",
    textAlign: "center",
    marginBottom: 4,
  },
  notePreview: {
    fontSize: 9,
    textAlign: "center",
  },
  addCard: {
    width: "23%",
    aspectRatio: 1,
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: "dashed",
    justifyContent: "center",
    alignItems: "center",
    gap: 4,
  },
  addText: {
    fontSize: 10,
    fontWeight: "600",
  },
  fullCard: {
    width: "23%",
    aspectRatio: 1,
    borderRadius: 10,
    justifyContent: "center",
    alignItems: "center",
    gap: 4,
  },
  fullText: {
    fontSize: 10,
    fontWeight: "600",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "center",
    padding: 32,
  },
  modalContent: {
    borderRadius: 20,
    padding: 24,
    gap: 16,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "700",
  },
  input: {
    fontSize: 16,
    fontWeight: "600",
    padding: 14,
    borderRadius: 10,
    borderWidth: 1,
  },
  textArea: {
    fontSize: 14,
    padding: 14,
    borderRadius: 10,
    borderWidth: 1,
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
});
