import { isSafeLinkUrl } from "./safeUrl.ts";

/** Naive HTML → markdown-lite for clipboard paste. Handles common tags; strips the rest. */
export function htmlToMarkdown(html: string): string {
  let s = html;
  // drop head/style/script
  s = s.replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, "");
  // code blocks
  s = s.replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (_, c) => "\n```\n" + decodeEntities(c).replace(/<[^>]+>/g, "").trim() + "\n```\n");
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
  return s.replace(/\n{3,}/g, "\n\n").replace(/[ \t]+\n/g, "\n").trim();
}

function inlineMd(s: string): string {
  return s
    .replace(/<strong[^>]*>([\s\S]*?)<\/strong>/gi, "**$1**")
    .replace(/<b[^>]*>([\s\S]*?)<\/b>/gi, "**$1**")
    .replace(/<em[^>]*>([\s\S]*?)<\/em>/gi, "*$1*")
    .replace(/<i[^>]*>([\s\S]*?)<\/i>/gi, "*$1*")
    .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, "`$1`")
    .replace(/<del[^>]*>([\s\S]*?)<\/del>/gi, "~~$1~~")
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
