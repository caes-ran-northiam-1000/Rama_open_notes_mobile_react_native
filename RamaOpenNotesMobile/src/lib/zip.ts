/** Minimal ZIP writer/reader (stored entries, no compression). */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export interface ZipEntry { name: string; data: Uint8Array }
export interface ZipEntryData { name: string; data: Uint8Array; method: number }
export type ZipChunkWriter = (chunk: Uint8Array) => void | Promise<void>;

const MAX_ZIP_ENTRIES = 0xffff;
const MAX_UINT16 = 0xffff;
const MAX_UINT32 = 0xffffffff;
const DEFAULT_CHUNK_SIZE = 256 * 1024;
export const DEFAULT_READ_CHUNK_SIZE = 64 * 1024;
const MAX_EOCD_SCAN_BYTES = 22 + 65535;
const UTF8 = new TextEncoder();
const DECODER = new TextDecoder("utf-8", { fatal: true });

export class ZipLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ZipLimitError";
  }
}

/** Lets callers use a bounded whole-buffer fallback when file handles are unavailable. */
export class ZipRandomAccessUnavailableError extends Error {
  constructor(message = "Random-access ZIP reads are unavailable") {
    super(message);
    this.name = "ZipRandomAccessUnavailableError";
  }
}

export interface ZipEntryHandle {
  readonly name: string;
  /** Size of the stored entry data, excluding ZIP headers. */
  readonly size: number;
  readonly method: number;
  /** Materialize and CRC-check one entry. No result is cached by the handle. */
  read(): Promise<Uint8Array>;
  /** Present only for buffer-backed handles, preserving the synchronous inspection API. */
  readSync?(): Uint8Array;
  /** Read and CRC-check one entry incrementally, with at most chunkSize bytes per read. */
  chunks(chunkSize?: number): AsyncGenerator<Uint8Array>;
}

export interface ZipArchive {
  readonly size: number;
  readonly entries: readonly ZipEntryHandle[];
  get(name: string): ZipEntryHandle | undefined;
}

export interface ZipReadSession {
  readonly size: number;
  /** Read exactly length bytes at offset without changing a shared cursor. */
  read(offset: number, length: number): Promise<Uint8Array>;
  close(): void;
}

export interface ZipRandomAccessSource {
  readonly size: number;
  /** A fresh session per operation avoids retaining file descriptors in inspected state. */
  open(): ZipReadSession | Promise<ZipReadSession>;
}

export interface OpenZipOptions {
  maxArchiveBytes?: number;
  maxEntries?: number;
  maxEntryBytes?: number;
  readChunkBytes?: number;
}

/** Check a known file/archive size before decoding base64 or allocating any byte buffer. */
export function assertZipArchiveSize(size: number, maxBytes: number = MAX_UINT32): void {
  if (!Number.isSafeInteger(size) || size < 0) throw new Error("Invalid ZIP archive size");
  if (size > maxBytes) throw new ZipLimitError("ZIP archive is too large");
}

function assertChunkSize(chunkSize: number): void {
  if (!Number.isSafeInteger(chunkSize) || chunkSize < 1) throw new Error("Invalid ZIP read chunk size");
}

/** ZIP names are archive-relative POSIX paths, never host filesystem paths. */
export function isSafeZipEntryName(name: string): boolean {
  if (!name || name.length > 4096 || name.includes("\\") || name.includes("\0")) return false;
  if (/^[A-Za-z]:/.test(name) || name.startsWith("/")) return false;
  if (/[\u0000-\u001f\u007f]/.test(name)) return false;
  let decoded: string;
  try { decoded = decodeURIComponent(name); }
  catch { return false; }
  if (decoded.includes("\\")) return false;
  const parts = decoded.split("/");
  return parts.every((part) => part !== "" && part !== "." && part !== "..");
}

function decodeName(bytes: Uint8Array): string {
  try { return DECODER.decode(bytes); }
  catch { throw new Error("Corrupt ZIP entry name"); }
}

function* bytesInChunks(bytes: Uint8Array, chunkSize: number): Generator<Uint8Array> {
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    yield bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length));
  }
}

/**
 * Yield a stored ZIP without retaining a second copy of the entry data. Only
 * local/central headers and filenames are retained until the directory is emitted.
 */
function* zipChunks(entries: Iterable<ZipEntry>, chunkSize: number): Generator<Uint8Array> {
  if (!Number.isSafeInteger(chunkSize) || chunkSize < 1) throw new Error("Invalid ZIP chunk size");
  const central: Uint8Array[] = [];
  const names = new Set<string>();
  let offset = 0;
  let count = 0;

  for (const entry of entries) {
    if (++count > MAX_ZIP_ENTRIES) throw new Error("Too many ZIP entries");
    if (!isSafeZipEntryName(entry.name)) throw new Error(`Unsafe ZIP entry name: ${entry.name}`);
    if (names.has(entry.name)) throw new Error(`Duplicate ZIP entry: ${entry.name}`);
    names.add(entry.name);
    if (!(entry.data instanceof Uint8Array)) throw new Error(`Invalid ZIP entry data: ${entry.name}`);
    if (entry.data.length > MAX_UINT32 || offset > MAX_UINT32) throw new Error("ZIP archive is too large");

    const nameBytes = UTF8.encode(entry.name);
    if (nameBytes.length > MAX_UINT16) throw new Error(`ZIP entry name is too long: ${entry.name}`);
    const crc = crc32(entry.data);
    const size = entry.data.length;
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);       // version needed
    local.setUint16(6, 0x0800, true);   // UTF-8 flag
    local.setUint16(8, 0, true);        // method: stored
    local.setUint32(14, crc, true);
    local.setUint32(18, size, true);
    local.setUint32(22, size, true);
    local.setUint16(26, nameBytes.length, true);

    yield new Uint8Array(local.buffer);
    yield nameBytes;
    yield* bytesInChunks(entry.data, chunkSize);

    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(4, 20, true);
    cen.setUint16(6, 20, true);
    cen.setUint16(8, 0x0800, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, size, true);
    cen.setUint32(24, size, true);
    cen.setUint16(28, nameBytes.length, true);
    cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), nameBytes);
    offset += 30 + nameBytes.length + size;
    if (offset > MAX_UINT32) throw new Error("ZIP archive is too large");
  }

  let centralSize = 0;
  for (const part of central) {
    centralSize += part.length;
    yield part;
  }
  if (centralSize > MAX_UINT32 || offset + centralSize + 22 > MAX_UINT32) {
    throw new Error("ZIP archive is too large");
  }

  const eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0, 0x06054b50, true);
  eocd.setUint16(8, count, true);
  eocd.setUint16(10, count, true);
  eocd.setUint32(12, centralSize, true);
  eocd.setUint32(16, offset, true);
  yield new Uint8Array(eocd.buffer);
}

/** Build a ZIP archive in memory. Prefer writeZip for device backups. */
export function createZip(entries: ZipEntry[]): Uint8Array {
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (const chunk of zipChunks(entries, DEFAULT_CHUNK_SIZE)) {
    chunks.push(chunk);
    total += chunk.length;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

async function* zipChunksAsync(entries: AsyncIterable<ZipEntry>, chunkSize: number): AsyncGenerator<Uint8Array> {
  if (!Number.isSafeInteger(chunkSize) || chunkSize < 1) throw new Error("Invalid ZIP chunk size");
  const central: Uint8Array[] = [];
  const names = new Set<string>();
  let offset = 0;
  let count = 0;

  for await (const entry of entries) {
    if (++count > MAX_ZIP_ENTRIES) throw new Error("Too many ZIP entries");
    if (!isSafeZipEntryName(entry.name)) throw new Error(`Unsafe ZIP entry name: ${entry.name}`);
    if (names.has(entry.name)) throw new Error(`Duplicate ZIP entry: ${entry.name}`);
    names.add(entry.name);
    if (!(entry.data instanceof Uint8Array)) throw new Error(`Invalid ZIP entry data: ${entry.name}`);
    if (entry.data.length > MAX_UINT32 || offset > MAX_UINT32) throw new Error("ZIP archive is too large");

    const nameBytes = UTF8.encode(entry.name);
    if (nameBytes.length > MAX_UINT16) throw new Error(`ZIP entry name is too long: ${entry.name}`);
    const crc = crc32(entry.data);
    const size = entry.data.length;
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint16(8, 0, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, size, true);
    local.setUint32(22, size, true);
    local.setUint16(26, nameBytes.length, true);

    yield new Uint8Array(local.buffer);
    yield nameBytes;
    for (let start = 0; start < size; start += chunkSize) {
      yield entry.data.subarray(start, Math.min(start + chunkSize, size));
    }

    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(4, 20, true);
    cen.setUint16(6, 20, true);
    cen.setUint16(8, 0x0800, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, size, true);
    cen.setUint32(24, size, true);
    cen.setUint16(28, nameBytes.length, true);
    cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), nameBytes);
    offset += 30 + nameBytes.length + size;
    if (offset > MAX_UINT32) throw new Error("ZIP archive is too large");
  }

  let centralSize = 0;
  for (const part of central) {
    centralSize += part.length;
    yield part;
  }
  if (centralSize > MAX_UINT32 || offset + centralSize + 22 > MAX_UINT32) {
    throw new Error("ZIP archive is too large");
  }

  const eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0, 0x06054b50, true);
  eocd.setUint16(8, count, true);
  eocd.setUint16(10, count, true);
  eocd.setUint32(12, centralSize, true);
  eocd.setUint32(16, offset, true);
  yield new Uint8Array(eocd.buffer);
}

/** Stream a stored ZIP to a sink; writes are awaited sequentially. */
export async function writeZip(
  entries: Iterable<ZipEntry> | AsyncIterable<ZipEntry>,
  writeChunk: ZipChunkWriter,
  chunkSize: number = DEFAULT_CHUNK_SIZE,
): Promise<void> {
  if (Symbol.asyncIterator in Object(entries)) {
    for await (const chunk of zipChunksAsync(entries as AsyncIterable<ZipEntry>, chunkSize)) await writeChunk(chunk);
    return;
  }
  for (const chunk of zipChunks(entries as Iterable<ZipEntry>, chunkSize)) await writeChunk(chunk);
}

interface EocdRecord {
  count: number;
  centralOffset: number;
  centralSize: number;
}

interface CentralRecord {
  flags: number;
  method: number;
  crc: number;
  csize: number;
  usize: number;
  nlen: number;
  elen: number;
  clen: number;
  localOffset: number;
  recordEnd: number;
}

interface LocalRecord {
  flags: number;
  method: number;
  crc: number;
  size: number;
  usize: number;
  nlen: number;
  elen: number;
}

function findEocd(bytes: Uint8Array, archiveOffset: number, archiveSize: number): number {
  const scanStart = Math.max(0, bytes.length - MAX_EOCD_SCAN_BYTES);
  for (let i = bytes.length - 22; i >= scanStart; i--) {
    if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) {
      const commentLength = bytes[i + 20] | (bytes[i + 21] << 8);
      if (archiveOffset + i + 22 + commentLength === archiveSize) return archiveOffset + i;
    }
  }
  return -1;
}

function parseEocd(bytes: Uint8Array, eocdIndex: number, eocdOffset: number, maxEntries: number): EocdRecord {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const disk = dv.getUint16(eocdIndex + 4, true);
  const centralDisk = dv.getUint16(eocdIndex + 6, true);
  const entriesOnDisk = dv.getUint16(eocdIndex + 8, true);
  const count = dv.getUint16(eocdIndex + 10, true);
  const centralSize = dv.getUint32(eocdIndex + 12, true);
  const centralOffset = dv.getUint32(eocdIndex + 16, true);
  if (disk !== 0 || centralDisk !== 0 || entriesOnDisk !== count) {
    throw new Error("Multi-disk ZIP archives are not supported");
  }
  if (count > maxEntries) throw new ZipLimitError("Too many ZIP entries");
  if (centralOffset + centralSize !== eocdOffset || centralSize < count * 46) {
    throw new Error("Corrupt ZIP central directory");
  }
  return { count, centralOffset, centralSize };
}

function parseCentralRecord(dv: DataView, off: number, eocd: number): CentralRecord {
  if (off + 46 > eocd || dv.getUint32(off, true) !== 0x02014b50) {
    throw new Error("Corrupt ZIP central directory");
  }
  const nlen = dv.getUint16(off + 28, true);
  const elen = dv.getUint16(off + 30, true);
  const clen = dv.getUint16(off + 32, true);
  const recordEnd = off + 46 + nlen + elen + clen;
  return {
    flags: dv.getUint16(off + 8, true),
    method: dv.getUint16(off + 10, true),
    crc: dv.getUint32(off + 16, true),
    csize: dv.getUint32(off + 20, true),
    usize: dv.getUint32(off + 24, true),
    nlen, elen, clen,
    localOffset: dv.getUint32(off + 42, true),
    recordEnd,
  };
}

function parseLocalRecord(dv: DataView, off: number): LocalRecord {
  if (dv.getUint32(off, true) !== 0x04034b50) throw new Error("Corrupt ZIP local header");
  return {
    flags: dv.getUint16(off + 6, true),
    method: dv.getUint16(off + 8, true),
    crc: dv.getUint32(off + 14, true),
    size: dv.getUint32(off + 18, true),
    usize: dv.getUint32(off + 22, true),
    nlen: dv.getUint16(off + 26, true),
    elen: dv.getUint16(off + 28, true),
  };
}

function validateEntryRecords(
  name: string,
  central: CentralRecord,
  local: LocalRecord,
  localName: string,
  centralOffset: number,
  maxEntryBytes: number,
): number {
  if (central.flags & 1) throw new Error("Encrypted ZIP entries are not supported");
  if (central.method !== 0 || central.csize !== central.usize) {
    throw new Error(`Unsupported ZIP compression (method ${central.method})`);
  }
  if (central.csize > maxEntryBytes) throw new ZipLimitError(`ZIP entry is too large: ${name}`);
  const start = central.localOffset + 30 + local.nlen + local.elen;
  if (central.localOffset + 30 > centralOffset || start > centralOffset || start + central.csize > centralOffset) {
    throw new Error("Corrupt ZIP entry data");
  }
  if (local.flags !== central.flags || local.method !== central.method || local.crc !== central.crc ||
      local.size !== central.csize || local.usize !== central.usize) {
    throw new Error("ZIP local and central headers disagree");
  }
  if (localName !== name) throw new Error("ZIP local and central names disagree");
  return start;
}

class BufferedZipEntry implements ZipEntryHandle {
  readonly name: string;
  readonly size: number;
  readonly method: number;
  private readonly bytes: Uint8Array;
  private readonly dataOffset: number;
  private readonly expectedCrc: number;

  constructor(
    name: string,
    size: number,
    method: number,
    bytes: Uint8Array,
    dataOffset: number,
    expectedCrc: number,
  ) {
    this.name = name;
    this.size = size;
    this.method = method;
    this.bytes = bytes;
    this.dataOffset = dataOffset;
    this.expectedCrc = expectedCrc;
  }

  /** Synchronous materialization used only by the compatibility whole-buffer reader. */
  readSync(): Uint8Array {
    const data = this.bytes.slice(this.dataOffset, this.dataOffset + this.size);
    if (crc32(data) !== this.expectedCrc) throw new Error(`CRC mismatch in ${this.name}`);
    return data;
  }

  async read(): Promise<Uint8Array> { return this.readSync(); }

  async *chunks(chunkSize: number = DEFAULT_READ_CHUNK_SIZE): AsyncGenerator<Uint8Array> {
    assertChunkSize(chunkSize);
    let crc = 0xffffffff;
    for (let offset = 0; offset < this.size; offset += chunkSize) {
      const chunk = this.bytes.subarray(this.dataOffset + offset, this.dataOffset + Math.min(offset + chunkSize, this.size));
      crc = crc32Update(crc, chunk);
      yield chunk;
    }
    if ((crc ^ 0xffffffff) >>> 0 !== this.expectedCrc) throw new Error(`CRC mismatch in ${this.name}`);
  }
}

class RandomZipEntry implements ZipEntryHandle {
  readonly name: string;
  readonly size: number;
  readonly method: number;
  private readonly source: ZipRandomAccessSource;
  private readonly dataOffset: number;
  private readonly expectedCrc: number;
  private readonly readChunkSize: number;

  constructor(
    name: string,
    size: number,
    method: number,
    source: ZipRandomAccessSource,
    dataOffset: number,
    expectedCrc: number,
    readChunkSize: number,
  ) {
    this.name = name;
    this.size = size;
    this.method = method;
    this.source = source;
    this.dataOffset = dataOffset;
    this.expectedCrc = expectedCrc;
    this.readChunkSize = readChunkSize;
  }

  private async open(): Promise<ZipReadSession> {
    const session = await this.source.open();
    if (session.size !== this.source.size) {
      session.close();
      throw new ZipRandomAccessUnavailableError("ZIP archive changed while it was being read");
    }
    return session;
  }

  async read(): Promise<Uint8Array> {
    const session = await this.open();
    const out = new Uint8Array(this.size);
    try {
      let crc = 0xffffffff;
      for (let offset = 0; offset < this.size; offset += this.readChunkSize) {
        const chunk = await readExact(session, this.dataOffset + offset, Math.min(this.readChunkSize, this.size - offset));
        crc = crc32Update(crc, chunk);
        out.set(chunk, offset);
      }
      if ((crc ^ 0xffffffff) >>> 0 !== this.expectedCrc) throw new Error(`CRC mismatch in ${this.name}`);
      return out;
    } finally {
      session.close();
    }
  }

  async *chunks(chunkSize: number = this.readChunkSize): AsyncGenerator<Uint8Array> {
    assertChunkSize(chunkSize);
    const session = await this.open();
    try {
      let crc = 0xffffffff;
      for (let offset = 0; offset < this.size; offset += chunkSize) {
        const chunk = await readExact(session, this.dataOffset + offset, Math.min(chunkSize, this.size - offset));
        crc = crc32Update(crc, chunk);
        yield chunk;
      }
      if ((crc ^ 0xffffffff) >>> 0 !== this.expectedCrc) throw new Error(`CRC mismatch in ${this.name}`);
    } finally {
      session.close();
    }
  }
}

function crc32Update(crc: number, bytes: Uint8Array): number {
  let c = crc;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return c;
}

async function readExact(session: ZipReadSession, offset: number, length: number): Promise<Uint8Array> {
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length < 0 ||
      offset + length > session.size) {
    throw new Error("Corrupt ZIP entry data");
  }
  if (length === 0) return new Uint8Array();
  const bytes = await session.read(offset, length);
  if (!(bytes instanceof Uint8Array) || bytes.length !== length) throw new Error("Truncated ZIP archive");
  return bytes;
}

/** Parse metadata eagerly but keep stored entry data lazy. Safe for an already-owned buffer. */
export function openZipBytes(bytes: Uint8Array, options: OpenZipOptions = {}): ZipArchive {
  if (!(bytes instanceof Uint8Array)) throw new Error("Invalid ZIP bytes");
  const maxArchiveBytes = options.maxArchiveBytes ?? MAX_UINT32;
  const maxEntries = options.maxEntries ?? MAX_ZIP_ENTRIES;
  const maxEntryBytes = options.maxEntryBytes ?? MAX_UINT32;
  assertZipArchiveSize(bytes.length, maxArchiveBytes);
  if (bytes.length < 22) throw new Error("Not a ZIP archive");
  const eocd = findEocd(bytes, 0, bytes.length);
  if (eocd < 0) throw new Error("Not a ZIP archive");
  const { count, centralOffset } = parseEocd(bytes, eocd, eocd, maxEntries);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const names = new Set<string>();
  const entries: ZipEntryHandle[] = [];
  let off = centralOffset;
  for (let i = 0; i < count; i++) {
    const central = parseCentralRecord(dv, off, eocd);
    if (central.recordEnd > eocd) throw new Error("Corrupt ZIP central directory");
    const name = decodeName(bytes.subarray(off + 46, off + 46 + central.nlen));
    if (!isSafeZipEntryName(name)) throw new Error(`Unsafe ZIP entry name: ${name}`);
    if (names.has(name)) throw new Error(`Duplicate ZIP entry: ${name}`);
    names.add(name);
    if (central.localOffset + 30 > centralOffset) throw new Error("Corrupt ZIP local header");
    const local = parseLocalRecord(dv, central.localOffset);
    if (central.localOffset + 30 + local.nlen + local.elen > centralOffset) throw new Error("Corrupt ZIP entry data");
    const start = validateEntryRecords(name, central, local,
      decodeName(bytes.subarray(central.localOffset + 30, central.localOffset + 30 + local.nlen)),
      centralOffset, maxEntryBytes);
    entries.push(new BufferedZipEntry(name, central.csize, central.method, bytes, start, central.crc));
    off = central.recordEnd;
  }
  if (off !== eocd) throw new Error("Corrupt ZIP central directory");
  return {
    size: bytes.length,
    entries,
    get(name) { return entries.find((entry) => entry.name === name); },
  };
}

/**
 * Bounded random-access reader. Only the EOCD tail, one header/name at a time, and
 * explicitly requested entry chunks are read; the archive and central directory are
 * never materialized as full byte arrays.
 */
export async function openZipArchive(source: ZipRandomAccessSource, options: OpenZipOptions = {}): Promise<ZipArchive> {
  if (!source || typeof source.open !== "function") throw new Error("Invalid ZIP random-access source");
  const maxArchiveBytes = options.maxArchiveBytes ?? MAX_UINT32;
  const maxEntries = options.maxEntries ?? MAX_ZIP_ENTRIES;
  const maxEntryBytes = options.maxEntryBytes ?? MAX_UINT32;
  const readChunkSize = options.readChunkBytes ?? DEFAULT_READ_CHUNK_SIZE;
  assertChunkSize(readChunkSize);
  assertZipArchiveSize(source.size, maxArchiveBytes); // Preflight before open() or any allocation.
  if (source.size < 22) throw new Error("Not a ZIP archive");

  const session = await source.open();
  try {
    if (session.size !== source.size) throw new ZipRandomAccessUnavailableError("ZIP archive changed while it was being opened");
    // The writer emits no comment, so avoid reading a small archive wholesale just
    // to scan for EOCD. Only archives requiring the comment scan read the 64 KiB tail.
    let eocdData = await readExact(session, source.size - 22, 22);
    let eocdBase = source.size - 22;
    let eocd = findEocd(eocdData, eocdBase, source.size);
    if (eocd < 0) {
      const tailSize = Math.min(MAX_EOCD_SCAN_BYTES, source.size);
      eocdData = await readExact(session, source.size - tailSize, tailSize);
      eocdBase = source.size - tailSize;
      eocd = findEocd(eocdData, eocdBase, source.size);
    }
    if (eocd < 0) throw new Error("Not a ZIP archive");
    const eocdIndex = eocd - eocdBase;
    const { count, centralOffset } = parseEocd(eocdData, eocdIndex, eocd, maxEntries);
    const names = new Set<string>();
    const entries: ZipEntryHandle[] = [];
    let off = centralOffset;
    for (let i = 0; i < count; i++) {
      const header = await readExact(session, off, 46);
      const central = parseCentralRecord(new DataView(header.buffer, header.byteOffset, header.byteLength), 0, 46);
      if (off + central.recordEnd > eocd) throw new Error("Corrupt ZIP central directory");
      const nameBytes = await readExact(session, off + 46, central.nlen);
      const name = decodeName(nameBytes);
      if (!isSafeZipEntryName(name)) throw new Error(`Unsafe ZIP entry name: ${name}`);
      if (names.has(name)) throw new Error(`Duplicate ZIP entry: ${name}`);
      names.add(name);
      if (central.localOffset + 30 > centralOffset) throw new Error("Corrupt ZIP local header");
      const localHeader = await readExact(session, central.localOffset, 30);
      const local = parseLocalRecord(new DataView(localHeader.buffer, localHeader.byteOffset, localHeader.byteLength), 0);
      if (central.localOffset + 30 + local.nlen + local.elen > centralOffset) throw new Error("Corrupt ZIP entry data");
      const localName = decodeName(await readExact(session, central.localOffset + 30, local.nlen));
      const start = validateEntryRecords(name, central, local, localName, centralOffset, maxEntryBytes);
      entries.push(new RandomZipEntry(name, central.csize, central.method, source, start, central.crc, readChunkSize));
      off += central.recordEnd;
    }
    if (off !== eocd) throw new Error("Corrupt ZIP central directory");
    return {
      size: source.size,
      entries,
      get(name) { return entries.find((entry) => entry.name === name); },
    };
  } finally {
    session.close();
  }
}

/** Compatibility whole-buffer parser. Prefer openZipBytes/openZipArchive for restore. */
export function readZip(bytes: Uint8Array): ZipEntryData[] {
  return openZipBytes(bytes).entries.map((entry) => {
    if (!(entry instanceof BufferedZipEntry)) throw new Error("Invalid buffered ZIP entry");
    return { name: entry.name, data: entry.readSync(), method: entry.method };
  });
}

/** base64 → Uint8Array, rejecting an oversized decoded result before atob allocates it. */
export function b64ToBytes(b64: string, maxBytes: number = MAX_UINT32): Uint8Array {
  if (typeof b64 !== "string") throw new Error("Invalid base64 data");
  let encodedLength = 0;
  let padding = 0;
  let sawPadding = false;
  for (let i = 0; i < b64.length; i++) {
    const code = b64.charCodeAt(i);
    if (code <= 0x20) continue;
    encodedLength++;
    if (b64[i] === "=") {
      if (!sawPadding) padding = 0;
      sawPadding = true;
      padding++;
    } else {
      sawPadding = false;
      padding = 0;
    }
  }
  const decodedLength = Math.floor(encodedLength * 3 / 4) - padding;
  if (!Number.isSafeInteger(decodedLength) || decodedLength < 0 || decodedLength > maxBytes) {
    throw new ZipLimitError("Decoded data is too large");
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Uint8Array → base64 */
export function bytesToB64(bytes: Uint8Array): string {
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(bin);
}
