import { test } from "node:test";
import assert from "node:assert/strict";
import {
  b64ToBytes, createZip, openZipArchive, openZipBytes, readZip, writeZip,
  type ZipRandomAccessSource,
} from "./zip.ts";

const enc = new TextEncoder();

function concat(chunks: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

test("streaming ZIP output is bounded, sequential and byte-compatible", async () => {
  const data = new Uint8Array(1024 * 1024 + 17);
  for (let i = 0; i < data.length; i++) data[i] = i % 251;
  const entries = [
    { name: "manifest.json", data: enc.encode("{}") },
    { name: "attachments/large.bin", data },
  ];
  const chunks: Uint8Array[] = [];
  let active = 0;
  let maxChunk = 0;
  await writeZip(entries, async (chunk) => {
    active++;
    assert.equal(active, 1, "sink calls must not overlap");
    maxChunk = Math.max(maxChunk, chunk.length);
    await new Promise<void>((resolve) => setImmediate(resolve));
    chunks.push(chunk.slice());
    active--;
  }, 4096);
  assert.equal(active, 0);
  assert.ok(maxChunk <= 4096);
  const streamed = concat(chunks);
  assert.deepEqual(streamed, createZip(entries));
  const read = readZip(streamed);
  assert.deepEqual(read.map((entry) => entry.name), entries.map((entry) => entry.name));
  assert.deepEqual(read[1].data, data);
});

test("streaming ZIP failures propagate and stop further writes", async () => {
  let calls = 0;
  await assert.rejects(
    writeZip([{ name: "large.bin", data: new Uint8Array(1024) }], () => {
      calls++;
      throw new Error("sink failed");
    }, 128),
    /sink failed/,
  );
  assert.equal(calls, 1); // failed on the local header; no later chunks were attempted
});

test("ZIP reader rejects duplicate names, unsafe paths and CRC corruption", () => {
  assert.throws(() => createZip([
    { name: "same.txt", data: enc.encode("a") },
    { name: "same.txt", data: enc.encode("b") },
  ]), /Duplicate ZIP entry/);
  for (const name of ["../escape", "/absolute", "attachments\\..\\escape", "attachments/%2e%2e/escape"]) {
    assert.throws(() => createZip([{ name, data: enc.encode("x") }]), /Unsafe ZIP entry name/);
  }

  const zip = createZip([{ name: "payload.txt", data: enc.encode("PAYLOAD") }]);
  const marker = enc.encode("PAYLOAD");
  const index = zip.findIndex((byte, i) => marker.every((value, j) => zip[i + j] === value));
  assert.ok(index >= 0);
  zip[index] ^= 0xff;
  assert.throws(() => readZip(zip), /CRC mismatch/);
});

test("empty streaming ZIP is valid", async () => {
  const chunks: Uint8Array[] = [];
  await writeZip([], (chunk) => { chunks.push(chunk); });
  assert.equal(concat(chunks).length, 22);
  assert.deepEqual(readZip(concat(chunks)), []);
});

class MemoryZipSource implements ZipRandomAccessSource {
  readonly size: number;
  readonly bytes: Uint8Array;
  opens = 0;
  reads: { offset: number; length: number }[] = [];

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.size = bytes.length;
  }

  async open() {
    this.opens++;
    const bytes = this.bytes;
    const size = this.size;
    const source = this;
    return {
      size,
      async read(offset: number, length: number) {
        if (offset < 0 || length < 0 || offset + length > size) throw new Error("Invalid test read range");
        source.reads.push({ offset, length });
        return bytes.slice(offset, offset + length);
      },
      close() {},
    };
  }

  resetReads() { this.reads = []; }
}

function signatureOffset(bytes: Uint8Array, signature: number): number {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let offset = 0; offset + 4 <= bytes.length; offset++) {
    if (dv.getUint32(offset, true) === signature) return offset;
  }
  throw new Error("Missing test ZIP signature");
}

function markerOffset(bytes: Uint8Array, marker: Uint8Array): number {
  outer: for (let offset = 0; offset + marker.length <= bytes.length; offset++) {
    for (let i = 0; i < marker.length; i++) if (bytes[offset + i] !== marker[i]) continue outer;
    return offset;
  }
  throw new Error("Missing test marker");
}

function rangeOverlaps(range: { offset: number; length: number }, offset: number, length: number): boolean {
  return range.offset < offset + length && offset < range.offset + range.length;
}

test("archive and entry limits are preflighted before opening or reading data", async () => {
  let opens = 0;
  const oversized = {
    size: 1025,
    open() { opens++; throw new Error("must not open"); },
  };
  await assert.rejects(openZipArchive(oversized, { maxArchiveBytes: 1024 }), /too large/);
  assert.equal(opens, 0);
  assert.throws(() => openZipBytes(new Uint8Array(1025), { maxArchiveBytes: 1024 }), /too large/);
  assert.throws(() => b64ToBytes("A".repeat(8), 2), /too large/);
  assert.deepEqual(b64ToBytes("TQ"), enc.encode("M"));

  const zip = createZip([{ name: "a.txt", data: enc.encode("a") }, { name: "b.txt", data: enc.encode("b") }]);
  const source = new MemoryZipSource(zip);
  await assert.rejects(openZipArchive(source, { maxEntries: 1 }), /Too many ZIP entries/);
  assert.equal(source.opens, 1);

  const entryData = enc.encode("entry-data-must-not-be-read");
  const entryZip = createZip([{ name: "entry.bin", data: entryData }]);
  const entrySource = new MemoryZipSource(entryZip);
  await assert.rejects(openZipArchive(entrySource, { maxEntryBytes: 4 }), /entry is too large/);
  const dataOffset = markerOffset(entryZip, entryData);
  assert.equal(entrySource.reads.some((read) => rangeOverlaps(read, dataOffset, entryData.length)), false);
});

test("central directory and local header validation match buffered and random readers", async () => {
  const original = createZip([{ name: "entry.txt", data: enc.encode("data") }]);
  const central = signatureOffset(original, 0x02014b50);
  const local = signatureOffset(original, 0x04034b50);
  const eocd = signatureOffset(original, 0x06054b50);
  const mutations: { bytes: Uint8Array; error: RegExp }[] = [];

  const badOffset = original.slice();
  new DataView(badOffset.buffer).setUint32(eocd + 16, new DataView(original.buffer).getUint32(eocd + 16, true) + 1, true);
  mutations.push({ bytes: badOffset, error: /central directory/ });

  const badCount = original.slice();
  new DataView(badCount.buffer).setUint16(eocd + 8, 0, true);
  mutations.push({ bytes: badCount, error: /Multi-disk/ });

  const badCentral = original.slice();
  new DataView(badCentral.buffer).setUint32(central, 0, true);
  mutations.push({ bytes: badCentral, error: /central directory/ });

  const badRecordLength = original.slice();
  new DataView(badRecordLength.buffer).setUint16(central + 32, 1, true);
  mutations.push({ bytes: badRecordLength, error: /central directory/ });

  const badLocal = original.slice();
  new DataView(badLocal.buffer).setUint32(local, 0, true);
  mutations.push({ bytes: badLocal, error: /local header/ });

  for (const mutation of mutations) {
    assert.throws(() => readZip(mutation.bytes), mutation.error);
    await assert.rejects(openZipArchive(new MemoryZipSource(mutation.bytes)), mutation.error);
  }
});

test("random-access entry reads are bounded and CRC-checked lazily", async () => {
  const data = new Uint8Array(10_003);
  for (let i = 0; i < data.length; i++) data[i] = i % 251;
  const zip = createZip([{ name: "large.bin", data }]);
  const source = new MemoryZipSource(zip);
  const archive = await openZipArchive(source, { readChunkBytes: 127 });
  const entry = archive.get("large.bin");
  assert.ok(entry);
  assert.equal(entry.size, data.length);

  source.reads = [];
  assert.deepEqual(await entry.read(), data);
  assert.ok(source.reads.length > 1);
  assert.ok(source.reads.every((read) => read.length <= 127));
  assert.equal(source.reads.reduce((total, read) => total + read.length, 0), data.length);

  source.reads = [];
  const chunks: Uint8Array[] = [];
  for await (const chunk of entry.chunks(97)) {
    assert.ok(chunk.length <= 97);
    chunks.push(chunk);
  }
  assert.deepEqual(concat(chunks), data);

  const corrupt = zip.slice();
  corrupt[markerOffset(corrupt, data.subarray(0, 32))] ^= 0xff;
  const corruptArchive = await openZipArchive(new MemoryZipSource(corrupt));
  await assert.rejects(corruptArchive.get("large.bin")!.read(), /CRC mismatch/);
});

test("inspection opens no attachment data and lazy handles read only the requested entry", async () => {
  const first = enc.encode("FIRST-ATTACHMENT-CONTENT");
  const second = enc.encode("SECOND-ATTACHMENT-CONTENT");
  const zip = createZip([{ name: "first.bin", data: first }, { name: "second.bin", data: second }]);
  const source = new MemoryZipSource(zip);
  const archive = await openZipArchive(source);
  const firstOffset = markerOffset(zip, first);
  const secondOffset = markerOffset(zip, second);
  assert.equal(source.reads.some((read) => rangeOverlaps(read, firstOffset, first.length)), false);
  assert.equal(source.reads.some((read) => rangeOverlaps(read, secondOffset, second.length)), false);
  assert.equal(archive.get("first.bin") instanceof Uint8Array, false);

  source.reads = [];
  assert.deepEqual(await archive.get("second.bin")!.read(), second);
  assert.equal(source.reads.some((read) => rangeOverlaps(read, firstOffset, first.length)), false);
  assert.equal(source.reads.some((read) => rangeOverlaps(read, secondOffset, second.length)), true);

  const buffered = openZipBytes(zip);
  assert.equal(buffered.get("first.bin") instanceof Uint8Array, false);
  assert.deepEqual(await buffered.get("first.bin")!.read(), first);
});

test("random-access reader rejects traversal names before materializing entries", async () => {
  const safeName = "attachments/aaaaaaaa";
  const unsafeName = "attachments/../../xx";
  const zip = createZip([{ name: safeName, data: enc.encode("data") }]);
  const safeBytes = enc.encode(safeName);
  const unsafeBytes = enc.encode(unsafeName);
  for (let i = 0; i + safeBytes.length <= zip.length; i++) {
    if (safeBytes.every((byte, j) => zip[i + j] === byte)) zip.set(unsafeBytes, i);
  }
  assert.throws(() => openZipBytes(zip), /Unsafe ZIP entry name/);
  await assert.rejects(openZipArchive(new MemoryZipSource(zip)), /Unsafe ZIP entry name/);
});
