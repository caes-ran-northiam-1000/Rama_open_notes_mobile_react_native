import CryptoJS from "crypto-js";

/** Generate a device salt for PIN hashing (stored in prefs.pinSalt by the store). */
export function newPinSalt(): string {
  return CryptoJS.lib.WordArray.random(16).toString();
}

// ---- passcode / PIN hashing ----
// Format v2: "pbkdf2$<iterations>$<hex>" — PBKDF2-HMAC-SHA256, self-describing.
// Legacy: bare hex SHA-256("rama:"+salt+":"+pin) or SHA-256("rama:"+pin).

const PBKDF2_PREFIX = "pbkdf2$";
const PBKDF2_ITERATIONS = 100000;

function cancellationError(): Error {
  const error = new Error("Cryptographic operation cancelled");
  error.name = "AbortError";
  return error;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw cancellationError();
}

/** Narrow provider seam for a future native PBKDF2 implementation. */
export interface Pbkdf2Adapter {
  deriveKeyHex(secret: string, salt: string, iterations: number, signal?: AbortSignal): Promise<string>;
}

async function javascriptPbkdf2Hex(
  secret: string,
  salt: string,
  iterations: number,
  signal?: AbortSignal,
): Promise<string> {
  throwIfAborted(signal);
  const password = CryptoJS.enc.Utf8.parse(secret);
  const saltWords = CryptoJS.enc.Utf8.parse(salt);
  const blockIndex = CryptoJS.lib.WordArray.create([1], 4);
  const hmac = CryptoJS.algo.HMAC.create(CryptoJS.algo.SHA256, password);
  hmac.update(saltWords.clone().concat(blockIndex));
  let u = hmac.finalize();
  const result = CryptoJS.lib.WordArray.create([...u.words], 32);
  for (let i = 1; i < iterations; i++) {
    hmac.reset();
    hmac.update(u);
    u = hmac.finalize();
    for (let j = 0; j < u.words.length; j++) result.words[j] ^= u.words[j];
    if (i % 1024 === 0) {
      throwIfAborted(signal);
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }
  throwIfAborted(signal);
  return result.toString();
}

const defaultPbkdf2Adapter: Pbkdf2Adapter = { deriveKeyHex: javascriptPbkdf2Hex };
let activePbkdf2Adapter = defaultPbkdf2Adapter;

/** Install a provider once at startup, or omit it to restore the JS fallback. */
export function configurePbkdf2Adapter(adapter?: Pbkdf2Adapter): void {
  activePbkdf2Adapter = adapter ?? defaultPbkdf2Adapter;
}

export async function pbkdf2Hex(
  secret: string,
  salt: string,
  iterations: number,
  signal?: AbortSignal,
): Promise<string> {
  throwIfAborted(signal);
  const adapter = activePbkdf2Adapter;
  const result = await adapter.deriveKeyHex(secret, salt, iterations, signal);
  // A provider must cooperate to stop native work; this also fences stale results.
  throwIfAborted(signal);
  return result;
}

/** Current-format passcode hash; the JS provider yields in batches. */
export async function hashPasscode(pin: string, salt: string, signal?: AbortSignal): Promise<string> {
  return `${PBKDF2_PREFIX}${PBKDF2_ITERATIONS}$${await pbkdf2Hex(pin, salt, PBKDF2_ITERATIONS, signal)}`;
}

async function sha256Hex(value: string, signal?: AbortSignal): Promise<string> {
  // Keep legacy verification on the same audited JS crypto provider as the
  // current PBKDF2 and encryption paths. This avoids loading Expo's native
  // module graph in Node-based crypto/backup regression tests.
  throwIfAborted(signal);
  const digest = CryptoJS.SHA256(value).toString();
  throwIfAborted(signal);
  return digest;
}

/** Legacy unsalted hash — verifies pre-salt hashes during migration. */
export async function legacyHashPasscode(pin: string, signal?: AbortSignal): Promise<string> {
  return sha256Hex("rama:" + pin, signal);
}

export interface VerifyResult { ok: boolean; needsRehash: boolean }

/**
 * Verify a PIN against a stored hash (pbkdf2 or legacy SHA-256).
 * needsRehash=true means a legacy hash matched — caller should store
 * hashPasscode(pin, salt) to upgrade. NOTE: for per-note pinHash, do NOT
 * rehash — pinHash also seeds the note-content encryption key.
 */
export async function verifyPasscode(
  pin: string,
  salt: string,
  expectedHash: string,
  signal?: AbortSignal,
): Promise<VerifyResult> {
  throwIfAborted(signal);
  if (!expectedHash) return { ok: false, needsRehash: false };
  if (expectedHash.startsWith(PBKDF2_PREFIX)) {
    const parts = expectedHash.split("$");
    const iter = Math.min(Math.max(parseInt(parts[1] ?? "", 10) || PBKDF2_ITERATIONS, 1), 1_000_000);
    return { ok: await pbkdf2Hex(pin, salt, iter, signal) === parts[2], needsRehash: false };
  }
  try {
    if (salt && (await sha256Hex(`rama:${salt}:${pin}`, signal)) === expectedHash) {
      return { ok: true, needsRehash: true };
    }
    if ((await sha256Hex("rama:" + pin, signal)) === expectedHash) return { ok: true, needsRehash: true };
  } catch (error) {
    if (signal?.aborted) throw cancellationError();
    if (error instanceof Error && error.name === "AbortError") throw error;
    /* expo-crypto unavailable — treat as no match */
  }
  return { ok: false, needsRehash: false };
}

// ---- per-note field encryption (AES at rest) ----

const ENC_PREFIX = "enc:v2:";
const LEGACY_ENC_PREFIX = "enc:v1:";

function encKey(pinHash: string): string {
  return CryptoJS.SHA256(`noteenc:${pinHash}`).toString();
}
function macKey(pinHash: string): string {
  return CryptoJS.SHA256(`notemac:${pinHash}`).toString();
}

/** Authenticated AES-CBC encryption for locked-note fields at rest. */
export function encryptField(plain: string, pinHash: string): string {
  if (!pinHash || !plain) return plain;
  const iv = CryptoJS.lib.WordArray.random(16);
  const cipher = CryptoJS.AES.encrypt(plain, encKey(pinHash), { iv }).toString();
  const ivHex = iv.toString();
  const mac = CryptoJS.HmacSHA256(`${ivHex}:${cipher}`, macKey(pinHash)).toString();
  return `${ENC_PREFIX}${ivHex}:${cipher}:${mac}`;
}

export function isEncrypted(v: string): boolean {
  return typeof v === "string" && (v.startsWith(ENC_PREFIX) || v.startsWith(LEGACY_ENC_PREFIX));
}

export function decryptField(v: string, pinHash: string): string {
  const legacy = v.startsWith(LEGACY_ENC_PREFIX);
  if (!legacy && !v.startsWith(ENC_PREFIX)) return v;
  const parts = v.slice((legacy ? LEGACY_ENC_PREFIX : ENC_PREFIX).length).split(":");
  if ((!legacy && parts.length !== 3) || (legacy && parts.length !== 2)) throw new Error("Invalid encrypted note field");
  const [iv, cipher, suppliedMac] = parts;
  if (!legacy) {
    const expectedMac = CryptoJS.HmacSHA256(`${iv}:${cipher}`, macKey(pinHash)).toString();
    if (suppliedMac !== expectedMac) throw new Error("Unable to decrypt note field");
  }
  try {
    const ivWords = legacy ? CryptoJS.enc.Base64.parse(iv) : CryptoJS.enc.Hex.parse(iv);
    const bytes = CryptoJS.AES.decrypt(cipher, encKey(pinHash), { iv: ivWords });
    const out = bytes.toString(CryptoJS.enc.Utf8);
    if (!out) throw new Error("Unable to decrypt note field");
    return out;
  } catch {
    throw new Error("Unable to decrypt note field");
  }
}
