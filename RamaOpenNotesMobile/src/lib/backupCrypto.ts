import CryptoJS from "crypto-js";
import { pbkdf2Hex } from "./cryptoNotes.ts";
import { getRandomValues as expoGetRandomValues } from "expo-crypto";

// Hermes has no WebCrypto — give CryptoJS a secure PRNG backed by expo-crypto.
try {
  const g = globalThis as any;
  if (!g.crypto?.getRandomValues) {
    g.crypto = { ...(g.crypto ?? {}), getRandomValues: expoGetRandomValues };
  }
} catch {}

export const BACKUP_CIPHER = "aes-cbc-hmac-pbkdf2";
export const BACKUP_PBKDF2_ITERATIONS = 100000;

export interface BackupCipherEnvelope {
  enc: typeof BACKUP_CIPHER;
  salt?: string;
  iter?: number;
  iv: string;
  data: string;
  mac: string;
}

interface WordArray { words: number[]; sigBytes: number; toString(encoder?: unknown): string }

function throwIfAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  const error = new Error("Backup cryptographic operation cancelled");
  error.name = "AbortError";
  throw error;
}

const wordArrayRuntime = (CryptoJS as unknown as {
  lib: { WordArray: { create(words: number[], sigBytes: number): WordArray; random(sigBytes: number): WordArray } };
}).lib.WordArray;

function wordsToBytes(words: WordArray): Uint8Array {
  const out = new Uint8Array(words.sigBytes);
  for (let i = 0; i < words.sigBytes; i++) {
    out[i] = (words.words[i >>> 2] >>> (24 - (i % 4) * 8)) & 0xff;
  }
  return out;
}

function bytesToWords(bytes: Uint8Array): WordArray {
  const words: number[] = [];
  for (let i = 0; i < bytes.length; i += 4) {
    words.push(
      ((bytes[i] ?? 0) << 24) |
      ((bytes[i + 1] ?? 0) << 16) |
      ((bytes[i + 2] ?? 0) << 8) |
      (bytes[i + 3] ?? 0),
    );
  }
  return wordArrayRuntime.create(words, bytes.length);
}

function keyParts(keyHex: string): { enc: WordArray; mac: string } {
  if (!/^[0-9a-f]{64}$/.test(keyHex)) throw new Error("Invalid backup key");
  return {
    enc: CryptoJS.enc.Hex.parse(keyHex),
    mac: CryptoJS.SHA256(`backup-mac:${keyHex}`).toString(),
  };
}

function equalHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function macFor(context: string, iv: string, data: string, macKey: string): string {
  return CryptoJS.HmacSHA256(`${context}\n${iv}\n${data}`, macKey).toString();
}

export async function deriveBackupKey(
  passphrase: string,
  salt: string,
  iterations: number = BACKUP_PBKDF2_ITERATIONS,
  signal?: AbortSignal,
): Promise<string> {
  if (!passphrase || !/^[0-9a-f]{16}$/.test(salt)) throw new Error("Invalid backup key derivation input");
  const safeIterations = Math.min(Math.max(Math.trunc(iterations) || BACKUP_PBKDF2_ITERATIONS, 1), 1_000_000);
  return pbkdf2Hex(passphrase, salt, safeIterations, signal);
}

export function encryptBackupValue(
  value: string | Uint8Array,
  keyHex: string,
  context: string,
): Omit<BackupCipherEnvelope, "enc" | "salt" | "iter"> {
  const { enc, mac } = keyParts(keyHex);
  const iv = wordArrayRuntime.random(16);
  const ivText = iv.toString(CryptoJS.enc.Base64);
  const plain = typeof value === "string" ? CryptoJS.enc.Utf8.parse(value) : bytesToWords(value);
  const data = CryptoJS.AES.encrypt(plain, enc, { iv }).ciphertext.toString(CryptoJS.enc.Base64);
  return { iv: ivText, data, mac: macFor(context, ivText, data, mac) };
}

export function decryptBackupValue(
  envelope: { iv?: unknown; data?: unknown; mac?: unknown },
  keyHex: string,
  context: string,
  output: "text" | "bytes",
): string | Uint8Array {
  if (typeof envelope.iv !== "string" || typeof envelope.data !== "string" ||
      typeof envelope.mac !== "string" || !/^[0-9a-f]{64}$/.test(envelope.mac)) {
    throw new Error("Invalid encrypted backup envelope");
  }
  const { enc, mac } = keyParts(keyHex);
  const expected = macFor(context, envelope.iv, envelope.data, mac);
  if (!equalHex(envelope.mac, expected)) throw new Error("Backup authentication failed");
  let iv: WordArray;
  try { iv = CryptoJS.enc.Base64.parse(envelope.iv); }
  catch { throw new Error("Invalid backup IV"); }
  if (iv.sigBytes !== 16) throw new Error("Invalid backup IV");
  try {
    const plain = CryptoJS.AES.decrypt(envelope.data, enc, { iv });
    if (output === "bytes") return wordsToBytes(plain);
    const text = plain.toString(CryptoJS.enc.Utf8);
    if (!text) throw new Error("empty");
    return text;
  } catch {
    throw new Error("Backup decryption failed");
  }
}

export async function encryptBackupText(
  text: string,
  passphrase: string,
  context: string,
  signal?: AbortSignal,
): Promise<BackupCipherEnvelope> {
  throwIfAborted(signal);
  const salt = CryptoJS.lib.WordArray.random(8).toString();
  const key = await deriveBackupKey(passphrase, salt, BACKUP_PBKDF2_ITERATIONS, signal);
  throwIfAborted(signal);
  return {
    enc: BACKUP_CIPHER,
    salt,
    iter: BACKUP_PBKDF2_ITERATIONS,
    ...encryptBackupValue(text, key, context),
  };
}

export async function decryptBackupText(
  envelope: BackupCipherEnvelope,
  passphrase: string,
  context: string,
  signal?: AbortSignal,
): Promise<string> {
  throwIfAborted(signal);
  if (envelope.enc !== BACKUP_CIPHER || typeof envelope.salt !== "string") {
    throw new Error("Unsupported backup encryption");
  }
  const key = await deriveBackupKey(passphrase, envelope.salt, envelope.iter ?? BACKUP_PBKDF2_ITERATIONS, signal);
  throwIfAborted(signal);
  return decryptBackupValue(envelope, key, context, "text") as string;
}
