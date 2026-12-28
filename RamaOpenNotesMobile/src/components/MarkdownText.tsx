import React from "react";
import { Text, View, Pressable, StyleSheet, Image, Linking } from "react-native";
import { PillScrollView as ScrollView } from "./PillScroll";
import * as Clipboard from "expo-clipboard";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../lib/hooks";
import { isSafeLinkUrl } from "../lib/safeUrl";
import { latexToText } from "../lib/latex";

const INLINE_RE = /(\*\*[^*]+\*\*|\*[^*\n]+\*|~~[^~\n]+~~|==[^=\n]+==|`[^`]+`|\[\[[^\]]+\]\]|\[[^\]\n]+\]\([^)\n]+\)|\[\^[^\]\n]+\]|\$[^$\n]+\$)/g;

function splitHighlight(p: string, q: string, hiColor: string, kp: string): React.ReactNode {
  if (!q) return p;
  const out: React.ReactNode[] = [];
  const lower = p.toLowerCase();
  let idx = 0, k = 0;
  for (;;) {
    const at = lower.indexOf(q, idx);
    if (at < 0) { out.push(p.slice(idx)); break; }
    if (at > idx) out.push(p.slice(idx, at));
    out.push(<Text key={`${kp}h${k++}`} style={{ backgroundColor: hiColor + "55", fontWeight: "600" }}>{p.slice(at, at + q.length)}</Text>);
    idx = at + q.length;
  }
  return <Text>{out}</Text>;
}

/** Minimal markdown inline: **bold**, *italic*, ~~strike~~, ==mark==, `code`, [[wiki]], [text](url). */
export function renderInline(text: string, keyPrefix = "", query = "", hiColor = "#F59E0B", onWikiLink?: (title: string) => void, linkColor = "#3B82F6"): React.ReactNode[] {
  const parts = text.split(INLINE_RE).filter(Boolean);
  return parts.map((p, i) => {
    const key = `${keyPrefix}${i}`;
    if (p.startsWith("**") && p.endsWith("**") && p.length > 4)
      return <Text key={key} style={{ fontWeight: "700" }}>{p.slice(2, -2)}</Text>;
    if (p.startsWith("~~") && p.endsWith("~~") && p.length > 4)
      return <Text key={key} style={{ textDecorationLine: "line-through" }}>{p.slice(2, -2)}</Text>;
    if (p.startsWith("==") && p.endsWith("==") && p.length > 4)
      return <Text key={key} style={{ backgroundColor: "rgba(250,204,21,0.35)" }}>{renderInline(p.slice(2, -2), `${key}m`, query, hiColor, onWikiLink, linkColor)}</Text>;
    if (p.startsWith("*") && p.endsWith("*") && p.length > 2 && !p.startsWith("**"))
      return <Text key={key} style={{ fontStyle: "italic" }}>{p.slice(1, -1)}</Text>;
    if (p.startsWith("`") && p.endsWith("`") && p.length > 2)
      return <Text key={key} style={styles.code}>{p.slice(1, -1)}</Text>;
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(p);
    if (link && isSafeLinkUrl(link[2]))
      return (
        <Text
          key={key}
          accessibilityRole="link"
          accessibilityLabel={`Open link: ${link[1]}`}
          accessibilityHint="Opens the linked destination"
          style={{ color: linkColor, textDecorationLine: "underline" }}
          onPress={() => Linking.openURL(link[2]).catch(() => {})}
        >
          {link[1]}
        </Text>
      );
    const fnref = /^\[\^([^\]]+)\]$/.exec(p);
    if (fnref)
      return <Text key={key} style={{ fontSize: 10, color: linkColor, fontWeight: "600" }}>[{fnref[1]}]</Text>;
    if (p.startsWith("$") && p.endsWith("$") && p.length > 2)
      return <Text key={key} style={{ fontStyle: "italic", fontFamily: "Georgia" }}>{latexToText(p.slice(1, -1))}</Text>;
    if (p.startsWith("[[") && p.endsWith("]]") && p.length > 4) {
      const title = p.slice(2, -2);
      return onWikiLink ? (
        <Text
          key={key}
          accessibilityRole="link"
          accessibilityLabel={`Open linked note: ${title}`}
          style={{ color: linkColor, fontWeight: "600", textDecorationLine: "underline" }}
          onPress={() => onWikiLink(title)}
        >
          {title}
        </Text>
      ) : (
        <Text key={key} style={{ color: linkColor, fontWeight: "600" }}>{title}</Text>
      );
    }
    // highlight query matches inside plain segments (all occurrences)
    return <Text key={key}>{splitHighlight(p, query.trim().toLowerCase(), hiColor, key)}</Text>;
  });
}

function CodeBlock({ code, language }: { code: string; language: string }) {
  const t = useTheme();
  const codeColor = t.dark ? t.text : "#243247";
  return (
    <View style={[styles.codeBlock, { backgroundColor: t.dark ? t.sidebar : "#F5F7FB", borderColor: t.border }]}>
      <View style={[styles.codeHeader, { borderBottomColor: t.border }]}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 7, flex: 1 }}>
          <Ionicons name="code-slash-outline" size={14} color={t.accent} />
          <Text style={[styles.codeLanguage, { color: t.sub }]}>{(language || "CODE").toUpperCase()}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Copy code"
          accessibilityHint="Copies the entire code block to the clipboard"
          onPress={() => Clipboard.setStringAsync(code).catch(() => {})}
          hitSlop={8}
          style={styles.codeCopy}
        >
          <Ionicons name="copy-outline" size={15} color={t.sub} />
        </Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.codeContent}>
        <Text style={[styles.codeText, { color: codeColor }]} selectable>{code || " "}</Text>
      </ScrollView>
    </View>
  );
}

function isTableRow(l: string) { return l.trim().startsWith("|") && l.trim().endsWith("|"); }
function isTableSep(l: string) { return /^\|[\s:-]+\|/.test(l.trim()); }
function isImageLine(l: string) { return /^!\[[^\]]*\]\([^)]+\)\s*$/.test(l.trim()); }

/** Rich block-level markdown renderer: headings, lists, quotes, code, tables, images, checklists, hr. */
export function MarkdownView({ body, query = "", onToggleCheck, fontSize = 16, focusPara = -1, onWikiLink }: {
  body: string; query?: string; onToggleCheck?: (lineIndex: number, checked: boolean) => void; fontSize?: number; focusPara?: number;
  onWikiLink?: (title: string) => void;
}) {
  const t = useTheme();
  const md = (txt: string, kp: string, q: string = query) => renderInline(txt, kp, q, t.dark ? t.accent : "#F59E0B", onWikiLink, t.accent);
  const base = { color: t.text, fontSize, lineHeight: fontSize * 1.55 } as const;
  const sub = { color: t.sub } as const;
  const lines = body.split("\n");
  const out: React.ReactNode[] = [];
  let paraCount = 0;
  const footDefs = new Map<string, string>();
  let i = 0, key = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) { i++; continue; }

    // footnote definition: [^id]: text
    const fnDef = /^\[\^([^\]\n]+)\]:\s*(.*)$/.exec(trimmed);
    if (fnDef) {
      footDefs.set(fnDef[1], fnDef[2]);
      i++; continue;
    }
    // display math $$...$$
    if (trimmed.startsWith("$$")) {
      const buf: string[] = [];
      if (trimmed.length > 2 && trimmed.endsWith("$$") && trimmed.length > 4) {
        buf.push(trimmed.slice(2, -2).trim()); i++;
      } else {
        i++;
        while (i < lines.length && !lines[i].trim().endsWith("$$")) { buf.push(lines[i]); i++; }
        if (i < lines.length) i++;
      }
      out.push(<Text key={key++} style={[base, { fontFamily: "Georgia", fontStyle: "italic", textAlign: "center", color: t.accent, marginVertical: 8 }]}>{buf.join(" ").trim()}</Text>);
      continue;
    }
    // fenced code block
    if (trimmed.startsWith("```")) {
      const language = trimmed.slice(3).trim().split(/\s+/, 1)[0] || "";
      const buf: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) { buf.push(lines[i]); i++; }
      if (i < lines.length) i++;
      out.push(<CodeBlock key={key++} code={buf.join("\n")} language={language} />);
      continue;
    }
    // standalone image line: ![alt](uri)
    const img = /^!\[([^\]]*)\]\(([^)\s]+)[^)]*\)$/.exec(trimmed);
    if (img) {
      const uri = img[2];
      const isLocal = uri.startsWith("file://") || uri.startsWith("/") || uri.startsWith("content:");
      out.push(
        <View key={key++} style={{ marginVertical: 6 }}>
          <Image
            accessibilityLabel={img[1] || "Image embedded in note"}
            source={{ uri }}
            style={{ width: "100%", height: 200, borderRadius: 10, backgroundColor: t.sidebar }}
            resizeMode="cover"
          />
          {!!img[1] && <Text style={[sub, { fontSize: fontSize - 3, marginTop: 3 }]}>{img[1]}</Text>}
          {!isLocal && <Text style={[sub, { fontSize: fontSize - 3, marginTop: 2 }]}>Remote images may not load offline</Text>}
        </View>
      );
      i++;
      continue;
    }
    // table: header row + separator + body rows
    if (isTableRow(line) && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const header = line.trim().slice(1, -1).split("|").map((c) => c.trim());
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && isTableRow(lines[i])) {
        rows.push(lines[i].trim().slice(1, -1).split("|").map((c) => c.trim()));
        i++;
      }
      out.push(
        <View key={key++} style={{ borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, borderRadius: 8, overflow: "hidden", marginVertical: 8 }}>
          <View style={{ flexDirection: "row", backgroundColor: t.sidebar }}>
            {header.map((c, ci) => <Text key={ci} style={[base, sub, { flex: 1, padding: 8, fontWeight: "700", fontSize: fontSize - 2 }]} numberOfLines={1}>{md(c, `th${key}${ci}`, "")}</Text>)}
          </View>
          {rows.map((r, ri) => (
            <View key={ri} style={{ flexDirection: "row", borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border }}>
              {header.map((_, ci) => <Text key={ci} style={[base, { flex: 1, padding: 8, fontSize: fontSize - 2 }]} numberOfLines={2}>{r[ci] ? md(r[ci], `td${key}${ri}${ci}`, query) : ""}</Text>)}
            </View>
          ))}
        </View>
      );
      continue;
    }
    // headings
    const h = /^(#{1,4})\s+(.*)$/.exec(trimmed);
    if (h) {
      const lvl = h[1].length;
      const size = lvl === 1 ? fontSize * 1.6 : lvl === 2 ? fontSize * 1.35 : lvl === 3 ? fontSize * 1.15 : fontSize;
      out.push(<Text accessibilityRole="header" key={key++} style={[base, { fontSize: size, fontWeight: "800", marginTop: lvl <= 2 ? 14 : 8, marginBottom: 4 }]}>{md(h[2], `h${key}`, query)}</Text>);
      i++;
      continue;
    }
    // horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      out.push(<View key={key++} style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.border, marginVertical: 12 }} />);
      i++;
      continue;
    }
    // blockquote (consecutive > lines)
    if (trimmed.startsWith(">")) {
      const buf: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) { buf.push(lines[i].trim().slice(1).trim()); i++; }
      out.push(
        <View key={key++} style={[styles.quoteCard, { backgroundColor: t.card, borderColor: t.border, borderLeftColor: t.accent }]}>
          <View style={styles.quoteMark}>
            <Ionicons name="chatbox-ellipses-outline" size={16} color={t.accent} />
          </View>
          <Text style={[base, { color: t.text, flex: 1, fontStyle: "italic" }]}>
            {buf.map((l, li) => <Text key={li}>{li > 0 ? "\n" : ""}{md(l, `q${key}${li}`, query)}</Text>)}
          </Text>
        </View>
      );
      continue;
    }
    // checklist / unordered / ordered list item
    const task = /^[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(trimmed);
    const ul = /^[-*•]\s+(.*)$/.exec(trimmed);
    const ol = /^\d+[.)]\s+(.*)$/.exec(trimmed);
    if (task || ul || ol) {
      const buf: { kind: "task" | "ul" | "ol"; text: string; checked?: boolean; line: number }[] = [];
      while (i < lines.length) {
        const l = lines[i].trim();
        const t2 = /^[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(l);
        const u2 = /^[-*•]\s+(.*)$/.exec(l);
        const o2 = /^\d+[.)]\s+(.*)$/.exec(l);
        if (t2) buf.push({ kind: "task", checked: t2[1].toLowerCase() === "x", text: t2[2], line: i });
        else if (u2) buf.push({ kind: "ul", text: u2[1], line: i });
        else if (o2) buf.push({ kind: "ol", text: o2[1], line: i });
        else break;
        i++;
      }
      let n = 0;
      out.push(
        <View key={key++} style={{ marginVertical: 2 }}>
          {buf.map((it, bi) => {
            n = it.kind === "ol" ? n + 1 : n;
            const marker = it.kind === "task"
              ? <Pressable
                  accessibilityRole="checkbox"
                  accessibilityLabel={`Task: ${it.text}`}
                  accessibilityHint={it.checked ? "Marks this task as incomplete" : "Marks this task as complete"}
                  accessibilityState={{ checked: !!it.checked, disabled: !onToggleCheck }}
                  disabled={!onToggleCheck}
                  onPress={() => onToggleCheck?.(it.line, !it.checked)}
                  hitSlop={8}
                  style={{ width: 20, alignItems: "center", marginTop: 2 }}
                >
                  <Ionicons name={it.checked ? "checkbox" : "square-outline"} size={16} color={it.checked ? t.accent : t.sub} />
                </Pressable>
              : <Text style={[base, sub, { width: 22, textAlign: "center" }]}>{it.kind === "ol" ? `${n}.` : "•"}</Text>;
            return (
              <View key={bi} style={{ flexDirection: "row", alignItems: "flex-start", paddingLeft: 4 }}>
                {marker}
                <Text style={[base, { flex: 1, ...(it.kind === "task" && it.checked ? { opacity: 0.5, textDecorationLine: "line-through" as const } : {}) }]}>
                  {md(it.text, `li${key}${bi}`, query)}
                </Text>
              </View>
            );
          })}
        </View>
      );
      continue;
    }
    // paragraph (consecutive plain lines)
    const buf: string[] = [];
    while (i < lines.length) {
      const l = lines[i];
      const lt = l.trim();
      if (!lt || lt.startsWith("```") || lt.startsWith(">") || isImageLine(l) || /^(#{1,4}\s|[-*+]\s|\d+[.)]\s|-{3,}$)/.test(lt) || (isTableRow(l) && i + 1 < lines.length && isTableSep(lines[i + 1]))) break;
      buf.push(l); i++;
    }
    const pIdx = paraCount++;
    out.push(<Text key={key++} style={[base, { marginBottom: 6, opacity: focusPara >= 0 && pIdx !== focusPara ? 0.3 : 1 }]}>{buf.map((l, li) => <Text key={li}>{li > 0 ? "\n" : ""}{md(l, `p${key}${li}`, query)}</Text>)}</Text>);
  }
  if (footDefs.size) {
    out.push(
      <View key={key++} style={{ marginTop: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border, paddingTop: 8 }}>
        {[...footDefs.entries()].map(([fid, ftxt]) => (
          <Text key={fid} style={[base, sub, { fontSize: fontSize - 2, marginBottom: 4 }]}>
            [{fid}]: {ftxt}
          </Text>
        ))}
      </View>
    );
  }
  return <View>{out}</View>;
}

const styles = StyleSheet.create({
  code: { fontFamily: "Menlo", fontSize: 12, backgroundColor: "rgba(127,127,127,0.15)", borderRadius: 4 },
  codeBlock: { borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, marginVertical: 10, overflow: "hidden" },
  codeHeader: { minHeight: 38, flexDirection: "row", alignItems: "center", paddingHorizontal: 13, borderBottomWidth: StyleSheet.hairlineWidth },
  codeLanguage: { fontSize: 9, fontWeight: "800", letterSpacing: 1 },
  codeCopy: { width: 30, height: 30, alignItems: "center", justifyContent: "center", borderRadius: 10 },
  codeContent: { paddingHorizontal: 14, paddingVertical: 13 },
  codeText: { fontFamily: "Menlo", fontSize: 12, lineHeight: 19 },
  quoteCard: { flexDirection: "row", alignItems: "flex-start", gap: 10, borderWidth: StyleSheet.hairlineWidth, borderLeftWidth: 3, borderRadius: 17, paddingHorizontal: 14, paddingVertical: 13, marginVertical: 7, overflow: "hidden" },
  quoteMark: { width: 24, height: 24, borderRadius: 9, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(127,127,127,0.10)", marginTop: 1 },
});
