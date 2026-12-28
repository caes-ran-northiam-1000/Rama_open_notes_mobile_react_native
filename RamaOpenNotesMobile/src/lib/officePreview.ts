import { unzipSync, type Unzipped } from "fflate";

const MAX_OFFICE_XML_ENTRY_BYTES = 4 * 1024 * 1024;

export type OfficePreview =
  | { kind: "document"; paragraphs: string[] }
  | { kind: "workbook"; sheets: { name: string; rows: string[][] }[] }
  | { kind: "presentation"; slides: { title: string; paragraphs: string[] }[] };

function decodeXml(text: string): string {
  return text
    .replace(/<[^>]*>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, value: string) => String.fromCodePoint(Number(value)))
    .replace(/&#x([\da-f]+);/gi, (_, value: string) => String.fromCodePoint(parseInt(value, 16)))
    .replace(/&amp;/g, "&");
}

function readXmlEntries(bytes: Uint8Array, shouldRead: (name: string) => boolean): Unzipped {
  return unzipSync(bytes, {
    filter: (entry) =>
      shouldRead(entry.name) &&
      entry.originalSize <= MAX_OFFICE_XML_ENTRY_BYTES &&
      !entry.name.split("/").includes(".."),
  });
}

function xml(entries: Unzipped, path: string): string {
  const bytes = entries[path];
  return bytes ? new TextDecoder().decode(bytes) : "";
}

function textTags(source: string, tag: string): string[] {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const matches = source.matchAll(new RegExp(`<${escaped}\\b[^>]*>([\\s\\S]*?)<\\/${escaped}>`, "g"));
  return [...matches].map((match) => decodeXml(match[1]));
}

function documentParagraphs(source: string, tag: "w:p" | "a:p"): string[] {
  const escaped = tag.replace(":", "\\:");
  const paragraphs = source.matchAll(new RegExp(`<${escaped}\\b[^>]*>([\\s\\S]*?)<\\/${escaped}>`, "g"));
  return [...paragraphs]
    .map((match) => textTags(match[1], tag.startsWith("w:") ? "w:t" : "a:t").join(""))
    .filter((paragraph) => paragraph.trim().length > 0);
}

function parseDocx(bytes: Uint8Array): OfficePreview {
  const entries = readXmlEntries(bytes, (name) => name === "word/document.xml");
  const paragraphs = documentParagraphs(xml(entries, "word/document.xml"), "w:p");
  if (!paragraphs.length) throw new Error("This Word document has no readable text.");
  return { kind: "document", paragraphs };
}

function columnIndex(reference: string): number {
  const letters = /^([A-Z]+)/i.exec(reference)?.[1]?.toUpperCase() ?? "";
  let index = 0;
  for (const letter of letters) index = index * 26 + letter.charCodeAt(0) - 64;
  return Math.max(0, index - 1);
}

function parseXlsx(bytes: Uint8Array): OfficePreview {
  const entries = readXmlEntries(bytes, (name) =>
    name === "xl/workbook.xml" ||
    name === "xl/_rels/workbook.xml.rels" ||
    name === "xl/sharedStrings.xml" ||
    /^xl\/worksheets\/sheet\d+\.xml$/.test(name),
  );
  const workbook = xml(entries, "xl/workbook.xml");
  const relationships = xml(entries, "xl/_rels/workbook.xml.rels");
  const shared = textTags(xml(entries, "xl/sharedStrings.xml"), "t");
  const relationTargets = new Map(
    [...relationships.matchAll(/<Relationship\b[^>]*\bId="([^"]+)"[^>]*\bTarget="([^"]+)"/g)]
      .map((match) => [match[1], match[2]] as const),
  );
  const sheets = [...workbook.matchAll(/<sheet\b([^>]*)\/?>/g)].map((match, sheetIndex) => {
    const attributes = match[1];
    const name = /\bname="([^"]*)"/.exec(attributes)?.[1] ?? `Sheet ${sheetIndex + 1}`;
    const relationId = /\br:id="([^"]+)"/.exec(attributes)?.[1];
    const target = relationId ? relationTargets.get(relationId) : undefined;
    const path = target
      ? target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\/+/, "")}`
      : `xl/worksheets/sheet${sheetIndex + 1}.xml`;
    const worksheet = xml(entries, path);
    const rows: string[][] = [];
    for (const rowMatch of worksheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const row: string[] = [];
      for (const cellMatch of rowMatch[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
        const reference = /\br="([^"]+)"/.exec(cellMatch[1])?.[1] ?? "";
        const type = /\bt="([^"]+)"/.exec(cellMatch[1])?.[1];
        const raw = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(cellMatch[2])?.[1] ?? "";
        const inline = textTags(cellMatch[2], "t").join("");
        const value = type === "s"
          ? shared[Number(raw)] ?? ""
          : type === "inlineStr"
            ? inline
            : decodeXml(raw);
        row[columnIndex(reference)] = value;
      }
      if (row.some((cell) => cell !== undefined)) rows.push(row);
    }
    return { name: decodeXml(name), rows };
  });
  if (!sheets.length || sheets.every((sheet) => sheet.rows.length === 0)) {
    throw new Error("This spreadsheet has no readable worksheets.");
  }
  return { kind: "workbook", sheets };
}

function parsePptx(bytes: Uint8Array): OfficePreview {
  const entries = readXmlEntries(bytes, (name) => /^ppt\/slides\/slide\d+\.xml$/.test(name));
  const slides = Object.keys(entries)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => Number(/slide(\d+)\.xml$/.exec(a)?.[1]) - Number(/slide(\d+)\.xml$/.exec(b)?.[1]))
    .map((name, index) => {
      const paragraphs = documentParagraphs(xml(entries, name), "a:p");
      return { title: `Slide ${index + 1}`, paragraphs };
    })
    .filter((slide) => slide.paragraphs.length > 0);
  if (!slides.length) throw new Error("This presentation has no readable slide text.");
  return { kind: "presentation", slides };
}

export function previewOfficeDocument(name: string, bytes: Uint8Array): OfficePreview {
  const extension = name.split(".").pop()?.toLowerCase();
  if (extension === "docx") return parseDocx(bytes);
  if (extension === "xlsx") return parseXlsx(bytes);
  if (extension === "pptx") return parsePptx(bytes);
  throw new Error("This Office document format is not supported for in-app preview.");
}
