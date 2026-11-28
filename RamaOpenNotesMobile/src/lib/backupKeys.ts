import CryptoJS from "crypto-js";

const DEVICE_KEY = "@rama/backup/device-key/v1";
const LEGACY_KEYS = "@rama/backup/legacy-passcode-hashes/v1";
let deviceKeyPromise: Promise<string> | null = null;

async function secureStore() {
  return import("expo-secure-store");
}

export async function getDeviceBackupKey(): Promise<string> {
  if (deviceKeyPromise) return deviceKeyPromise;
  deviceKeyPromise = (async () => {
    const SecureStore = await secureStore();
    const existing = await SecureStore.getItemAsync(DEVICE_KEY);
    if (existing && /^[0-9a-f]{64}$/.test(existing)) return existing;
    const created = CryptoJS.lib.WordArray.random(32).toString();
    await SecureStore.setItemAsync(DEVICE_KEY, created);
    return created;
  })().catch((error) => {
    deviceKeyPromise = null;
    throw error;
  });
  return deviceKeyPromise;
}

export async function rememberLegacyBackupKey(passcodeHash: string): Promise<void> {
  if (!passcodeHash) return;
  const SecureStore = await secureStore();
  const existing = await legacyBackupKeys();
  const next = [passcodeHash, ...existing.filter((key) => key !== passcodeHash)].slice(0, 8);
  await SecureStore.setItemAsync(LEGACY_KEYS, JSON.stringify(next));
}

export async function legacyBackupKeys(): Promise<string[]> {
  const SecureStore = await secureStore();
  const raw = await SecureStore.getItemAsync(LEGACY_KEYS);
  if (!raw) return [];
  try {
    const value = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return [...new Set(value.filter((item): item is string => typeof item === "string" && !!item && item.length <= 1000))].slice(0, 8);
  } catch {
    return [];
  }
}

export async function clearBackupKeys(): Promise<void> {
  deviceKeyPromise = null;
  const SecureStore = await secureStore();
  await Promise.all([
    SecureStore.deleteItemAsync(DEVICE_KEY),
    SecureStore.deleteItemAsync(LEGACY_KEYS),
  ]);
}
