/** Expand {{date}} {{time}} {{weekday}} variables in template bodies. */
export function expandTemplate(body: string, now = new Date()): string {
  const date = now.toLocaleDateString();
  const time = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const weekday = now.toLocaleDateString(undefined, { weekday: "long" });
  return body.replace(/\{\{(date|time|weekday)\}\}/g, (_, k) => ({ date, time, weekday } as any)[k]);
}
