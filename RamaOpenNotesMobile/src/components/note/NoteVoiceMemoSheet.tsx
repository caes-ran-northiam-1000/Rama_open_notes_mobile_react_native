import React from "react";
import { ActivityIndicator, Alert, Dimensions, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { PressableScale } from "../Animated";

type ThemeColors = {
  bg: string; card: string; sidebar: string; border: string;
  text: string; sub: string; accent: string; danger: string;
};

type Props = {
  visible: boolean;
  recording: boolean;
  paused: boolean;
  busy: boolean;
  error: string;
  seconds: number;
  waveform: number[];
  theme: ThemeColors;
  onClose: () => void;
  onStart: () => void;
  onTogglePause: () => void;
  onSave: () => Promise<boolean>;
  onDiscard: () => void;
};

export function NoteVoiceMemoSheet({
  visible, recording, paused, busy, error, seconds, waveform, theme: t,
  onClose, onStart, onTogglePause, onSave, onDiscard,
}: Props) {
  return (
    <Modal
      accessibilityViewIsModal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={() => { if (!recording && !busy) onClose(); }}
    >
      <View style={styles.root}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close voice memo panel"
          disabled={recording || busy}
          style={[StyleSheet.absoluteFill, styles.backdrop]}
          onPress={onClose}
        />
        <View style={[styles.sheet, { backgroundColor: t.bg, borderColor: t.border, height: Math.min(Dimensions.get("window").height * 0.78, 620) }]}>
          <View style={[styles.handle, { backgroundColor: t.sub + "66" }]} />
          <View style={styles.header}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={[styles.eyebrow, { color: recording ? t.danger : t.accent }]}>VOICE CAPTURE</Text>
              <Text accessibilityRole="header" style={{ color: t.text, fontSize: 21, fontWeight: "800", letterSpacing: -0.35 }}>Voice memo</Text>
              <Text style={{ color: t.sub, fontSize: 12 }}>
                {recording ? "A new thought is being captured" : "Save a moment directly to this note"}
              </Text>
            </View>
            {!recording && !busy && (
              <Pressable accessibilityRole="button" accessibilityLabel="Close voice memo panel" onPress={onClose} style={[styles.close, { backgroundColor: t.sidebar }]}>
                <Ionicons name="close" size={20} color={t.text} />
              </Pressable>
            )}
          </View>

          <View style={styles.hero}>
            <View style={[styles.halo, { borderColor: (recording ? t.danger : t.accent) + "35" }]}>
              <View style={[styles.orb, { backgroundColor: (recording ? t.danger : t.accent) + "16" }]}>
                <View style={[styles.orbInner, { backgroundColor: recording ? t.danger : t.accent }]}>
                  <Ionicons name={recording ? "radio-button-on" : "mic"} size={27} color="#FFFFFF" />
                </View>
              </View>
            </View>
            <Text style={[styles.headline, { color: t.text }]}>
              {recording ? (paused ? "Take a breath" : "We're listening") : "A thought worth keeping"}
            </Text>
            <Text style={[styles.subhead, { color: t.sub }]}>
              {recording
                ? (paused ? "Your memo is safely paused." : "Speak naturally. Your recording stays attached to this note.")
                : "Capture a quick idea, reflection or reminder without leaving your writing."}
            </Text>
          </View>

          {!recording ? (
            <View style={styles.idleActions}>
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel="Start voice memo recording"
                disabled={busy}
                onPress={onStart}
                style={[styles.startButton, { backgroundColor: t.accent, opacity: busy ? 0.72 : 1 }]}
              >
                {busy ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Ionicons name="mic-outline" size={19} color="#FFFFFF" />}
                <Text style={styles.startText}>{busy ? "Preparing microphone…" : "Start recording"}</Text>
                {!busy && <Ionicons name="arrow-forward" size={17} color="#FFFFFF" />}
              </PressableScale>
              {error ? (
                <View style={[styles.error, { backgroundColor: t.danger + "12", borderColor: t.danger + "44" }]}>
                  <Ionicons name="alert-circle-outline" size={16} color={t.danger} />
                  <Text style={{ color: t.danger, fontSize: 12, flex: 1, lineHeight: 17 }}>{error}</Text>
                </View>
              ) : null}
              <View style={styles.privacyHint}>
                <Ionicons name="shield-checkmark-outline" size={15} color={t.sub} />
                <Text style={{ color: t.sub, fontSize: 10, lineHeight: 15, flex: 1 }}>
                  Saved as an audio attachment in this note. Nothing is uploaded.
                </Text>
              </View>
            </View>
          ) : (
            <View style={styles.livePanel}>
              <View style={styles.liveTop}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
                  <View style={[styles.liveDot, { backgroundColor: paused ? t.sub : t.danger }]} />
                  <Text style={{ color: paused ? t.sub : t.danger, fontSize: 10, fontWeight: "800", letterSpacing: 1 }}>
                    {paused ? "PAUSED" : "RECORDING"}
                  </Text>
                </View>
                <Text style={[styles.timer, { color: t.text }]}>
                  {String(Math.floor(seconds / 60)).padStart(2, "0")}:{String(seconds % 60).padStart(2, "0")}
                </Text>
              </View>
              <View style={[styles.wavePanel, { backgroundColor: t.sidebar, borderColor: t.border }]}>
                {Array.from({ length: 34 }, (_, index) => waveform.slice(-34)[index] ?? 0.12).map((value, index) => (
                  <View key={index} style={{
                    width: 3, height: 5 + value * 34, borderRadius: 3,
                    backgroundColor: paused ? t.sub : t.danger,
                    opacity: waveform.length ? 0.45 + value * 0.55 : 0.28,
                  }} />
                ))}
              </View>
              {error ? <Text style={{ color: t.danger, fontSize: 11, marginTop: 9 }}>{error}</Text> : null}
              <View style={styles.buttons}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={paused ? "Resume voice memo recording" : "Pause voice memo recording"}
                  disabled={busy}
                  onPress={onTogglePause}
                  style={[styles.pauseButton, { backgroundColor: t.card, borderColor: t.border, opacity: busy ? 0.55 : 1 }]}
                >
                  <Ionicons name={paused ? "play" : "pause"} size={17} color={t.text} />
                  <Text style={{ color: t.text, fontSize: 12, fontWeight: "700" }}>{paused ? "Resume" : "Pause"}</Text>
                </Pressable>
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel="Save voice memo"
                  disabled={busy}
                  onPress={async () => { if (await onSave()) onClose(); }}
                  style={[styles.saveButton, { backgroundColor: t.accent, opacity: busy ? 0.65 : 1 }]}
                >
                  {busy ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Ionicons name="checkmark-circle-outline" size={18} color="#FFFFFF" />}
                  <Text style={styles.startText}>{busy ? "Saving…" : "Save memo"}</Text>
                </PressableScale>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Discard voice memo recording"
                disabled={busy}
                onPress={() => Alert.alert("Discard this memo?", "This recording will be deleted and not attached to the note.", [
                  { text: "Keep recording", style: "cancel" },
                  { text: "Discard memo", style: "destructive", onPress: () => { onDiscard(); onClose(); } },
                ])}
                style={styles.discardButton}
              >
                <Ionicons name="trash-outline" size={14} color={t.danger} />
                <Text style={{ color: t.danger, fontSize: 11, fontWeight: "700" }}>Discard recording</Text>
              </Pressable>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end" },
  backdrop: { backgroundColor: "rgba(0,0,0,0.52)" },
  sheet: { width: "100%", borderTopLeftRadius: 28, borderTopRightRadius: 28, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10, paddingBottom: 28, overflow: "hidden" },
  handle: { width: 38, height: 4, borderRadius: 2, alignSelf: "center", marginBottom: 12 },
  header: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 18, paddingBottom: 12 },
  eyebrow: { fontSize: 9, fontWeight: "800", letterSpacing: 1.15 },
  close: { width: 42, height: 42, alignItems: "center", justifyContent: "center", borderRadius: 14 },
  hero: { alignItems: "center", paddingHorizontal: 26, paddingTop: 14, paddingBottom: 20, gap: 8 },
  halo: { width: 118, height: 118, borderRadius: 42, borderWidth: 1, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  orb: { width: 92, height: 92, borderRadius: 32, alignItems: "center", justifyContent: "center" },
  orbInner: { width: 64, height: 64, borderRadius: 23, alignItems: "center", justifyContent: "center", shadowColor: "#000000", shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.16, shadowRadius: 10, elevation: 4 },
  headline: { fontSize: 18, fontWeight: "800", letterSpacing: -0.35, textAlign: "center" },
  subhead: { fontSize: 12, lineHeight: 18, textAlign: "center", maxWidth: 300 },
  idleActions: { paddingHorizontal: 18, gap: 12 },
  startButton: { minHeight: 52, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, borderRadius: 16, paddingHorizontal: 16 },
  startText: { color: "#FFFFFF", fontSize: 13, fontWeight: "800" },
  error: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 8 },
  privacyHint: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 4, paddingTop: 3 },
  livePanel: { paddingHorizontal: 18, paddingTop: 2, gap: 12 },
  liveTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  liveDot: { width: 7, height: 7, borderRadius: 4 },
  timer: { fontSize: 31, fontWeight: "800", letterSpacing: 1.1, fontVariant: ["tabular-nums"] },
  wavePanel: { minHeight: 86, borderRadius: 17, borderWidth: StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 3, paddingHorizontal: 10, paddingVertical: 12 },
  buttons: { flexDirection: "row", alignItems: "center", gap: 9 },
  pauseButton: { minHeight: 50, minWidth: 102, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 15, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 13 },
  saveButton: { flex: 1, minHeight: 50, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 15, paddingHorizontal: 12 },
  discardButton: { alignSelf: "center", minHeight: 35, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, paddingHorizontal: 12 },
});
