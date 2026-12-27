import { isSafeLinkUrl } from "./safeUrl.ts";
import type { InlineImagePosition } from "./inlineImages.ts";

/** HTML → markdown-lite for clipboard paste and the rich-text note editor. */
export function htmlToMarkdown(html: string, options: { preserveEdgeWhitespace?: boolean } = {}): string {
  let s = html;
  // drop head/style/script
  s = s.replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, "");
  s = s.replace(/<h[1-6]\b[^>]*>\s*<\/h[1-6]>/gi, "");
  // code blocks
  s = s.replace(/<codeblock[^>]*>([\s\S]*?)<\/codeblock>/gi, (_, c) =>
    "\n```\n" + decodeEntities(c).replace(/<\/p>\s*<p[^>]*>/gi, "\n").replace(/<\/?p[^>]*>/gi, "").replace(/<[^>]+>/g, "").trim() + "\n```\n");
  s = s.replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (_, c) => "\n```\n" + decodeEntities(c).replace(/<[^>]+>/g, "").trim() + "\n```\n");
  s = s.replace(/<ul\b[^>]*data-type=["']checkbox["'][^>]*>([\s\S]*?)<\/ul>/gi, (_, items: string) =>
    items.replace(/<li\b([^>]*)>([\s\S]*?)<\/li>/gi, (_item, attrs: string, content: string) =>
      `\n- [${/\bchecked\b/i.test(attrs) ? "x" : " "}] ${inlineMd(content).trim()}`));
  // headings
  s = s.replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, l, c) => "\n" + "#".repeat(+l) + " " + inlineMd(c).trim() + "\n");
  // lists
  s = s.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, c) => "\n- " + inlineMd(c).trim());
  s = s.replace(/<\/?(ul|ol)[^>]*>/gi, "\n");
  // blockquote
  s = s.replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (_, c) => "\n> " + inlineMd(c).trim().replace(/\n/g, "\n> ") + "\n");
  // breaks/paragraphs
  s = s.replace(/<br\s*\/?>/gi, "\n");
  s = s.replace(/<\/?(p|div|section|article|tr|table|ul|ol)[^>]*>/gi, "\n");
  s = s.replace(/<\/(td|th)>/gi, " | ");
  // inline
  s = inlineMd(s);
  // strip remaining tags
  s = s.replace(/<[^>]+>/g, "");
  s = decodeEntities(s);
  // tidy blank lines
  const normalized = options.preserveEdgeWhitespace
    ? s.replace(/\n{3,}/g, "\n\n")
    : s.replace(/\n{3,}/g, "\n\n").replace(/[ \t]+\n/g, "\n");
  return options.preserveEdgeWhitespace
    ? normalized.replace(/^\n+|\n+$/g, "")
    : normalized.trim();
}

export function htmlToMarkdownWithImages(
  html: string,
  imageUris: string[],
): { body: string; positions: InlineImagePosition[] } {
  const usedImages = new Set<number>();
  const markers: { token: string; imageIndex: number }[] = [];
  const markedHtml = html.replace(/<img\b[^>]*>/gi, (tag) => {
    const srcMatch = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
    if (!srcMatch) return tag;
    const src = decodeEntities(srcMatch[1] ?? srcMatch[2] ?? srcMatch[3] ?? "");
    const imageIndex = imageUris.findIndex((uri, index) => uri === src && !usedImages.has(index));
    if (imageIndex < 0) return tag;
    usedImages.add(imageIndex);
    const token = `RAMA_NOTE_IMAGE_${markers.length}_END`;
    markers.push({ token, imageIndex });
    return token;
  });

  const markdown = htmlToMarkdown(markedHtml, { preserveEdgeWhitespace: true });
  let cursor = 0;
  let body = "";
  const positions: InlineImagePosition[] = [];
  for (const { token, imageIndex } of markers) {
    const offset = markdown.indexOf(token, cursor);
    if (offset < 0) continue;
    body += markdown.slice(cursor, offset);
    positions.push({ imageIndex, offset: body.length });
    cursor = offset + token.length;
  }
  body += markdown.slice(cursor);
  const leadingNewlines = body.match(/^\n+/)?.[0].length ?? 0;
  const uncollapsedBody = body.slice(leadingNewlines).replace(/\n+$/, "");
  body = uncollapsedBody.replace(/\n{3,}/g, "\n\n");
  return {
    body,
    positions: positions.map((position) => ({
      ...position,
      offset: Math.min(
        body.length,
        uncollapsedBody
          .slice(0, Math.max(0, Math.min(uncollapsedBody.length, position.offset - leadingNewlines)))
          .replace(/\n{3,}/g, "\n\n").length,
      ),
    })),
  };
}

function inlineMd(s: string): string {
  return s
    // The rich editor emits a styled span for custom text highlighting.
    // Preserve that formatting in the app's portable Markdown representation.
    .replace(/<mark\b[^>]*>([\s\S]*?)<\/mark>/gi, "==$1==")
    .replace(/<span\b([^>]*)>([\s\S]*?)<\/span>/gi, (_whole, attrs: string, inner: string) =>
      /background-color\s*:/i.test(attrs) ? `==${inner}==` : inner)
    .replace(/<strong[^>]*>([\s\S]*?)<\/strong>/gi, "**$1**")
    .replace(/<b[^>]*>([\s\S]*?)<\/b>/gi, "**$1**")
    .replace(/<em[^>]*>([\s\S]*?)<\/em>/gi, "*$1*")
    .replace(/<i[^>]*>([\s\S]*?)<\/i>/gi, "*$1*")
    .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, "`$1`")
    .replace(/<del[^>]*>([\s\S]*?)<\/del>/gi, "~~$1~~")
    .replace(/<(?:s|strike)[^>]*>([\s\S]*?)<\/(?:s|strike)>/gi, "~~$1~~")
    .replace(/<u[^>]*>([\s\S]*?)<\/u>/gi, "++$1++")
    .replace(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, label: string) => isSafeLinkUrl(href) ? `[${label}](${href})` : label);
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
}

export function looksLikeHtml(s: string): boolean {
  return /<[a-z][\s\S]*>/i.test(s) && /<\/?(p|div|span|h[1-6]|a|ul|ol|table|b|i|strong|em)\b/i.test(s);
}
