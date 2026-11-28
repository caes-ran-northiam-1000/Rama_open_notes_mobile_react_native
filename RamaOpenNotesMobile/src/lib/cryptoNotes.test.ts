import { test } from "node:test";
import assert from "node:assert/strict";
import CryptoJS from "crypto-js";
import {
  configurePbkdf2Adapter,
  hashPasscode,
  verifyPasscode,
  encryptField,
  decryptField,
  isEncrypted,
  newPinSalt,
  pbkdf2Hex,
} from "./cryptoNotes.ts";
import {
  BACKUP_CIPHER,
  BACKUP_PBKDF2_ITERATIONS,
  decryptBackupText,
  deriveBackupKey,
} from "./backupCrypto.ts";

test("hashPasscode produces self-describing pbkdf2 hash", async () => {
  const salt = newPinSalt();
  const h = await hashPasscode("1234", salt);
  assert.ok(h.startsWith("pbkdf2$100000$"));
  assert.equal(h.length, "pbkdf2$100000$".length + 64);
  const expected = CryptoJS.PBKDF2("1234", salt, { keySize: 8, iterations: 100000, hasher: CryptoJS.algo.SHA256 }).toString();
  assert.equal(h, `pbkdf2$100000$${expected}`);
});

test("PBKDF2-HMAC-SHA256 matches known answers including the legacy 100000 format", async () => {
  const oneIteration = "120fb6cffcf8b32c43e7225256c4f837a86548c92ccc35480805987cb70be17b";
  const twoIterations = "ae4d0c95af6b46d32d0adff928f06dd02a303f8ef3c251dfd6e2d85a95474c43";
  const legacy100000 = "0394a2ede332c9a13eb82e9b24631604c31df978b4e2f0fbd2c549944f9d79a5";
  assert.equal(await pbkdf2Hex("password", "salt", 1), oneIteration);
  assert.equal(await pbkdf2Hex("password", "salt", 2), twoIterations);
  assert.equal(await pbkdf2Hex("password", "salt", 100000), legacy100000);

  const formatted = await hashPasscode("password", "salt");
  assert.equal(formatted, `pbkdf2$100000$${legacy100000}`);
  assert.deepEqual(await verifyPasscode("password", "salt", formatted), { ok: true, needsRehash: false });
  assert.deepEqual(await verifyPasscode("password", "salt", `pbkdf2$1$${oneIteration}`), {
    ok: true,
    needsRehash: false,
  });
});

test("PIN hashing and backup derivation share the replaceable PBKDF2 adapter", async () => {
  const keyHex = "ab".repeat(32);
  const calls: { iterations: number; signal?: AbortSignal }[] = [];
  const controller = new AbortController();
  configurePbkdf2Adapter({
    deriveKeyHex: async (_secret, _salt, iterations, signal) => {
      calls.push({ iterations, signal });
      return keyHex;
    },
  });
  try {
    assert.equal(await pbkdf2Hex("1234", "salt", 100000, controller.signal), keyHex);
    assert.equal(await hashPasscode("1234", "salt", controller.signal), `pbkdf2$100000$${keyHex}`);
    assert.equal(await deriveBackupKey("backup", "0011223344556677", 100000, controller.signal), keyHex);
    assert.deepEqual(
      await verifyPasscode("1234", "salt", `pbkdf2$100000$${keyHex}`, controller.signal),
      { ok: true, needsRehash: false },
    );
    assert.equal(calls.length, 4);
    assert.ok(calls.every((call) => call.iterations === 100000 && call.signal === controller.signal));

    const stale = new AbortController();
    configurePbkdf2Adapter({
      deriveKeyHex: async () => {
        stale.abort();
        return keyHex;
      },
    });
    await assert.rejects(pbkdf2Hex("1234", "salt", 100000, stale.signal), { name: "AbortError" });
  } finally {
    configurePbkdf2Adapter();
  }
});

test("PBKDF2 cancellation stops the JS fallback and fences stale provider results", async () => {
  const beforeStart = new AbortController();
  beforeStart.abort();
  await assert.rejects(pbkdf2Hex("1234", "salt", 100000, beforeStart.signal), { name: "AbortError" });

  const duringDerivation = new AbortController();
  const timer = setTimeout(() => duringDerivation.abort(), 0);
  try {
    await assert.rejects(pbkdf2Hex("1234", "salt", 100000, duringDerivation.signal), { name: "AbortError" });
  } finally {
    clearTimeout(timer);
  }
});

test("verifyPasscode accepts correct PIN, rejects wrong", async () => {
  const salt = newPinSalt();
  const h = await hashPasscode("2468", salt);
  assert.deepEqual(await verifyPasscode("2468", salt, h), { ok: true, needsRehash: false });
  assert.deepEqual(await verifyPasscode("1357", salt, h), { ok: false, needsRehash: false });
});

test("verifyPasscode rejects empty expected hash", async () => {
  assert.equal((await verifyPasscode("1234", "s", "")).ok, false);
});

test("encryptField/decryptField roundtrip with random IV", () => {
  const pinHash = "pbkdf2$100000$deadbeef";
  const c1 = encryptField("top secret note", pinHash);
  const c2 = encryptField("top secret note", pinHash);
  assert.ok(isEncrypted(c1));
  assert.notEqual(c1, c2); // random IV per encryption
  assert.equal(decryptField(c1, pinHash), "top secret note");
  assert.equal(
    decryptField(
      "enc:v2:000102030405060708090a0b0c0d0e0f:U2FsdGVkX18mlqDQcpvGy5bmJ1ps/FWt2hwrBv8Xtt0=:bfc83a96803b703bf25780c8031a3933017a03b957079cc0cfabacec569e76ea",
      pinHash,
    ),
    "top secret note",
  );
});

test("decryptField passes through plaintext but rejects wrong keys and tampering", () => {
  const pinHash = "pbkdf2$100000$deadbeef";
  assert.equal(decryptField("plain text", pinHash), "plain text");
  const c = encryptField("secret", pinHash);
  assert.throws(() => decryptField(c, "pbkdf2$100000$other"), /decrypt/i);
  const parts = c.split(":");
  parts[2] = parts[2].slice(0, -2) + (parts[2].endsWith("AA") ? "BB" : "AA");
  assert.throws(() => decryptField(parts.join(":"), pinHash), /decrypt/i);
});

test("legacy v1 encrypted fields remain readable", () => {
  const pinHash = "pbkdf2$100000$deadbeef";
  assert.equal(
    decryptField(
      "enc:v1:000102030405060708090a0b0c0d0e0f:U2FsdGVkX1+l2oaWEBfDiYyq0gtCcs8NDjWeoetwXCo=",
      pinHash,
    ),
    "legacy secret",
  );
});

test("legacy 100000-iteration backup keys and authenticated envelopes remain compatible", async () => {
  const passphrase = "hunter2";
  const salt = "0011223344556677";
  assert.equal(
    await deriveBackupKey(passphrase, salt),
    "81a7a17613831fde085f5a2bd9d510fea455ef60fe7fda664d1f2c74b63ceff3",
  );
  assert.equal(
    await decryptBackupText({
      enc: BACKUP_CIPHER,
      salt,
      iter: BACKUP_PBKDF2_ITERATIONS,
      iv: "AAECAwQFBgcICQoLDA0ODw==",
      data: "sUcxwRSQf4dvl66UvkaD8PcDHZU3QCCkUc4qtul+/tA=",
      mac: "81b46da6600da449358e15e38a7853f471d0ebb8c59c765aef78a4ef045f68ac",
    }, passphrase, "backup:v1"),
    "legacy backup secret",
  );
});
