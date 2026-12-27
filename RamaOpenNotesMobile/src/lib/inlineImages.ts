export interface InlineImagePosition {
  imageIndex: number;
  offset: number;
}

export type InlineBodySegment =
  | { type: "text"; key: string; start: number; end: number; text: string }
  | { type: "image"; key: string; imageIndex: number; offset: number };

export interface MarkdownTextProjection {
  text: string;
  sourceOffsets: number[];
}

export function projectMarkdownText(source: string): MarkdownTextProjection {
  const visible: string[] = [];
  const sourceOffsets = [0];
  const delimiters: string[] = [];
  let lineStart = true;
  let inCodeBlock = false;
  const moveBoundary = (offset: number) => { sourceOffsets[sourceOffsets.length - 1] = offset; };
  const appendRange = (start: number, end: number) => {
    moveBoundary(start);
    for (let index = start; index < end; index++) {
      visible.push(source[index]);
      sourceOffsets.push(index + 1);
    }
  };
  const markers = ["**", "~~", "==", "++", "`", "*"];

  for (let index = 0; index < source.length;) {
    if (lineStart) {
      const lineEnd = source.indexOf("\n", index);
      const end = lineEnd < 0 ? source.length : lineEnd;
      const line = source.slice(index, end);
      const fence = /^ {0,3}```/.exec(line);
      if (fence) {
        inCodeBlock = !inCodeBlock;
        moveBoundary(index + line.length);
        index = end;
        lineStart = false;
        continue;
      }
      if (!inCodeBlock) {
        const prefix = /^ {0,3}(?:#{1,6}\s+|>\s?|[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+)/.exec(line)?.[0];
        if (prefix) {
          moveBoundary(index + prefix.length);
          index += prefix.length;
          lineStart = false;
          continue;
        }
      }
    }

    if (!inCodeBlock && source.startsWith("![", index)) {
      const image = /^!\[([^\]\n]*)\]\(([^)\n]+)\)/.exec(source.slice(index));
      if (image) {
        const labelStart = index + 2;
        appendRange(labelStart, labelStart + image[1].length);
        index += image[0].length;
        lineStart = false;
        continue;
      }
    }
    if (!inCodeBlock && source.startsWith("[[", index)) {
      const end = source.indexOf("]]", index + 2);
      if (end >= 0 && !source.slice(index, end).includes("\n")) {
        appendRange(index + 2, end);
        index = end + 2;
        lineStart = false;
        continue;
      }
    }
    if (!inCodeBlock && source[index] === "[") {
      const link = /^\[([^\]\n]+)\]\(([^)\n]*)\)/.exec(source.slice(index));
      if (link) {
        const labelStart = index + 1;
        appendRange(labelStart, labelStart + link[1].length);
        index += link[0].length;
        lineStart = false;
        continue;
      }
    }

    if (!inCodeBlock) {
      const marker = markers.find((candidate) => source.startsWith(candidate, index));
      if (marker) {
        if (delimiters[delimiters.length - 1] === marker) {
          delimiters.pop();
          index += marker.length;
          lineStart = false;
          continue;
        }
        const close = source.indexOf(marker, index + marker.length);
        const newline = source.indexOf("\n", index + marker.length);
        if (close >= 0 && (newline < 0 || close < newline)) {
          delimiters.push(marker);
          moveBoundary(index + marker.length);
          index += marker.length;
          lineStart = false;
          continue;
        }
      }
    }

    visible.push(source[index]);
    sourceOffsets.push(index + 1);
    lineStart = source[index] === "\n";
    index++;
  }
  return { text: visible.join(""), sourceOffsets };
}

export function sourceOffsetFromProjection(projection: MarkdownTextProjection, visibleOffset: number): number {
  return projection.sourceOffsets[Math.max(0, Math.min(projection.text.length, visibleOffset))] ?? 0;
}

export function projectionOffsetFromSource(projection: MarkdownTextProjection, sourceOffset: number): number {
  let visibleOffset = 0;
  for (let index = 0; index < projection.sourceOffsets.length; index++) {
    if (projection.sourceOffsets[index] > sourceOffset) break;
    visibleOffset = index;
  }
  return Math.min(projection.text.length, visibleOffset);
}

export function normalizeInlineImagePositions(
  body: string,
  imageCount: number,
  positions?: InlineImagePosition[],
): InlineImagePosition[] {
  if (positions === undefined) {
    return Array.from({ length: imageCount }, (_, imageIndex) => ({ imageIndex, offset: body.length }));
  }
  const seen = new Set<number>();
  const normalized: InlineImagePosition[] = [];
  for (const position of positions) {
    if (!Number.isSafeInteger(position.imageIndex) || position.imageIndex < 0 ||
        position.imageIndex >= imageCount || seen.has(position.imageIndex) ||
        !Number.isSafeInteger(position.offset) || position.offset < 0 || position.offset > body.length) {
      continue;
    }
    seen.add(position.imageIndex);
    normalized.push({ imageIndex: position.imageIndex, offset: position.offset });
  }
  return normalized.sort((a, b) => a.offset - b.offset);
}

export function inlineBodySegments(body: string, positions: InlineImagePosition[]): InlineBodySegment[] {
  const items: InlineBodySegment[] = [];
  let cursor = 0;
  let textKey = 0;
  for (const position of positions) {
    const { imageIndex, offset } = position;
    const at = Math.max(cursor, Math.min(body.length, offset));
    if (at > cursor || items.length === 0) {
      items.push({
        type: "text",
        key: `text-${textKey++}`,
        start: cursor,
        end: at,
        text: body.slice(cursor, at),
      });
    }
    items.push({
      type: "image",
      key: `image-${imageIndex}`,
      imageIndex,
      offset: at,
    });
    cursor = at;
  }
  if (cursor < body.length || items.length === 0 || items[items.length - 1]?.type === "image") {
    items.push({
      type: "text",
      key: `text-${textKey}`,
      start: cursor,
      end: body.length,
      text: body.slice(cursor),
    });
  }
  return items;
}

export function replaceInlineText(
  body: string,
  positions: InlineImagePosition[],
  start: number,
  end: number,
  replacement: string,
  keepImageAtStart = false,
): { body: string; positions: InlineImagePosition[] } {
  const safeStart = Math.max(0, Math.min(body.length, start));
  const safeEnd = Math.max(safeStart, Math.min(body.length, end));
  const nextBody = body.slice(0, safeStart) + replacement + body.slice(safeEnd);
  const delta = replacement.length - (safeEnd - safeStart);
  const nextPositions = positions.map((position) => ({
    imageIndex: position.imageIndex,
    offset: position.offset < safeStart || (keepImageAtStart && position.offset === safeStart)
      ? position.offset
      : position.offset >= safeEnd ? position.offset + delta : safeStart + replacement.length,
  }));
  return { body: nextBody, positions: nextPositions.sort((a, b) => a.offset - b.offset) };
}

export function insertInlineImages(
  body: string,
  positions: InlineImagePosition[],
  imageIndices: number[],
  offset: number,
): InlineImagePosition[] {
  const at = Math.max(0, Math.min(body.length, offset));
  const inserted = imageIndices.map((imageIndex) => ({ imageIndex, offset: at }));
  const before = positions.filter((position) => position.offset < at);
  const after = positions.filter((position) => position.offset >= at);
  return [...before, ...inserted, ...after].sort((a, b) => a.offset - b.offset);
}

export function moveInlineImage(
  positions: InlineImagePosition[],
  imageIndex: number,
  offset: number,
): InlineImagePosition[] {
  const moved = positions.find((position) => position.imageIndex === imageIndex);
  if (!moved) return positions;
  const at = Math.max(0, offset);
  const others = positions.filter((position) => position.imageIndex !== imageIndex);
  const before = others.filter((position) => position.offset < at);
  const after = others.filter((position) => position.offset >= at);
  return [...before, { imageIndex, offset: at }, ...after].sort((a, b) => a.offset - b.offset);
}
