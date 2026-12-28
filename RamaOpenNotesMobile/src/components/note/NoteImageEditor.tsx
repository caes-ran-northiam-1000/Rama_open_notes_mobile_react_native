import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  LayoutChangeEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import * as ImageManipulator from "expo-image-manipulator";
import * as FileSystem from "expo-file-system/legacy";
import {
  Canvas,
  Group,
  Image as SkiaImage,
  ImageFormat,
  Path,
  Skia,
  useImage,
  type CanvasRef,
  type SkImage,
} from "@shopify/react-native-skia";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { saveImageToDisk } from "../../lib/fileNotes";

type ThemeColors = {
  bg: string; card: string; sidebar: string; border: string;
  text: string; sub: string; accent: string; danger: string;
};

type Tool = "crop" | "draw";
type NormalizedPoint = { x: number; y: number };
type DoodleStroke = { color: string; width: number; points: NormalizedPoint[] };
type CropRatio = { label: string; ratio: number | null };

type Props = {
  uri: string;
  index: number;
  theme: ThemeColors;
  onClose: () => void;
  onSave: (index: number, uri: string) => Promise<void>;
};

const CROP_RATIOS: CropRatio[] = [
  { label: "Free", ratio: null },
  { label: "Square", ratio: 1 },
  { label: "4:3", ratio: 4 / 3 },
  { label: "16:9", ratio: 16 / 9 },
  { label: "Portrait", ratio: 3 / 4 },
];

const DRAW_COLORS = ["#FFFFFF", "#FF4F69", "#FFD34E", "#3FD5A5", "#56A8FF"];
const TOOL_TABS: { id: Tool; label: string; icon: React.ComponentProps<typeof Ionicons>["name"] }[] = [
  { id: "crop", label: "Crop", icon: "crop-outline" },
  { id: "draw", label: "Draw", icon: "brush-outline" },
];

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function imageFitRect(image: SkImage | null, width: number, height: number) {
  if (!image || width <= 0 || height <= 0) return { x: 0, y: 0, width, height };
  const scale = Math.min(width / image.width(), height / image.height());
  const fittedWidth = image.width() * scale;
  const fittedHeight = image.height() * scale;
  return { x: (width - fittedWidth) / 2, y: (height - fittedHeight) / 2, width: fittedWidth, height: fittedHeight };
}

function makeDoodlePath(stroke: DoodleStroke, rect: { x: number; y: number; width: number; height: number }) {
  if (!stroke.points.length) return "";
  return stroke.points.map((point, index) => {
    const x = (rect.x + point.x * rect.width).toFixed(1);
    const y = (rect.y + point.y * rect.height).toFixed(1);
    return `${index === 0 ? "M" : "L"} ${x} ${y}`;
  }).join(" ");
}

function makePaint() {
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  return paint;
}

function Artwork({
  image, width, height, rect, paint, strokes, output = false,
}: {
  image: SkImage | null;
  width: number;
  height: number;
  rect: { x: number; y: number; width: number; height: number };
  paint: ReturnType<typeof Skia.Paint>;
  strokes: DoodleStroke[];
  output?: boolean;
}) {
  if (!image) return null;
  const strokeRect = output
    ? { x: 0, y: 0, width: image.width(), height: image.height() }
    : rect;
  return (
    <>
      <Group layer={paint}>
        <SkiaImage
          image={image}
          x={rect.x}
          y={rect.y}
          width={rect.width}
          height={rect.height}
          fit="fill"
        />
      </Group>
      {strokes.map((stroke, index) => {
        const path = makeDoodlePath(stroke, strokeRect);
        if (!path) return null;
        const scale = output ? image.width() : rect.width;
        return (
          <Path
            key={`stroke:${index}`}
            path={path}
            color={stroke.color}
            style="stroke"
            strokeWidth={Math.max(output ? 1 : 1.5, stroke.width * scale)}
            strokeCap="round"
            strokeJoin="round"
          />
        );
      })}
    </>
  );
}

function SliderControl({
  label, value, min = -100, max = 100, theme, onChange, suffix = "",
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  suffix?: string;
  theme: ThemeColors;
  onChange: (value: number) => void;
}) {
  const [trackWidth, setTrackWidth] = useState(0);
  const setFromX = (x: number) => {
    if (trackWidth <= 0) return;
    const ratio = clamp(x / trackWidth, 0, 1);
    onChange(Math.round(min + ratio * (max - min)));
  };
  const progress = (value - min) / (max - min);
  return (
    <View style={styles.sliderItem}>
      <View style={styles.sliderHeader}>
        <Text style={[styles.sliderName, { color: theme.text }]}>{label}</Text>
        <Text style={[styles.sliderValue, { color: theme.sub }]}>{value > 0 ? "+" : ""}{value}{suffix}</Text>
      </View>
      <View
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ min, max, now: value }}
        onLayout={(event) => setTrackWidth(event.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderGrant={(event) => setFromX(event.nativeEvent.locationX)}
        onResponderMove={(event) => setFromX(event.nativeEvent.locationX)}
        style={[styles.sliderTrack, { backgroundColor: theme.sidebar }]}
      >
        <View style={[styles.sliderFill, { width: `${clamp(progress, 0, 1) * 100}%`, backgroundColor: theme.accent }]} />
        <View style={[styles.sliderThumb, { left: `${clamp(progress, 0, 1) * 100}%`, backgroundColor: theme.card, borderColor: theme.accent }]} />
      </View>
    </View>
  );
}

export function NoteImageEditor({ uri, index, theme: t, onClose, onSave }: Props) {
  const [workingUri, setWorkingUri] = useState(uri);
  const image = useImage(workingUri);
  const previewCanvas = useRef<CanvasRef>(null);
  const exportCanvas = useRef<CanvasRef>(null);
  const tempUris = useRef(new Set<string>());
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const [tool, setTool] = useState<Tool>("crop");
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [angle, setAngle] = useState(0);
  const [resizePercent, setResizePercent] = useState(100);
  const [selectedCrop, setSelectedCrop] = useState("Free");
  const [drawColor, setDrawColor] = useState(DRAW_COLORS[0]);
  const [strokes, setStrokes] = useState<DoodleStroke[]>([]);
  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const panX = useSharedValue(0);
  const panY = useSharedValue(0);
  const savedPanX = useSharedValue(0);
  const savedPanY = useSharedValue(0);
  const photoRect = useMemo(() => imageFitRect(image, canvasSize.width, canvasSize.height), [image, canvasSize]);
  const paint = useMemo(() => makePaint(), []);
  const exportRect = useMemo(
    () => ({ x: 0, y: 0, width: image?.width() ?? 0, height: image?.height() ?? 0 }),
    [image],
  );

  useEffect(() => () => {
    for (const path of tempUris.current) void FileSystem.deleteAsync(path, { idempotent: true }).catch(() => {});
  }, []);

  /* eslint-disable react-hooks/immutability */
  const resetZoom = useCallback(() => {
    scale.value = 1;
    savedScale.value = 1;
    panX.value = 0;
    panY.value = 0;
    savedPanX.value = 0;
    savedPanY.value = 0;
  }, [panX, panY, savedPanX, savedPanY, savedScale, scale]);

  const pinch = useMemo(() => Gesture.Pinch()
    .enabled(tool !== "draw")
    .onUpdate((event) => {
      scale.value = clamp(savedScale.value * event.scale, 1, 5);
    })
    .onEnd(() => {
      savedScale.value = scale.value;
      if (scale.value <= 1) {
        panX.value = 0;
        panY.value = 0;
        savedPanX.value = 0;
        savedPanY.value = 0;
      }
    }), [panX, panY, savedPanX, savedPanY, savedScale, scale, tool]);

  const pan = useMemo(() => Gesture.Pan()
    .enabled(tool !== "draw")
    .onUpdate((event) => {
      if (scale.value > 1) {
        panX.value = savedPanX.value + event.translationX;
        panY.value = savedPanY.value + event.translationY;
      }
    })
    .onEnd(() => {
      savedPanX.value = panX.value;
      savedPanY.value = panY.value;
    }), [panX, panY, savedPanX, savedPanY, scale, tool]);

  const drawGesture = useMemo(() => Gesture.Pan()
    .enabled(tool === "draw")
    .minDistance(0)
    .runOnJS(true)
    .onBegin((event) => {
      const x = (event.x - photoRect.x) / Math.max(1, photoRect.width);
      const y = (event.y - photoRect.y) / Math.max(1, photoRect.height);
      if (x < 0 || x > 1 || y < 0 || y > 1) return;
      setStrokes((current) => [...current, { color: drawColor, width: 5 / Math.max(photoRect.width, 1), points: [{ x, y }] }]);
    })
    .onUpdate((event) => {
      const x = (event.x - photoRect.x) / Math.max(1, photoRect.width);
      const y = (event.y - photoRect.y) / Math.max(1, photoRect.height);
      if (x < 0 || x > 1 || y < 0 || y > 1) return;
      setStrokes((current) => current.map((stroke, strokeIndex) =>
        strokeIndex === current.length - 1
          ? { ...stroke, points: [...stroke.points, { x, y }] }
          : stroke,
      ));
    }), [drawColor, photoRect, tool]);

  const gesture = useMemo(
    () => tool === "draw" ? drawGesture : Gesture.Simultaneous(pinch, pan),
    [drawGesture, pan, pinch, tool],
  );

  const animatedZoomStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: panX.value },
      { translateY: panY.value },
      { scale: scale.value },
      { rotate: tool === "draw" ? "0deg" : `${angle}deg` },
    ],
  }), [angle, tool]);
  /* eslint-enable react-hooks/immutability */

  const updateCanvasSize = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setCanvasSize({ width, height });
  }, []);

  const applyTransform = useCallback(async (mutate: (context: ImageManipulator.ImageManipulatorContext) => void) => {
    if (!image || busy) return false;
    setBusy(true);
    setError("");
    let context: ImageManipulator.ImageManipulatorContext | null = null;
    let rendered: Awaited<ReturnType<ImageManipulator.ImageManipulatorContext["renderAsync"]>> | null = null;
    try {
      context = ImageManipulator.ImageManipulator.manipulate(workingUri);
      mutate(context);
      rendered = await context.renderAsync();
      const result = await rendered.saveAsync({ format: ImageManipulator.SaveFormat.JPEG, compress: 0.96 });
      if (!result.uri) throw new Error("The image transform returned no file.");
      tempUris.current.add(result.uri);
      setWorkingUri(result.uri);
      resetZoom();
      return true;
    } catch {
      setError("The edit couldn't be applied. Your original image is unchanged.");
      return false;
    } finally {
      rendered?.release();
      context?.release();
      setBusy(false);
    }
  }, [image, busy, workingUri, resetZoom]);

  const applyCrop = useCallback((crop: CropRatio) => {
    setSelectedCrop(crop.label);
    if (!crop.ratio || !image) return;
    const sourceRatio = image.width() / image.height();
    let width = image.width();
    let height = image.height();
    let originX = 0;
    let originY = 0;
    if (sourceRatio > crop.ratio) {
      width = Math.max(1, Math.round(height * crop.ratio));
      originX = Math.round((image.width() - width) / 2);
    } else {
      height = Math.max(1, Math.round(width / crop.ratio));
      originY = Math.round((image.height() - height) / 2);
    }
    void applyTransform((context) => context.crop({ originX, originY, width, height }));
  }, [applyTransform, image]);

  const applyAngle = useCallback(() => {
    if (!angle) return;
    void applyTransform((context) => context.rotate(angle)).then((applied) => {
      if (applied) setAngle(0);
    });
  }, [angle, applyTransform]);

  const rotateBy = useCallback((degrees: number) => {
    if (angle) {
      void applyTransform((context) => context.rotate(angle + degrees));
    } else {
      void applyTransform((context) => context.rotate(degrees));
    }
    setAngle(0);
  }, [angle, applyTransform]);

  const applyResize = useCallback(() => {
    if (!image || resizePercent === 100) return;
    const width = Math.max(1, Math.round(image.width() * resizePercent / 100));
    void applyTransform((context) => context.resize({ width })).then((applied) => {
      if (applied) setResizePercent(100);
    });
  }, [applyTransform, image, resizePercent]);

  const saveEditedImage = useCallback(async () => {
    if (!image || !exportCanvas.current || saving || busy) return;
    setSaving(true);
    setError("");
    try {
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const snapshot = await exportCanvas.current.makeImageSnapshotAsync();
      let encoded = "";
      try {
        encoded = snapshot.encodeToBase64(ImageFormat.JPEG, 94);
      } finally {
        snapshot.dispose?.();
      }
      if (!encoded) throw new Error("The edited image could not be encoded.");
      const savedUri = await saveImageToDisk(encoded, "jpg");
      await onSave(index, savedUri);
      onClose();
    } catch {
      setError("The edited image couldn't be saved. Your gallery image is unchanged.");
    } finally {
      setSaving(false);
    }
  }, [image, saving, busy, onSave, index, onClose]);

  const applyPendingGeometry = useCallback(() => {
    if (angle !== 0) applyAngle();
    else if (resizePercent !== 100) applyResize();
    else void saveEditedImage();
  }, [angle, applyAngle, applyResize, resizePercent, saveEditedImage]);

  const clearEdits = useCallback(() => {
    Alert.alert("Reset edits?", "This returns the editor to the original photo.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Reset",
        style: "destructive",
        onPress: () => {
          setWorkingUri(uri);
          setStrokes([]);
          setAngle(0);
          setResizePercent(100);
          setSelectedCrop("Free");
          setError("");
          resetZoom();
        },
      },
    ]);
  }, [uri, resetZoom]);

  const cropControls = (
    <View style={styles.toolPanel}>
      <Text style={[styles.controlHeading, { color: t.text }]}>Crop and straighten</Text>
      <Text style={[styles.controlHint, { color: t.sub }]}>Choose a frame, rotate in small steps, or resize the image.</Text>
      <Text style={[styles.sectionLabel, { color: t.sub }]}>ASPECT RATIO</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
        {CROP_RATIOS.map((crop) => (
          <ToolChip key={crop.label} label={crop.label} selected={selectedCrop === crop.label} theme={t} onPress={() => applyCrop(crop)} />
        ))}
      </ScrollView>
      <View style={styles.rotateRow}>
        <ToolButton icon="refresh-outline" title="−90°" theme={t} onPress={() => rotateBy(-90)} />
        <View style={{ flex: 1 }}>
          <SliderControl label="Angle" value={angle} min={-45} max={45} suffix="°" theme={t} onChange={setAngle} />
        </View>
        <ToolButton icon="sync-outline" title="+90°" theme={t} onPress={() => rotateBy(90)} />
      </View>
      {angle !== 0 && (
        <Pressable onPress={applyAngle} disabled={busy} style={[styles.applyButton, { backgroundColor: t.accent }]}>
          <Text style={{ color: "#FFFFFF", fontSize: 12, fontWeight: "700" }}>Apply {angle > 0 ? "+" : ""}{angle}° angle</Text>
        </Pressable>
      )}
      <Text style={[styles.sectionLabel, { color: t.sub, marginTop: 12 }]}>RESIZE</Text>
      <View style={styles.resizeRow}>
        {[25, 50, 75, 100].map((percent) => (
          <ToolChip key={percent} label={`${percent}%`} selected={resizePercent === percent} theme={t} onPress={() => setResizePercent(percent)} />
        ))}
        <Pressable onPress={applyResize} disabled={busy || resizePercent === 100} style={[styles.applyButton, { backgroundColor: t.accent, opacity: resizePercent === 100 ? 0.5 : 1 }]}>
          <Text style={{ color: "#FFFFFF", fontSize: 11, fontWeight: "700" }}>Apply</Text>
        </Pressable>
      </View>
    </View>
  );

  const drawControls = (
    <View style={styles.toolPanel}>
      <Text style={[styles.controlHeading, { color: t.text }]}>Doodle on your photo</Text>
      <Text style={[styles.controlHint, { color: t.sub }]}>Draw directly over the image. Pinch zoom is paused while drawing.</Text>
      <View style={styles.drawTools}>
        {DRAW_COLORS.map((color) => (
          <Pressable
            key={color}
            accessibilityRole="button"
            accessibilityLabel={`Doodle color ${color}`}
            accessibilityState={{ selected: drawColor === color }}
            onPress={() => setDrawColor(color)}
            style={[styles.drawColor, { backgroundColor: color, borderColor: drawColor === color ? t.accent : t.border }]}
          />
        ))}
        <View style={{ flex: 1 }} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Undo last doodle"
          disabled={!strokes.length}
          onPress={() => setStrokes((items) => items.slice(0, -1))}
          style={[styles.iconToolButton, { borderColor: t.border, opacity: strokes.length ? 1 : 0.45 }]}
        >
          <Ionicons name="arrow-undo" size={17} color={t.text} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Clear doodles"
          disabled={!strokes.length}
          onPress={() => setStrokes([])}
          style={[styles.iconToolButton, { borderColor: t.border, opacity: strokes.length ? 1 : 0.45 }]}
        >
          <Ionicons name="trash-outline" size={17} color={t.danger} />
        </Pressable>
      </View>
    </View>
  );

  if (!image) {
    return (
      <SafeAreaView style={[styles.screen, { backgroundColor: "#090A0D" }]}>
        <View style={styles.loadingState}>
          <ActivityIndicator color={t.accent} />
          <Text style={{ color: "#FFFFFF", fontSize: 12, marginTop: 10 }}>Opening image editor…</Text>
          <Pressable onPress={onClose} style={styles.loadingClose}><Text style={{ color: "#FFFFFF" }}>Cancel</Text></Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: "#090A0D" }]}>
      <View style={[styles.topBar, { borderBottomColor: "#FFFFFF1A" }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close image editor" onPress={onClose} style={styles.topButton}>
          <Ionicons name="close" size={23} color="#FFFFFF" />
        </Pressable>
        <View style={styles.titleBlock}>
          <Text style={styles.editorTitle}>Edit photo</Text>
          <Text style={styles.editorSubtitle}>{image.width()} × {image.height()}</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Reset image edits" onPress={clearEdits} style={styles.topButton}>
          <Ionicons name="refresh-outline" size={20} color="#FFFFFF" />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={angle !== 0 || resizePercent !== 100 ? "Apply pending geometry edits" : "Save edited image to this note"}
          disabled={saving || busy}
          onPress={applyPendingGeometry}
          style={[styles.saveButton, { backgroundColor: t.accent, opacity: saving || busy ? 0.65 : 1 }]}
        >
          {saving ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Ionicons name="checkmark" size={17} color="#FFFFFF" />}
          <Text style={styles.saveButtonText}>{saving ? "Saving" : angle !== 0 || resizePercent !== 100 ? "Apply" : "Save"}</Text>
        </Pressable>
      </View>

      <View style={styles.previewArea} onLayout={updateCanvasSize}>
        {busy && (
          <View style={styles.busyOverlay}>
            <ActivityIndicator color="#FFFFFF" />
            <Text style={{ color: "#FFFFFF", fontSize: 11, marginTop: 8 }}>Applying edit…</Text>
          </View>
        )}
        <GestureDetector gesture={gesture}>
          <Animated.View style={[styles.zoomSurface, animatedZoomStyle]}>
            <Canvas ref={previewCanvas} style={StyleSheet.absoluteFill}>
              <Artwork image={image} width={canvasSize.width} height={canvasSize.height} rect={photoRect} paint={paint} strokes={strokes} />
            </Canvas>
          </Animated.View>
        </GestureDetector>
        {tool !== "draw" && (
          <View pointerEvents="none" style={styles.zoomHint}>
            <Ionicons name="expand-outline" size={13} color="#FFFFFF" />
            <Text style={styles.zoomHintText}>Pinch to zoom</Text>
          </View>
        )}
        {error ? (
          <View style={styles.errorToast}>
            <Ionicons name="alert-circle-outline" size={15} color="#FFFFFF" />
            <Text style={styles.errorToastText}>{error}</Text>
          </View>
        ) : null}
      </View>

      <View style={[styles.toolTabs, { borderTopColor: "#FFFFFF1A", borderBottomColor: "#FFFFFF1A" }]}>
        {TOOL_TABS.map((tab) => {
          const selected = tool === tab.id;
          return (
            <Pressable
              key={tab.id}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => { setTool(tab.id); if (tab.id === "draw") resetZoom(); }}
              style={[styles.toolTab, selected && { borderBottomColor: t.accent, borderBottomWidth: 2 }]}
            >
              <Ionicons name={tab.icon} size={17} color={selected ? t.accent : "#FFFFFFA0"} />
              <Text style={{ color: selected ? "#FFFFFF" : "#FFFFFFA0", fontSize: 10, fontWeight: selected ? "700" : "500" }}>{tab.label}</Text>
            </Pressable>
          );
        })}
      </View>

      <View style={[styles.controlArea, { backgroundColor: t.bg }]}>
        {tool === "crop" ? cropControls : drawControls}
      </View>

      <Canvas
        ref={exportCanvas}
        pointerEvents="none"
        android={{ surfaceType: "TextureView" }}
        style={{ position: "absolute", left: -5000, top: 0, width: image.width(), height: image.height(), opacity: 0 }}
      >
        <Artwork image={image} width={image.width()} height={image.height()} rect={exportRect} paint={paint} strokes={strokes} output />
      </Canvas>
    </SafeAreaView>
  );
}

function ToolChip({
  label, selected, theme, onPress,
}: { label: string; selected: boolean; theme: ThemeColors; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.toolChip, { borderColor: selected ? theme.accent : theme.border, backgroundColor: selected ? theme.accent + "18" : theme.card }]}
    >
      <Text style={{ color: selected ? theme.accent : theme.text, fontSize: 11, fontWeight: selected ? "700" : "600" }}>{label}</Text>
    </Pressable>
  );
}

function ToolButton({
  icon, title, theme, onPress,
}: { icon: React.ComponentProps<typeof Ionicons>["name"]; title: string; theme: ThemeColors; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[styles.rotateButton, { borderColor: theme.border }]}>
      <Ionicons name={icon} size={17} color={theme.text} />
      <Text style={{ color: theme.text, fontSize: 10, fontWeight: "700" }}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  topBar: { minHeight: 54, flexDirection: "row", alignItems: "center", paddingHorizontal: 12, gap: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  topButton: { width: 38, height: 40, alignItems: "center", justifyContent: "center" },
  titleBlock: { flex: 1, gap: 2 },
  editorTitle: { color: "#FFFFFF", fontSize: 14, fontWeight: "800" },
  editorSubtitle: { color: "#FFFFFF90", fontSize: 9 },
  saveButton: { minWidth: 70, height: 36, borderRadius: 11, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, paddingHorizontal: 11 },
  saveButtonText: { color: "#FFFFFF", fontSize: 12, fontWeight: "800" },
  previewArea: { flex: 1, minHeight: 150, overflow: "hidden", alignItems: "center", justifyContent: "center", backgroundColor: "#090A0D" },
  zoomSurface: { position: "absolute", top: 0, bottom: 0, left: 0, right: 0 },
  zoomHint: { position: "absolute", right: 12, bottom: 12, flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: "#00000088", borderRadius: 10, paddingHorizontal: 9, paddingVertical: 6 },
  zoomHintText: { color: "#FFFFFF", fontSize: 9, fontWeight: "600" },
  busyOverlay: { position: "absolute", top: 0, bottom: 0, left: 0, right: 0, zIndex: 3, alignItems: "center", justifyContent: "center", backgroundColor: "#00000090" },
  errorToast: { position: "absolute", left: 14, right: 14, top: 12, zIndex: 4, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "#9B2C39", borderRadius: 12, padding: 11 },
  errorToastText: { color: "#FFFFFF", fontSize: 11, flex: 1, lineHeight: 15 },
  toolTabs: { minHeight: 55, flexDirection: "row", borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth },
  toolTab: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderBottomWidth: 2, borderBottomColor: "transparent" },
  controlArea: { minHeight: 196, maxHeight: 290 },
  toolPanel: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 16, gap: 10 },
  controlHeading: { fontSize: 14, fontWeight: "800" },
  controlHint: { fontSize: 10, lineHeight: 15, marginTop: -5 },
  sectionLabel: { fontSize: 9, fontWeight: "800", letterSpacing: 0.8, marginTop: 3 },
  chipsRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 1 },
  toolChip: { minHeight: 34, borderWidth: StyleSheet.hairlineWidth, borderRadius: 11, paddingHorizontal: 12, alignItems: "center", justifyContent: "center" },
  rotateRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  rotateButton: { minWidth: 48, height: 42, borderWidth: StyleSheet.hairlineWidth, borderRadius: 11, alignItems: "center", justifyContent: "center", gap: 1 },
  applyButton: { minHeight: 32, borderRadius: 9, alignItems: "center", justifyContent: "center", paddingHorizontal: 11 },
  resizeRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  sliderItem: { marginTop: 8, marginBottom: 3 },
  sliderHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 7 },
  sliderName: { fontSize: 11, fontWeight: "600" },
  sliderValue: { fontSize: 10, fontVariant: ["tabular-nums"] },
  sliderTrack: { height: 5, borderRadius: 3, justifyContent: "center" },
  sliderFill: { position: "absolute", left: 0, top: 0, bottom: 0, borderRadius: 3 },
  sliderThumb: { position: "absolute", width: 15, height: 15, borderRadius: 8, borderWidth: 2, marginLeft: -7.5, top: -5 },
  drawTools: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 8 },
  drawColor: { width: 26, height: 26, borderRadius: 13, borderWidth: 2 },
  iconToolButton: { width: 36, height: 36, borderRadius: 11, borderWidth: StyleSheet.hairlineWidth, alignItems: "center", justifyContent: "center" },
  loadingState: { flex: 1, alignItems: "center", justifyContent: "center" },
  loadingClose: { marginTop: 18, paddingHorizontal: 18, paddingVertical: 10 },
});
