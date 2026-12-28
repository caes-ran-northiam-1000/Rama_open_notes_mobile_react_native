import { isSafeImageUrl, isSafeLinkUrl } from "./safeUrl.ts";

/** Markdown-lite to semantic HTML for note export. */
export function noteToHtml(title: string, body: string): string {
  const esc = (x: string) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const safeUrl = (url: string): string => isSafeLinkUrl(url) ? esc(url) : "";
  const safeImageUrl = (url: string): string => isSafeImageUrl(url) ? esc(url) : "";
  const inline = (x: string): string => esc(x)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/~~([^~]+)~~/g, "<del>$1</del>")
    .replace(/==([^=]+)==/g, "<mark>$1</mark>")
    .replace(/\+\+([^+]+)\+\+/g, "<u>$1</u>")
    .replace(/\*([^*\n]+)\*/g, "<em>$1</em>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\[([^\]]+)\]\(([^)\s]+)[^)]*\)/g, (_match, label: string, url: string) => {
      const href = safeUrl(url);
      return href ? `<a href="${href}" rel="noopener noreferrer">${label}</a>` : label;
    });
  const lines = body.split("\n");
  const out: string[] = [`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title></head><body>`];
  if (title) out.push(`<h1>${esc(title)}</h1>`);
  let i = 0, inCode = false, codeBuf: string[] = [], inUl = false, inOl = false, inTaskList = false;
  const closeLists = () => {
    if (inUl) { out.push("</ul>"); inUl = false; }
    if (inOl) { out.push("</ol>"); inOl = false; }
    if (inTaskList) { out.push("</ul>"); inTaskList = false; }
  };
  while (i < lines.length) {
    const l = lines[i], t = l.trim();
    if (t.startsWith("```")) {
      if (inCode) { out.push(`<pre><code>${esc(codeBuf.join("\n"))}</code></pre>`); codeBuf = []; inCode = false; }
      else { closeLists(); inCode = true; }
      i++; continue;
    }
    if (inCode) { codeBuf.push(l); i++; continue; }
    const img = /^!\[([^\]]*)\]\(([^)\s]+)[^)]*\)$/.exec(t);
    if (img) {
      closeLists();
      const src = safeImageUrl(img[2]);
      if (src) out.push(`<figure><img src="${src}" alt="${esc(img[1])}"/></figure>`);
      else out.push(`<p>${esc(img[1])}</p>`);
      i++; continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(t);
    if (h) { closeLists(); const lvl = Math.min(6, h[1].length); out.push(`<h${lvl}>${inline(h[2])}</h${lvl}>`); i++; continue; }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(t)) { closeLists(); out.push("<hr/>"); i++; continue; }
    if (t.startsWith(">")) {
      closeLists(); const buf: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) { buf.push(lines[i].trim().slice(1).trim()); i++; }
      out.push(`<blockquote><p>${buf.map(inline).join("<br/>")}</p></blockquote>`); continue;
    }
    const task = /^[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(t);
    const ul = /^[-*•]\s+(.*)$/.exec(t);
    const ol = /^\d+[.)]\s+(.*)$/.exec(t);
    if (task || ul || ol) {
      if (task) {
        if (inUl || inOl) closeLists();
        if (!inTaskList) { out.push('<ul data-type="checkbox">'); inTaskList = true; }
        out.push(`<li${task[1].toLowerCase() === "x" ? " checked" : ""}>${inline(task[2])}</li>`);
      } else if (ul) {
        if (inTaskList || inOl) closeLists();
        if (!inUl) { out.push("<ul>"); inUl = true; }
        out.push(`<li>${inline(ul[1])}</li>`);
      } else {
        if (inTaskList || inUl) closeLists();
        if (!inOl) { out.push("<ol>"); inOl = true; }
        out.push(`<li>${inline(ol![1])}</li>`);
      }
      i++; continue;
    }
    if (t.startsWith("|") && i + 1 < lines.length && /^\|[\s:-]+\|/.test(lines[i + 1].trim())) {
      closeLists();
      const header = t.slice(1, -1).split("|").map((c) => c.trim());
      i += 2; const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|") && lines[i].trim().endsWith("|")) {
        rows.push(lines[i].trim().slice(1, -1).split("|").map((c) => c.trim())); i++;
      }
      out.push("<table><thead><tr>" + header.map((c) => `<th>${inline(c)}</th>`).join("") + "</tr></thead><tbody>" +
        rows.map((r) => "<tr>" + header.map((_, ci) => `<td>${r[ci] ? inline(r[ci]) : ""}</td>`).join("") + "</tr>").join("") + "</tbody></table>");
      continue;
    }
    if (!t) { closeLists(); i++; continue; }
    closeLists();
    const buf: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|[-*+]\s|\d+[.)]\s|>|```)/.test(lines[i].trim()) && !lines[i].trim().startsWith("|")) { buf.push(lines[i]); i++; }
    out.push(`<p>${buf.map(inline).join("<br/>")}</p>`);
  }
  if (inCode) out.push(`<pre><code>${esc(codeBuf.join("\n"))}</code></pre>`);
  closeLists();
  out.push("</body></html>");
  return out.join("\n");
}
