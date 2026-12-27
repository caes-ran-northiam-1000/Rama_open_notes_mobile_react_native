import React, { memo, type ReactNode } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { PressableScale } from "../Animated";
import { renderInline } from "../MarkdownText";
import { isImageKind, kindOf, KIND_ICONS } from "../../lib/fileNotes";
import { NOTE_COLORS, DEFAULT_NOTE_COLOR } from "../../lib/noteColors";
import { useTheme } from "../../lib/hooks";
import type { Note } from "../../lib/types";

type CommonProps = {
  note: Note;
  titleText: string;
  bodyText: string;
  accessibilityLabel: string;
  darkCard: boolean;
  query?: string;
  selected?: boolean;
  onPress: () => void;
  onLongPress?: () => void;
};

type RowProps = CommonProps & {
  reorderable?: boolean;
  dragHandle?: ReactNode;
  onAccessibilityAction?: (event: any) => void;
};

/** A compact card used by the home screen's grid layout. */
export const NoteCard = memo(function NoteCard({
  note, titleText, bodyText, accessibilityLabel, darkCard, query, selected, onPress, onLongPress,
}: CommonProps) {
  const t = useTheme();
  const bg = NOTE_COLORS[note.color] ?? DEFAULT_NOTE_COLOR;

  return (
    <PressableScale
      accessibilityRole={selected === undefined ? "button" : "checkbox"}
      accessibilityLabel={(selected ? "Deselect" : selected === false ? "Select" : "Open") + " " + accessibilityLabel}
      accessibilityHint={selected === undefined ? "Opens the note. More actions are available in the accessibility actions menu" : "Toggles selection for bulk actions"}
      accessibilityState={selected === undefined ? undefined : { checked: selected }}
      accessibilityActions={[{ name: "noteActions", label: "Note actions" }]}
      onAccessibilityAction={(event: any) => {
        if (event.nativeEvent.actionName === "noteActions") onLongPress?.();
      }}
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
        {note.remindAt != null && <Ionicons name="notifications-outline" size={11} color={darkCard ? "#FBBF24" : t.accent} />}
        {(note.images?.length ?? 0) > 0 && <Ionicons name="image-outline" size={11} color={darkCard ? "#CBD5E1" : t.sub} />}
        {(note.files?.length ?? 0) > 0 && <Ionicons name="document-attach-outline" size={11} color={darkCard ? "#CBD5E1" : t.sub} />}
        {!!note.folder && (
          <Text style={[styles.cardFolder, { color: darkCard ? "#CBD5E1" : t.sub }]} numberOfLines={1}>{note.folder}</Text>
        )}
      </View>
      <Text style={[styles.cardTitle, { color: darkCard ? "#F1F5F9" : t.text }]} numberOfLines={2}>
        {titleText}
      </Text>
      {!note.fileName && (note.images?.length ?? 0) > 0 && (
        <Image source={{ uri: note.images[0] }} style={{ width: "100%", height: 90, borderRadius: 8, marginTop: 6, backgroundColor: darkCard ? "#2A2A3A" : t.sidebar }} resizeMode="cover" />
      )}
      {note.fileName ? (
        <View style={{ marginTop: 6 }}>
          {!note.locked && isImageKind(note.fileKind ?? kindOf(note.fileName)) && note.filePath ? (
            <Image source={{ uri: note.filePath }} style={{ width: "100%", height: 110, borderRadius: 8, backgroundColor: darkCard ? "#2A2A3A" : t.sidebar }} resizeMode="cover" />
          ) : (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: darkCard ? "#2A2A3A88" : t.sidebar, borderRadius: 8, padding: 8 }}>
              <Ionicons name={(KIND_ICONS[note.fileKind ?? kindOf(note.fileName)] ?? "attach") as any} size={18} color={darkCard ? "#93C5FD" : t.accent} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: darkCard ? "#E2E8F0" : t.text, fontSize: 12, fontWeight: "600" }} numberOfLines={1}>{note.fileName}</Text>
                <Text style={{ color: darkCard ? "#94A3B8" : t.sub, fontSize: 10, textTransform: "uppercase" }}>{note.fileKind || "file"}</Text>
              </View>
            </View>
          )}
          {!!note.body && (
            <Text style={[styles.cardBody, { color: darkCard ? "#CBD5E1" : t.sub, marginTop: 6 }]} numberOfLines={4}>
              {renderInline(note.body.slice(0, 220), "", query)}
            </Text>
          )}
        </View>
      ) : !!bodyText && (
        <Text style={[styles.cardBody, { color: darkCard ? "#CBD5E1" : t.sub }]} numberOfLines={5}>
          {renderInline(bodyText.slice(0, 160), "", query)}
        </Text>
      )}
      {(note.tags?.length ?? 0) > 0 && !note.locked && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 6 }}>
          {note.tags.slice(0, 3).map((tag) => (
            <Text key={tag} style={{ color: t.accent, fontSize: 10, fontWeight: "600" }}>#{tag}</Text>
          ))}
        </View>
      )}
      <Text style={[styles.cardDate, { color: darkCard ? "#94A3B8" : t.sub }]}>
        {new Date(note.updatedAt).toLocaleDateString()}
      </Text>
    </PressableScale>
  );
});

/** A compact row used by the home screen's list layout. */
export const NoteRow = memo(function NoteRow({
  note, titleText, bodyText, accessibilityLabel, darkCard, query, selected, onPress, onLongPress,
  reorderable = false, dragHandle, onAccessibilityAction,
}: RowProps) {
  const t = useTheme();
  const bg = NOTE_COLORS[note.color] ?? DEFAULT_NOTE_COLOR;

  return (
    <PressableScale
      accessibilityRole={selected === undefined ? "button" : "checkbox"}
      accessibilityLabel={(selected ? "Deselect" : selected === false ? "Select" : "Open") + " " + accessibilityLabel}
      accessibilityHint={selected === undefined ? "Opens the note. Pin, Trash, reorder, and more actions are available in the accessibility actions menu" : "Toggles selection for bulk actions"}
      accessibilityState={selected === undefined ? undefined : { checked: selected }}
      accessibilityActions={[
        { name: "togglePin", label: note.pinned ? "Unpin note" : "Pin note" },
        { name: "trashNote", label: "Move note to Trash" },
        ...(reorderable ? [
          { name: "moveUp", label: "Move note up" },
          { name: "moveDown", label: "Move note down" },
        ] : []),
        { name: "noteActions", label: "More note actions" },
      ]}
      onAccessibilityAction={onAccessibilityAction}
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
      style={[styles.rowCard, { backgroundColor: bg === "transparent" ? t.card : bg, borderColor: note.color ? "transparent" : t.border, flexDirection: "row", gap: 8, alignItems: "center" }]}
    >
      {dragHandle}
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          {note.pinned && <Ionicons name="pin" size={11} color={t.accent} />}
          {note.locked && <Ionicons name="lock-closed" size={10} color={t.sub} />}
          {note.incognito && <Ionicons name="eye-off" size={10} color={t.sub} />}
          {note.remindAt != null && <Ionicons name="notifications-outline" size={10} color={t.accent} />}
          {(note.images?.length ?? 0) > 0 && <Ionicons name="image-outline" size={11} color={t.sub} />}
          {(note.files?.length ?? 0) > 0 && <Ionicons name="document-attach-outline" size={10} color={t.sub} />}
          <Text style={{ color: darkCard ? "#F1F5F9" : t.text, fontSize: 15, fontWeight: "600", flex: 1 }} numberOfLines={1}>
            {titleText}
          </Text>
        </View>
        {note.fileName ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 }}>
            {!note.locked && isImageKind(note.fileKind ?? kindOf(note.fileName)) && note.filePath ? (
              <Image source={{ uri: note.filePath }} style={{ width: 34, height: 34, borderRadius: 6 }} resizeMode="cover" />
            ) : (
              <Ionicons name={(KIND_ICONS[note.fileKind ?? kindOf(note.fileName)] ?? "attach") as any} size={14} color={darkCard ? "#93C5FD" : t.accent} />
            )}
            <Text style={{ color: darkCard ? "#CBD5E1" : t.sub, fontSize: 12, flex: 1 }} numberOfLines={1}>{note.fileName}</Text>
          </View>
        ) : (note.images?.length ?? 0) > 0 ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 }}>
            <Image source={{ uri: note.images[0] }} style={{ width: 34, height: 34, borderRadius: 6 }} resizeMode="cover" />
            <Ionicons name="images-outline" size={13} color={darkCard ? "#CBD5E1" : t.sub} />
            <Text style={{ color: darkCard ? "#CBD5E1" : t.sub, fontSize: 12 }}>{note.images.length} photo{note.images.length === 1 ? "" : "s"}</Text>
          </View>
        ) : !!bodyText && (
          <Text style={{ color: darkCard ? "#CBD5E1" : t.sub, fontSize: 13, marginTop: 2 }} numberOfLines={2}>
            {renderInline(bodyText.slice(0, 140), "", query)}
          </Text>
        )}
        {(note.tags?.length ?? 0) > 0 && !note.locked && (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 3 }}>
            {note.tags.slice(0, 4).map((tag) => (
              <Text key={tag} style={{ color: t.accent, fontSize: 10, fontWeight: "600" }}>#{tag}</Text>
            ))}
          </View>
        )}
        <Text style={{ color: darkCard ? "#94A3B8" : t.sub, fontSize: 10, marginTop: 4 }}>
          {note.folder ? note.folder + " · " : ""}{new Date(note.updatedAt).toLocaleDateString()}
        </Text>
      </View>
      {dragHandle}
    </PressableScale>
  );
});

const styles = StyleSheet.create({
  card: { flex: 1, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, padding: 12, minHeight: 180, justifyContent: "space-between" },
  cardTop: { flexDirection: "row", alignItems: "center", gap: 4 },
  cardFolder: { fontSize: 11, flex: 1 },
  cardTitle: { fontSize: 15, fontWeight: "600", marginTop: 4, fontFamily: "RamaDefault" },
  cardBody: { fontSize: 12, marginTop: 4, lineHeight: 17, fontFamily: "RamaDefault" },
  cardDate: { fontSize: 10, marginTop: 8, fontFamily: "RamaDefault" },
  rowCard: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, padding: 14, flexDirection: "row", gap: 8, alignItems: "center" },
});
