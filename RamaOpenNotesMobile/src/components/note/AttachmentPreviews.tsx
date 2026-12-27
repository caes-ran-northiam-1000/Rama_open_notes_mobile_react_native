import React, { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as FileSystem from "expo-file-system/legacy";
import { PillScrollView as ScrollView } from "../PillScroll";
import { parseCsv } from "../../lib/csv";
import { getTokenColor, tokenizeCode } from "../../lib/syntaxHighlight";
import { useTheme } from "../../lib/hooks";

type TextPreviewResult = { text: string; error?: string };
type PreviewTheme = ReturnType<typeof useTheme>;
const MAX_TEXT_PREVIEW_BYTES = 4 * 1024 * 1024;

async function readText(uri: string): Promise<TextPreviewResult> {
  try {
    const info = await FileSystem.getInfoAsync(uri);
    if (!info.exists) return { text: "", error: "This attachment could not be found on this device." };
    const size = (info as { size?: number }).size;
    if (typeof size === "number" && size > MAX_TEXT_PREVIEW_BYTES) {
      return { text: "", error: "This file is larger than the 4 MB preview limit. Export it or open it in another app to view the full file." };
    }
    return { text: await FileSystem.readAsStringAsync(uri) };
  } catch {
    return { text: "", error: "Rama Notes could not read this attachment. The file may have been moved or damaged." };
  }
}

function FilePreviewMessage({ message, t }: { message: string; t: PreviewTheme }) {
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 28, gap: 10 }}>
      <View style={{ width: 48, height: 48, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: t.danger + "14" }}>
        <Ionicons name="document-text-outline" size={23} color={t.danger} />
      </View>
      <Text style={{ color: t.text, fontSize: 15, fontWeight: "700", textAlign: "center" }}>Preview unavailable</Text>
      <Text style={{ color: t.sub, fontSize: 12, lineHeight: 18, textAlign: "center", maxWidth: 310 }}>{message}</Text>
    </View>
  );
}

export function CsvViewer({ uri }: { uri: string }) {
  const t = useTheme();
  const [preview, setPreview] = useState<{ uri: string; rows?: string[][]; error?: string } | null>(null);
  useEffect(() => {
    let active = true;
    void readText(uri).then((result) => {
      if (!active) return;
      if (result.error) {
        setPreview({ uri, error: result.error });
        return;
      }
      try {
        setPreview({ uri, rows: parseCsv(result.text) });
      } catch (error) {
        setPreview({
          uri,
          error: error instanceof Error && error.message.includes("preview limit")
            ? error.message
            : "This CSV contains an incomplete or malformed quoted field, so it cannot be shown safely.",
        });
      }
    });
    return () => { active = false; };
  }, [uri]);

  const current = preview?.uri === uri ? preview : null;
  if (!current) return <ActivityIndicator color={t.accent} />;
  if (current.error) return <FilePreviewMessage message={current.error} t={t} />;
  const rows = current.rows ?? [];
  if (rows.length === 0) return <FilePreviewMessage message="This CSV file is empty." t={t} />;
  return (
    <ScrollView horizontal contentContainerStyle={{ padding: 12 }}>
      <View>
        {rows.map((row, rowIndex) => (
          <View key={rowIndex} style={{ flexDirection: "row", borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.border }}>
            {row.map((cell, cellIndex) => (
              <Text key={cellIndex} style={{
                color: rowIndex === 0 ? t.accent : t.text,
                fontSize: 12, fontFamily: "Menlo", padding: 6, minWidth: 90,
                borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: t.border,
                fontWeight: rowIndex === 0 ? "700" : "400",
              }} numberOfLines={1}>{cell}</Text>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

export function JsonViewer({ uri }: { uri: string }) {
  const t = useTheme();
  const [preview, setPreview] = useState<{ uri: string; text?: string; error?: string } | null>(null);
  useEffect(() => {
    let active = true;
    void readText(uri).then((result) => {
      if (!active) return;
      if (result.error) {
        setPreview({ uri, error: result.error });
        return;
      }
      try { setPreview({ uri, text: JSON.stringify(JSON.parse(result.text), null, 2) }); }
      catch { setPreview({ uri, text: result.text }); }
    });
    return () => { active = false; };
  }, [uri]);

  const current = preview?.uri === uri ? preview : null;
  if (!current) return <ActivityIndicator color={t.accent} />;
  if (current.error) return <FilePreviewMessage message={current.error} t={t} />;
  const txt = current.text ?? "";
  if (!txt.trim()) return <FilePreviewMessage message="This JSON file is empty." t={t} />;
  return <ScrollView horizontal contentContainerStyle={{ padding: 12 }}><Text style={{ color: t.text, fontSize: 12, fontFamily: "Menlo" }}>{txt}</Text></ScrollView>;
}

const CODE_RE = /(\/\/[^\n]*|#[^\n]*|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\b\d+\b|\b(?:const|let|var|function|return|if|else|for|while|import|export|from|class|def|try|catch|async|await|new|true|false|null|undefined|SELECT|FROM|WHERE|INSERT|INTO|VALUES)\b)/g;
const LANG_BY_EXT: Record<string, string> = {
  js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript",
  ts: "typescript", tsx: "typescript", py: "python", java: "java", css: "css", htm: "html", html: "html",
};

export function CodeViewer({ uri, kind }: { uri: string; kind?: string }) {
  const t = useTheme();
  const [preview, setPreview] = useState<{ uri: string; text?: string; error?: string } | null>(null);
  useEffect(() => {
    let active = true;
    void readText(uri).then((result) => {
      if (!active) return;
      setPreview(result.error ? { uri, error: result.error } : { uri, text: result.text });
    });
    return () => { active = false; };
  }, [uri]);

  const current = preview?.uri === uri ? preview : null;
  if (!current) return <ActivityIndicator color={t.accent} />;
  if (current.error) return <FilePreviewMessage message={current.error} t={t} />;
  const txt = current.text ?? "";
  if (!txt.trim()) return <FilePreviewMessage message="This code file is empty." t={t} />;

  const extension = (kind ?? uri.split(".").pop() ?? "").toLowerCase();
  const language = LANG_BY_EXT[extension];
  const dark = t.dark === true;
  const nodes: React.ReactNode[] = [];

  if (language) {
    let line = 1;
    const pushLineNo = (key: string) => nodes.push(<Text key={key} style={{ color: t.sub, marginRight: 10 }}>{String(line++).padStart(3)}</Text>);
    pushLineNo("ln0");
    tokenizeCode(txt, language).forEach((token, tokenIndex) => {
      const color = getTokenColor(token.type, dark ? "dark" : "light");
      const segments = token.value.split("\n");
      segments.forEach((segment, segmentIndex) => {
        if (segmentIndex > 0) {
          nodes.push("\n");
          pushLineNo("ln" + tokenIndex + "_" + segmentIndex);
        }
        if (segment) nodes.push(<Text key={"t" + tokenIndex + "_" + segmentIndex} style={{ color }}>{segment}</Text>);
      });
    });
  } else {
    let line = 1;
    txt.split("\n").forEach((lineText, lineIndex) => {
      nodes.push(<Text key={"r" + lineIndex} style={{ color: t.sub, marginRight: 10 }}>{String(line++).padStart(3)}</Text>);
      lineText.split(CODE_RE).forEach((part, partIndex) => {
        const isKeyword = /^(const|let|var|function|return|if|else|for|while|import|export|from|class|def|try|catch|async|await|new|true|false|null|undefined|SELECT|FROM|WHERE|INSERT|INTO|VALUES)$/.test(part);
        const isString = /^["']/.test(part);
        const isComment = /^[/#]/.test(part);
        const isNumber = /^\d+$/.test(part);
        nodes.push(<Text key={"p" + lineIndex + "_" + partIndex} style={{ color: isKeyword ? "#C084FC" : isString ? "#4ADE80" : isComment ? "#9CA3AF" : isNumber ? "#FBBF24" : t.text }}>{part}</Text>);
      });
      nodes.push("\n");
    });
  }

  return <ScrollView horizontal contentContainerStyle={{ padding: 12 }}>
    <Text style={{ fontFamily: "Menlo", fontSize: 12, lineHeight: 18, color: t.text }}>{nodes}</Text>
  </ScrollView>;
}
