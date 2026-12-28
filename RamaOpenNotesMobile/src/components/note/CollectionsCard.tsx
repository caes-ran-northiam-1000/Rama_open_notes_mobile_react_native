import React from "react";
import { View, Text } from "react-native";
import { router } from "expo-router";
import { NoteCollection, DEFAULT_COLLECTION_NAME } from "../../lib/types";
import { CollectionCard } from "./CollectionCard";

interface CollectionsCardProps {
  collections: NoteCollection[];
  parentId: string;
  theme: { bg: string; card: string; border: string; text: string; sub: string; accent: string; accentText: string; sidebar: string };
  onAddNote: (collectionId: string, title: string, content: string) => void;
  onUpdateNote: (collectionId: string, noteId: string, patch: { title?: string; content?: string }) => void;
  onDeleteNote: (collectionId: string, noteId: string) => void;
}

export function CollectionsCard({
  collections,
  parentId,
  theme,
  onAddNote,
  onUpdateNote,
  onDeleteNote,
}: CollectionsCardProps) {
  if (collections.length === 0) {
    return null;
  }

  return (
    <View style={{ marginBottom: 16 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
        <Text accessibilityRole="header" style={{ color: theme.text, fontSize: 15, fontWeight: "700" }}>Notes</Text>
        <Text style={{ color: theme.sub, fontSize: 12 }}>{collections.length} collection{collections.length === 1 ? "" : "s"}</Text>
      </View>

      {collections
        .sort((a, b) => {
          if (a.name === DEFAULT_COLLECTION_NAME) return -1;
          if (b.name === DEFAULT_COLLECTION_NAME) return 1;
          return a.name.localeCompare(b.name);
        })
        .map((collection) => (
        <CollectionCard
          key={collection.id}
          collection={collection}
          theme={theme}
          onNotePress={(noteId) => router.push(`/collection/${parentId}/${collection.id}/${noteId}`)}
          onAddNote={(title, content) => onAddNote(collection.id, title, content)}
          onNoteDelete={(noteId) => onDeleteNote(collection.id, noteId)}
        />
      ))}
    </View>
  );
}
