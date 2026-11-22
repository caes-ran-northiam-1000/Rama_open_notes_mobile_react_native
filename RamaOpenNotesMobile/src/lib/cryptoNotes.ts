import CryptoJS from "crypto-js";

/** Generate a device salt for PIN hashing (stored in prefs.pinSalt by the store). */
export function newPinSalt(): string {
  return CryptoJS.lib.WordArray.random(16).toString();
}

/** Salted SHA-256 passcode hash. */
export async function hashPasscode(pin: string, salt: string): Promise<string> {
  const { CryptoDigestAlgorithm, digestStringAsync } = await import("expo-crypto");
  return digestStringAsync(CryptoDigestAlgorithm.SHA256, `rama:${salt}:${pin}`);
}

/** Legacy unsalted hash — verifies pre-salt hashes during migration. */
export async function legacyHashPasscode(pin: string): Promise<string> {
  const { CryptoDigestAlgorithm, digestStringAsync } = await import("expo-crypto");
  return digestStringAsync(CryptoDigestAlgorithm.SHA256, "rama:" + pin);
}

const ENC_PREFIX = "enc:v1:";

function encKey(pinHash: string): string {
  return CryptoJS.SHA256(`noteenc:${pinHash}`).toString();
}

/** AES-encrypt a string for at-rest storage of locked notes. */
export function encryptField(plain: string, pinHash: string): string {
  if (!pinHash || !plain) return plain;
  const iv = CryptoJS.lib.WordArray.random(16);
  const cipher = CryptoJS.AES.encrypt(plain, encKey(pinHash), { iv }).toString();
  return ENC_PREFIX + iv.toString() + ":" + cipher;
}

export function isEncrypted(v: string): boolean { return typeof v === "string" && v.startsWith(ENC_PREFIX); }

export function decryptField(v: string, pinHash: string): string {
  if (!isEncrypted(v)) return v;
  try {
    const [ivB64, cipher] = v.slice(ENC_PREFIX.length).split(":");
    const bytes = CryptoJS.AES.decrypt(cipher, encKey(pinHash), { iv: CryptoJS.enc.Base64.parse(ivB64) });
    const out = bytes.toString(CryptoJS.enc.Utf8);
    return out || v;
  } catch { return v; }
}
