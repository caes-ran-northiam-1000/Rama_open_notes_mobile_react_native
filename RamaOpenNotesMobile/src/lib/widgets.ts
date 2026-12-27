import type { NoteWidget, NoteWidgetTask } from "./types";

export function extractInlineWidgets(body: string, createId: () => string): { body: string; widgets: NoteWidget[] } {
  const lines = body.split("\n");
  const content: string[] = [];
  const widgets: NoteWidget[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed === "::date::") {
      widgets.push({ id: createId(), type: "date" });
      i++;
      continue;
    }
    if (trimmed === "::tasks::") {
      const items: NoteWidgetTask[] = [];
      let end = i + 1;
      while (end < lines.length) {
        const match = lines[end].match(/^- \[([ xX])\]\s?(.*)$/);
        if (!match) break;
        items.push({ id: createId(), text: match[2], done: match[1].toLowerCase() === "x" });
        end++;
      }
      const hasEnd = lines[end]?.trim() === "::end::";
      if (items.length || hasEnd) {
        if (hasEnd) end++;
        widgets.push({ id: createId(), type: "tasks", items });
        i = end;
        continue;
      }
    }
    if (trimmed.startsWith("::link::")) {
      widgets.push({ id: createId(), type: "link", url: trimmed.slice("::link::".length).trim() });
      i++;
      continue;
    }
    if (trimmed.startsWith("::code") && trimmed.endsWith("::")) {
      let end = i + 1;
      while (end < lines.length && lines[end].trim() !== "::end::") end++;
      if (end < lines.length) {
        const lang = trimmed.slice("::code".length).replace(/^::/, "").replace(/::$/, "").trim();
        widgets.push({ id: createId(), type: "code", lang, code: lines.slice(i + 1, end).join("\n") });
        i = end + 1;
        continue;
      }
    }
    content.push(line);
    i++;
  }

  return { body: content.join("\n").replace(/\n{3,}/g, "\n\n").replace(/^\n+|\n+$/g, ""), widgets };
}
