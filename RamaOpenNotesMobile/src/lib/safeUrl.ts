const MAX_LINK_URL_LENGTH = 2_048;
const MAX_IMAGE_URI_LENGTH = 64 * 1024 * 1024;
const CONTROL_OR_SPACE = /[\u0000-\u0020\u007f]/;

function isCleanUri(value: unknown, maxLength: number): value is string {
  return typeof value === "string" &&
    value.length > 0 &&
    value.length <= maxLength &&
    value === value.trim() &&
    !CONTROL_OR_SPACE.test(value) &&
    !value.startsWith("//");
}

/** Allow only web, email, and telephone links; reject malformed and credentialed web URLs. */
export function isSafeLinkUrl(value: string): boolean {
  if (!isCleanUri(value, MAX_LINK_URL_LENGTH)) return false;
  const match = /^([a-z][a-z0-9+.-]*):/i.exec(value);
  if (!match) return false;

  const scheme = match[1].toLowerCase();
  if (scheme === "mailto") {
    const target = value.slice("mailto:".length).split("?")[0];
    return /^[^@<>]+@[^@<>\s]+$/.test(target);
  }

  if (scheme === "tel") {
    const target = value.slice("tel:".length);
    return /^\+?[0-9().-]+(?:;[a-z0-9=.-]+)*$/i.test(target);
  }

  if (scheme !== "http" && scheme !== "https") return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === scheme + ":" &&
      parsed.hostname.length > 0 &&
      !parsed.username &&
      !parsed.password;
  } catch {
    return false;
  }
}

/** Safe sources for React Native images, including app-owned local file URIs. */
export function isSafeImageUrl(value: string): boolean {
  if (!isCleanUri(value, MAX_IMAGE_URI_LENGTH)) return false;

  if (/^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/]+={0,2}$/i.test(value)) return true;
  if (isSafeLinkUrl(value) && /^https?:/i.test(value)) return true;

  if (/^file:\/\//i.test(value)) {
    try {
      const parsed = new URL(value);
      return parsed.protocol === "file:" && (!parsed.hostname || parsed.hostname === "localhost");
    } catch {
      return false;
    }
  }

  if (/^content:\/\//i.test(value)) {
    try {
      const parsed = new URL(value);
      return parsed.protocol === "content:" && parsed.hostname.length > 0;
    } catch {
      return false;
    }
  }

  return value.startsWith("/") && !value.startsWith("//");
}
