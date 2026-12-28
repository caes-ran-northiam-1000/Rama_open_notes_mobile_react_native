import React, { useEffect, useState, useSyncExternalStore } from "react";
import { Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { nowPlaying } from "../../lib/nowPlaying";
import { useTheme } from "../../lib/hooks";

type AudioTheme = {
  border: string; text: string; sub: string; accent: string;
};

export function FileAudioPlay({ uri, name, t }: { uri: string; name?: string; t: AudioTheme }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={"Open audio player" + (name ? " for " + name : "")}
      accessibilityHint="Opens the Voice Memos player for this attachment"
      onPress={() => router.push("/voice?note=&uri=" + encodeURIComponent(uri))}
      hitSlop={6}
      style={{ padding: 4 }}
    >
      <Ionicons name="play-circle-outline" size={18} color={t.accent} />
    </Pressable>
  );
}

const formatTime = (seconds: number) => Math.floor(seconds / 60) + ":" + String(Math.floor(seconds % 60)).padStart(2, "0");

export function AudioNotePlayer({ uri, name, layout = "inline" }: { uri: string; name?: string; layout?: "inline" | "fullPage" }) {
  const t = useTheme();
  const playback = useSyncExternalStore(nowPlaying.subscribe, nowPlaying.get);
  const [barWidth, setBarWidth] = useState(0);
  useEffect(() => { nowPlaying.play(uri, name ?? "Voice memo"); }, [uri]); // eslint-disable-line react-hooks/exhaustive-deps

  const fullPage = layout === "fullPage";
  const isCurrent = playback.track?.uri === uri;
  const playing = isCurrent && playback.playing;
  const position = isCurrent ? playback.position : 0;
  const duration = isCurrent ? playback.duration : 0;
  const fraction = duration > 0 ? Math.min(1, position / duration) : 0;

  return (
    <View style={{ flex: 1, alignSelf: fullPage ? "stretch" : undefined, width: fullPage ? "100%" : undefined, alignItems: "center", justifyContent: "center", padding: fullPage ? 24 : 32, gap: 14 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={playing ? "Pause " + (name ?? "audio") : "Play " + (name ?? "audio")}
        accessibilityState={{ selected: playing }}
        onPress={() => nowPlaying.toggle()}
        style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: t.accent, alignItems: "center", justifyContent: "center" }}
      >
        <Ionicons name={playing ? "pause" : "play"} size={30} color={t.accentText} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={"Seek through " + (name ?? "audio")}
        accessibilityHint="Tap along the progress track to move through the audio."
        accessibilityState={{ disabled: duration <= 0 }}
        style={{ width: "100%", height: 26, justifyContent: "center" }}
        onLayout={(event) => setBarWidth(event.nativeEvent.layout.width)}
        onPress={(event) => {
          if (!barWidth || !duration) return;
          const x = Math.min(Math.max(event.nativeEvent.locationX, 0), barWidth);
          nowPlaying.seek((x / barWidth) * duration);
        }}
      >
        <View style={{ height: 4, borderRadius: 2, backgroundColor: t.border, overflow: "hidden" }}>
          <View style={{ height: 4, width: (fraction * 100) + "%", backgroundColor: t.accent }} />
        </View>
      </Pressable>
      {!fullPage && <View style={{ flexDirection: "row", gap: 10 }}>
        {[0.75, 1, 1.25, 1.5, 2].map((speed) => {
          const selected = playback.rate === speed;
          return (
            <Pressable
              key={speed}
              accessibilityRole="button"
              accessibilityLabel={"Playback speed " + speed + " times"}
              accessibilityState={{ selected }}
              onPress={() => nowPlaying.setRate(speed)}
              hitSlop={6}
              style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, borderWidth: 1, borderColor: selected ? t.accent : t.border, backgroundColor: selected ? t.accent + "14" : "transparent" }}
            >
              <Text style={{ color: selected ? t.accent : t.sub, fontSize: 11 }}>{speed}×</Text>
            </Pressable>
          );
        })}
      </View>}
      <Text accessibilityLabel={"Playback position " + formatTime(position) + " of " + formatTime(duration)} style={{ color: t.sub, fontSize: 13, fontVariant: ["tabular-nums"] }}>
        {formatTime(position)} / {formatTime(duration)}
      </Text>
    </View>
  );
}
