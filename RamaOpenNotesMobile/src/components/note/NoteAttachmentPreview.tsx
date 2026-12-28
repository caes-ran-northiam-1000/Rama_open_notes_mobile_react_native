import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useEvent } from "expo";
import * as FileSystem from "expo-file-system/legacy";
import { SafeAreaView } from "react-native-safe-area-context";
import { VideoView, useVideoPlayer } from "expo-video";
import { PillScrollView } from "../PillScroll";
import { MarkdownView } from "../MarkdownText";
import { AudioNotePlayer } from "./NoteAudioPlayers";
import { CsvViewer, CodeViewer, JsonViewer } from "./AttachmentPreviews";
import { useTheme } from "../../lib/hooks";
import { isAudioKind, isImageKind, isTextKind, isVideoKind, kindOf } from "../../lib/fileNotes";
import { nowPlaying } from "../../lib/nowPlaying";
import { b64ToBytes } from "../../lib/zip";
import { previewOfficeDocument, type OfficePreview } from "../../lib/officePreview";
import type { NoteFile } from "../../lib/types";
import type { PdfProps } from "react-native-pdf";

const MAX_TEXT_BYTES = 4 * 1024 * 1024;
const MAX_OFFICE_BYTES = 40 * 1024 * 1024;

type PreviewKind = "pdf" | "image" | "audio" | "video" | "text" | "office" | "unsupported";

export function getAttachmentPresentation(file: NoteFile): { kind: PreviewKind; label: string; icon: React.ComponentProps<typeof Ionicons>["name"] } {
  const extension = kindOf(file.name);
  const mime = (file.mime ?? "").toLowerCase();
  if (extension === "pdf" || mime === "application/pdf") return { kind: "pdf", label: "PDF document", icon: "document-text-outline" };
  if (isImageKind(extension) || mime.startsWith("image/")) return { kind: "image", label: "Image", icon: "image-outline" };
  if (isAudioKind(extension) || mime.startsWith("audio/")) return { kind: "audio", label: "Audio", icon: "musical-notes-outline" };
  if (isVideoKind(extension) || mime.startsWith("video/")) return { kind: "video", label: "Video", icon: "videocam-outline" };
  if (["docx", "xlsx", "pptx"].includes(extension)) {
    return {
      kind: "office",
      label: extension === "docx" ? "Word document" : extension === "xlsx" ? "Excel workbook" : "PowerPoint presentation",
      icon: extension === "xlsx" ? "grid-outline" : extension === "pptx" ? "easel-outline" : "document-text-outline",
    };
  }
  if (isTextKind(extension) || mime.startsWith("text/") || ["application/json", "application/xml"].includes(mime)) {
    return { kind: "text", label: extension === "md" || extension === "markdown" ? "Markdown" : "Text & code", icon: "code-slash-outline" };
  }
  return { kind: "unsupported", label: "File", icon: "attach-outline" };
}

export function formatAttachmentSize(size: number): string {
  if (!Number.isFinite(size) || size <= 0) return "Size unavailable";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(size < 10 * 1024 ? 1 : 0)} KB`;
  return `${(size / (1024 * 1024)).toFixed(size < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

type Props = {
  file: NoteFile;
  onClose: () => void;
  onShare: () => void;
  onMore: () => void;
};

export function NoteAttachmentPreview({ file, onClose, onShare, onMore }: Props) {
  const t = useTheme();
  const presentation = getAttachmentPresentation(file);
  const [textContent, setTextContent] = useState<{ path: string; text?: string; error?: string } | null>(null);
  const [officeContent, setOfficeContent] = useState<{ path: string; preview?: OfficePreview; error?: string } | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (presentation.kind === "text") {
      void (async () => {
        try {
          const info = await FileSystem.getInfoAsync(file.path);
          if (!info.exists) throw new Error("This file is no longer available on this device.");
          if (typeof info.size === "number" && info.size > MAX_TEXT_BYTES) {
            throw new Error("This file is too large to preview here. Share it or open it in another app.");
          }
          const text = await FileSystem.readAsStringAsync(file.path);
          if (active) setTextContent({ path: file.path, text: text.slice(0, 500_000) });
        } catch (error) {
          if (active) setTextContent({ path: file.path, error: error instanceof Error ? error.message : "Could not read this file." });
        }
      })();
    } else if (presentation.kind === "office") {
      void (async () => {
        try {
          const info = await FileSystem.getInfoAsync(file.path);
          if (!info.exists) throw new Error("This file is no longer available on this device.");
          if (typeof info.size === "number" && info.size > MAX_OFFICE_BYTES) {
            throw new Error("This Office document is larger than the 40 MB in-app preview limit.");
          }
          const base64 = await FileSystem.readAsStringAsync(file.path, { encoding: FileSystem.EncodingType.Base64 });
          const preview = previewOfficeDocument(file.name, b64ToBytes(base64, MAX_OFFICE_BYTES));
          if (active) setOfficeContent({ path: file.path, preview });
        } catch (error) {
          if (active) setOfficeContent({ path: file.path, error: error instanceof Error ? error.message : "This Office file could not be previewed." });
        }
      })();
    }
    return () => { active = false; };
  }, [file.name, file.path, presentation.kind]);

  useEffect(() => () => {
    if (presentation.kind === "audio" && nowPlaying.get().track?.uri === file.path) nowPlaying.stop();
  }, [file.path, presentation.kind]);

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: t.bg }]} edges={["top", "right", "bottom", "left"]}>
      <View style={[styles.header, { borderBottomColor: t.border }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back to attachments" onPress={onClose} style={styles.headerButton}>
          <Ionicons name="chevron-back" size={23} color={t.text} />
        </Pressable>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ color: t.text, fontSize: 15, fontWeight: "700" }} numberOfLines={1}>{file.name}</Text>
          <Text style={{ color: t.sub, fontSize: 11, marginTop: 2 }}>{presentation.label} · {formatAttachmentSize(file.size)}</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Share attachment" onPress={onShare} style={styles.headerButton}>
          <Ionicons name="share-outline" size={19} color={t.text} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Attachment options" onPress={onMore} style={styles.headerButton}>
          <Ionicons name="ellipsis-horizontal" size={21} color={t.text} />
        </Pressable>
      </View>

      <View style={styles.content}>
        {presentation.kind === "pdf" ? (
          <PdfPreview uri={file.path} onError={() => setPdfError(file.path)} failed={pdfError === file.path} />
        ) : presentation.kind === "image" ? (
          imageError === file.path ? <Unavailable title="Image preview unavailable" detail="This image format isn’t supported by this device. Share it or open it in another app." /> : (
            <Image accessibilityLabel={file.name} source={{ uri: file.path }} style={styles.image} resizeMode="contain" onError={() => setImageError(file.path)} />
          )
        ) : presentation.kind === "audio" ? (
          <View style={styles.audioPreview}>
            <View style={[styles.mediaIcon, { backgroundColor: t.accent + "18" }]}>
              <Ionicons name="musical-notes" size={28} color={t.accent} />
            </View>
            <Text style={{ color: t.text, fontSize: 17, fontWeight: "700", textAlign: "center" }} numberOfLines={2}>{file.name}</Text>
            <Text style={{ color: t.sub, fontSize: 12 }}>Audio attachment</Text>
            <AudioNotePlayer uri={file.path} name={file.name} layout="fullPage" />
          </View>
        ) : presentation.kind === "video" ? (
          <VideoPreview uri={file.path} />
        ) : presentation.kind === "office" ? (
          <OfficeDocument preview={officeContent?.path === file.path ? officeContent.preview : undefined} error={officeContent?.path === file.path ? officeContent.error : undefined} />
        ) : presentation.kind === "text" ? (
          <TextDocument file={file} content={textContent?.path === file.path ? textContent.text : undefined} error={textContent?.path === file.path ? textContent.error : undefined} />
        ) : (
          <Unavailable title="Preview isn’t available for this file" detail="Share this attachment to open it in an app that supports its format." />
        )}
      </View>
    </SafeAreaView>
  );
}

function PdfPreview({ uri, failed, onError }: { uri: string; failed: boolean; onError: () => void }) {
  const t = useTheme();
  if (failed) return <Unavailable title="PDF could not be opened" detail="The file may be damaged or password protected. Share it to open it in another PDF reader." />;
  if (!NativePdf) return <Unavailable title="PDF reader unavailable" detail="Rebuild the app with the PDF viewer included, then try again." />;
  return (
    <NativePdf
      source={{ uri, cache: true }}
      style={styles.pdf}
      trustAllCerts={false}
      onError={onError}
      renderActivityIndicator={() => <ActivityIndicator color={t.accent} />}
    />
  );
}

function loadPdfComponent(): React.ComponentType<PdfProps> | null {
  try {
    // Keep PDF optional for platforms where its native view is not linked.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const module = require("react-native-pdf") as { default?: React.ComponentType<PdfProps> };
    return module.default ?? null;
  } catch {
    return null;
  }
}
const NativePdf = loadPdfComponent();

function VideoPreview({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (videoPlayer) => { videoPlayer.loop = false; });
  const { status, error } = useEvent(player, "statusChange", { status: player.status });
  if (status === "error" || error) {
    return <Unavailable title="This video format can’t be played" detail="Try an MP4 or MOV encoded with a mainstream mobile video codec, or share it to another video player." />;
  }
  return (
    <View style={styles.videoWrap}>
      <VideoView
        accessibilityLabel="Video attachment player"
        style={styles.video}
        player={player}
        nativeControls
        contentFit="contain"
        surfaceType="textureView"
      />
    </View>
  );
}

function TextDocument({ file, content, error }: { file: NoteFile; content?: string; error?: string }) {
  const t = useTheme();
  const extension = kindOf(file.name);
  if (error) return <Unavailable title="Preview unavailable" detail={error} />;
  if (content === undefined) return <Loading />;
  if (!content.trim()) return <Unavailable title="This file is empty" detail="There is no content to show." />;
  if (extension === "csv") return <ScrollView style={styles.fill} contentContainerStyle={styles.nestedPreview}><CsvViewer uri={file.path} /></ScrollView>;
  if (extension === "json") return <ScrollView style={styles.fill} contentContainerStyle={styles.nestedPreview}><JsonViewer uri={file.path} /></ScrollView>;
  if (["js", "jsx", "ts", "tsx", "py", "rb", "go", "rs", "java", "c", "cpp", "h", "css", "html", "htm", "sh", "yml", "yaml", "xml", "sql", "swift", "kt"].includes(extension)) {
    return <ScrollView style={styles.fill} contentContainerStyle={styles.nestedPreview}><CodeViewer uri={file.path} kind={extension} /></ScrollView>;
  }
  if (extension === "md" || extension === "markdown") {
    return <PillScrollView contentContainerStyle={styles.documentContent}><MarkdownView body={content} /></PillScrollView>;
  }
  if (extension === "rtf") {
    const plainText = content
      .replace(/\\'[0-9a-f]{2}/gi, (escape) => String.fromCharCode(parseInt(escape.slice(2), 16)))
      .replace(/\\par[d]?\b\s?/g, "\n")
      .replace(/\\line\b\s?/g, "\n")
      .replace(/\\tab\b\s?/g, "\t")
      .replace(/\\u(-?\d+)\??/g, (_, value: string) => String.fromCharCode(Number(value) & 0xffff))
      .replace(/\\[a-z]+-?\d*\s?/gi, "")
      .replace(/\\[{}\\]/g, (escape) => escape.slice(1))
      .replace(/[{}]/g, "")
      .trim();
    return <ScrollView contentContainerStyle={styles.documentContent}><Text selectable style={{ color: t.text, fontSize: 14, lineHeight: 22 }}>{plainText}</Text></ScrollView>;
  }
  return (
    <ScrollView contentContainerStyle={styles.documentContent}>
      <Text selectable style={{ color: t.text, fontSize: 14, lineHeight: 22 }}>{content}</Text>
    </ScrollView>
  );
}

function OfficeDocument({ preview, error }: { preview?: OfficePreview; error?: string }) {
  const t = useTheme();
  if (error) return <Unavailable title="Office preview unavailable" detail={error} />;
  if (!preview) return <Loading />;
  if (preview.kind === "document") {
    return (
      <ScrollView contentContainerStyle={styles.documentContent}>
        {preview.paragraphs.map((paragraph, index) => (
          <Text key={index} selectable style={{ color: t.text, fontSize: 15, lineHeight: 24, marginBottom: 10 }}>{paragraph}</Text>
        ))}
      </ScrollView>
    );
  }
  if (preview.kind === "presentation") {
    return (
      <ScrollView contentContainerStyle={styles.documentContent}>
        {preview.slides.map((slide) => (
          <View key={slide.title} style={[styles.slideBlock, { borderBottomColor: t.border }]}>
            <Text style={{ color: t.accent, fontSize: 10, fontWeight: "800", letterSpacing: 1 }}>{slide.title.toUpperCase()}</Text>
            {slide.paragraphs.map((paragraph, index) => (
              <Text key={index} selectable style={{ color: t.text, fontSize: 15, lineHeight: 23, marginTop: 9 }}>{paragraph}</Text>
            ))}
          </View>
        ))}
      </ScrollView>
    );
  }
  return (
    <ScrollView contentContainerStyle={styles.sheetList}>
      {preview.sheets.map((sheet) => (
        <View key={sheet.name} style={{ marginBottom: 20 }}>
          <Text style={{ color: t.text, fontSize: 14, fontWeight: "700", marginBottom: 8 }}>{sheet.name}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator>
            <View>
              {sheet.rows.map((row, rowIndex) => (
                <View key={rowIndex} style={{ flexDirection: "row", backgroundColor: rowIndex === 0 ? t.sidebar : t.bg }}>
                  {row.map((cell, cellIndex) => (
                    <Text key={cellIndex} selectable style={{
                      color: t.text,
                      minWidth: 112,
                      maxWidth: 220,
                      paddingHorizontal: 10,
                      paddingVertical: 9,
                      borderBottomWidth: StyleSheet.hairlineWidth,
                      borderColor: t.border,
                      fontSize: 12,
                      fontWeight: rowIndex === 0 ? "700" : "400",
                    }}>{cell}</Text>
                  ))}
                </View>
              ))}
            </View>
          </ScrollView>
        </View>
      ))}
    </ScrollView>
  );
}

function Loading() {
  const t = useTheme();
  return <View style={styles.center}><ActivityIndicator color={t.accent} /><Text style={{ color: t.sub, fontSize: 12, marginTop: 10 }}>Preparing preview…</Text></View>;
}

function Unavailable({ title, detail }: { title: string; detail: string }) {
  const t = useTheme();
  return (
    <View style={styles.center}>
      <View style={[styles.unavailableIcon, { backgroundColor: t.accent + "18" }]}>
        <Ionicons name="document-outline" size={24} color={t.accent} />
      </View>
      <Text style={{ color: t.text, fontSize: 15, fontWeight: "700", textAlign: "center" }}>{title}</Text>
      <Text style={{ color: t.sub, fontSize: 12, lineHeight: 19, textAlign: "center", maxWidth: 300 }}>{detail}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { minHeight: 62, flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  headerButton: { width: 40, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 13 },
  content: { flex: 1, minHeight: 0 },
  fill: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 28, gap: 11 },
  unavailableIcon: { width: 54, height: 54, borderRadius: 18, alignItems: "center", justifyContent: "center", marginBottom: 3 },
  pdf: { flex: 1, width: "100%", backgroundColor: "#E7E9ED" },
  image: { flex: 1, width: "100%", backgroundColor: "#0B0C0F" },
  videoWrap: { flex: 1, minHeight: 0, justifyContent: "center" },
  video: { flex: 1, width: "100%", height: "100%", backgroundColor: "#08090B" },
  audioPreview: { flex: 1, minHeight: 0, alignItems: "center", justifyContent: "center", paddingHorizontal: 18, paddingVertical: 12, gap: 10 },
  mediaIcon: { width: 68, height: 68, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  documentContent: { flexGrow: 1, paddingHorizontal: 16, paddingTop: 18, paddingBottom: 32 },
  nestedPreview: { flexGrow: 1, paddingBottom: 24 },
  sheetList: { flexGrow: 1, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 32 },
  slideBlock: { paddingVertical: 16, minHeight: 130, borderBottomWidth: StyleSheet.hairlineWidth, marginBottom: 4 },
});
