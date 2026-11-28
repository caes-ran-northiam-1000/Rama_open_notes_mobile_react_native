const SAFE_SCHEME = /^(https?:|mailto:|tel:)/i;
const URL_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

export function isSafeLinkUrl(value: string): boolean {
  const compact = value.replace(/[\u0000-\u0020]+/g, "");
  return !!compact && !compact.startsWith("//") && SAFE_SCHEME.test(compact) && URL_SCHEME.test(compact);
}

export function isSafeImageUrl(value: string): boolean {
  if (/^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i.test(value)) return true;
  return isSafeLinkUrl(value) && /^https?:/i.test(value.trim()) || value.startsWith("file://") || value.startsWith("content://") || value.startsWith("/");
}
