// Pure-JS Xbox 360 STFS container reader, streaming SHA-256, and ReXGlue ContentManager .header builder.
// Matches sdk-fh1nx's StfsContainerDevice and XCONTENT_AGGREGATE_DATA byte-for-byte; works in Web Workers and Node.

export const FH1_TITLE_ID = 0x4d5309c9;
export const CONTENT_TYPE_MARKETPLACE = 0x00000002;
export const CONTENT_TYPE_TITLE_UPDATE = 0x000b0000;
export const DUMMY_DEVICE_ID_HDD = 1;

const STFS_BLOCK_SIZE = 0x1000;
const STFS_END_OF_CHAIN = 0xffffff;
const BLOCKS_PER_HASH_LEVEL = [170, 28900, 4913000];
const AGGREGATE_DATA_SIZE = 0x148;
const HEADER_WITH_LICENSE_SIZE = 0x14c;

// Compact incremental SHA-256 (FIPS 180-4) so multi-hundred-MB STFS packages hash in 4 MB chunks without OOM.
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export class Sha256 {
  constructor() {
    this.h = new Uint32Array([
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
      0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
    ]);
    this.w = new Uint32Array(64);
    this.buf = new Uint8Array(64);
    this.bufLen = 0;
    this.totalBytes = 0n;
  }

  _compress(block, offset) {
    const w = this.w;
    for (let i = 0; i < 16; i++) {
      const p = offset + i * 4;
      w[i] = ((block[p] << 24) | (block[p + 1] << 16) | (block[p + 2] << 8) | block[p + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = this.h[0], b = this.h[1], c = this.h[2], d = this.h[3];
    let e = this.h[4], f = this.h[5], g = this.h[6], h = this.h[7];
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    this.h[0] = (this.h[0] + a) >>> 0;
    this.h[1] = (this.h[1] + b) >>> 0;
    this.h[2] = (this.h[2] + c) >>> 0;
    this.h[3] = (this.h[3] + d) >>> 0;
    this.h[4] = (this.h[4] + e) >>> 0;
    this.h[5] = (this.h[5] + f) >>> 0;
    this.h[6] = (this.h[6] + g) >>> 0;
    this.h[7] = (this.h[7] + h) >>> 0;
  }

  update(bytes) {
    let offset = 0;
    const len = bytes.length;
    this.totalBytes += BigInt(len);
    if (this.bufLen > 0) {
      const need = Math.min(64 - this.bufLen, len);
      this.buf.set(bytes.subarray(0, need), this.bufLen);
      this.bufLen += need;
      offset += need;
      if (this.bufLen === 64) {
        this._compress(this.buf, 0);
        this.bufLen = 0;
      }
    }
    while (offset + 64 <= len) {
      this._compress(bytes, offset);
      offset += 64;
    }
    if (offset < len) {
      this.buf.set(bytes.subarray(offset), 0);
      this.bufLen = len - offset;
    }
    return this;
  }

  digestHex(uppercase = false) {
    const bitLen = this.totalBytes * 8n;
    const padLen = ((this.bufLen + 9 <= 64) ? 64 : 128) - this.bufLen;
    const pad = new Uint8Array(padLen);
    pad[0] = 0x80;
    const dv = new DataView(pad.buffer);
    dv.setBigUint64(padLen - 8, bitLen, false);
    this.update(pad);
    let hex = '';
    for (let i = 0; i < 8; i++) {
      hex += this.h[i].toString(16).padStart(8, '0');
    }
    return uppercase ? hex.toUpperCase() : hex;
  }
}

export async function sha256Source(source, uppercase = true, chunkSize = 4 * 1024 * 1024) {
  const hasher = new Sha256();
  if (typeof source.chunks === 'function') {
    for await (const chunk of source.chunks(chunkSize)) {
      hasher.update(chunk);
    }
  } else {
    for (let off = 0; off < source.size; off += chunkSize) {
      hasher.update(await source.read(off, Math.min(chunkSize, source.size - off)));
    }
  }
  return hasher.digestHex(uppercase);
}

function readBe32(bytes, offset) {
  return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
}

function readBe16(bytes, offset) {
  return ((bytes[offset] << 8) | bytes[offset + 1]) >>> 0;
}

function readLe16(bytes, offset) {
  return (bytes[offset] | (bytes[offset + 1] << 8)) >>> 0;
}

function readLe24(bytes, offset) {
  return (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16)) >>> 0;
}

function bytesToUpperHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0').toUpperCase();
  }
  return out;
}

function decodeUtf16Be(bytes, offset, maxChars) {
  let out = '';
  for (let i = 0; i < maxChars; i++) {
    const code = (bytes[offset + i * 2] << 8) | bytes[offset + i * 2 + 1];
    if (code === 0) break;
    out += String.fromCharCode(code);
  }
  return out;
}

export function isStfsHeader(bytes) {
  if (!bytes || bytes.length < 4) return false;
  const m = readBe32(bytes, 0);
  // 'CON ' (0x434F4E20), 'PIRS' (0x50495253), 'LIVE' (0x4C495645)
  return m === 0x434f4e20 || m === 0x50495253 || m === 0x4c495645;
}

export function canonicalPackageId(contentIdHex, catalog = null, fallbackName = '') {
  const cid = String(contentIdHex || '').trim().toUpperCase();
  if (catalog && Array.isArray(catalog.packages)) {
    const found = catalog.packages.find((p) => String(p.content_id || '').toUpperCase() === cid);
    if (found && found.package_id) return String(found.package_id).toUpperCase();
  }
  if (cid.length === 40) return `${cid}4D`;
  return String(fallbackName || '').trim().slice(0, 42);
}

// Builds the exact binary .header file read by sdk-fh1nx's ContentManager:
//   0x000..0x003: BE u32 device_id (1)
//   0x004..0x007: BE u32 content_type (0x00000002 Marketplace)
//   0x008..0x107: UTF-16BE display_name[128]
//   0x108..0x131: ASCII file_name[42] (package_id)
//   0x132..0x137: padding (6 zero bytes)
//   0x138..0x13F: BE u64 xuid (0)
//   0x140..0x143: BE u32 title_id (0x4D5309C9)
//   0x144..0x147: trailing alignment padding (4 zero bytes)
//   0x148..0x14B: LE u32 license_mask (present when licenseMask !== 0)
export function buildContentHeader({
  packageId,
  displayName = '',
  licenseMask = 0,
  titleId = FH1_TITLE_ID,
  contentType = CONTENT_TYPE_MARKETPLACE,
}) {
  const mask = licenseMask >>> 0;
  const total = mask !== 0 ? HEADER_WITH_LICENSE_SIZE : AGGREGATE_DATA_SIZE;
  const buf = new Uint8Array(total);
  const dv = new DataView(buf.buffer);
  dv.setUint32(0x000, DUMMY_DEVICE_ID_HDD, false);
  dv.setUint32(0x004, contentType >>> 0, false);

  const nameStr = String(displayName || '');
  const maxChars = Math.min(nameStr.length, 127);
  for (let i = 0; i < maxChars; i++) {
    const code = nameStr.charCodeAt(i);
    buf[0x008 + i * 2] = (code >>> 8) & 0xff;
    buf[0x008 + i * 2 + 1] = code & 0xff;
  }

  const pkgBytes = new TextEncoder().encode(String(packageId || ''));
  const pkgLen = Math.min(pkgBytes.length, 42);
  buf.set(pkgBytes.subarray(0, pkgLen), 0x108);

  dv.setBigUint64(0x138, 0n, false);
  dv.setUint32(0x140, titleId >>> 0, false);
  if (mask !== 0) {
    dv.setUint32(0x148, mask, true);
  }
  return buf;
}

export async function parseStfs(source) {
  if (!source || source.size < 0x500) {
    throw new Error(`${source?.name || 'STFS'}: file is too small to be an Xbox 360 STFS package`);
  }
  const header = await source.read(0, Math.min(0x1000, source.size));
  if (!isStfsHeader(header)) {
    throw new Error(`${source.name || 'STFS'}: missing CON / PIRS / LIVE header`);
  }

  const magic = new TextDecoder().decode(header.subarray(0, 4));
  let licenseMask = 0;
  for (let i = 0; i < 16; i++) {
    const base = 0x22c + i * 16;
    const bits = readBe32(header, base + 8);
    const flags = readBe32(header, base + 12);
    if (flags !== 0) {
      licenseMask = (licenseMask | bits) >>> 0;
    }
  }
  const contentIdHex = bytesToUpperHex(header.subarray(0x32c, 0x340));
  const headerSize = readBe32(header, 0x340);
  const contentType = readBe32(header, 0x344);
  const titleId = readBe32(header, 0x360);
  const volumeType = readBe32(header, 0x3a9);
  if (volumeType !== 0) {
    throw new Error(`${source.name || 'STFS'}: unsupported volume type ${volumeType} (expected STFS=0)`);
  }

  const descFlags = header[0x37b];
  const readOnly = (descFlags & 1) !== 0;
  const rootActiveIndex = (descFlags >>> 1) & 1;
  const fileTableBlockCount = readLe16(header, 0x37c);
  const fileTableBlockNumber = readLe24(header, 0x37e);
  const totalBlockCount = readBe32(header, 0x395);
  const displayName = decodeUtf16Be(header, 0x411, 128);

  const alignedHeader = (headerSize + 0xfff) & ~0xfff;
  const baseOffset = Math.max(0xa000, alignedHeader);
  const blocksPerHashTable = readOnly ? 1 : 2;
  const tableSizeShift = readOnly ? 0 : 1;
  const blockStep0 = BLOCKS_PER_HASH_LEVEL[0] + blocksPerHashTable;
  const blockStep1 = BLOCKS_PER_HASH_LEVEL[1] + (BLOCKS_PER_HASH_LEVEL[0] + 1) * blocksPerHashTable;

  const hashTableCache = new Map();

  function dataBlockToBacking(blockIndex) {
    let adj = 0;
    if (blockIndex >= BLOCKS_PER_HASH_LEVEL[0]) {
      adj += (Math.floor(blockIndex / BLOCKS_PER_HASH_LEVEL[0]) + 1) << tableSizeShift;
    }
    if (blockIndex >= BLOCKS_PER_HASH_LEVEL[1]) {
      adj += (Math.floor(blockIndex / BLOCKS_PER_HASH_LEVEL[1]) + 1) << tableSizeShift;
    }
    return blockIndex + adj + (1 << tableSizeShift);
  }

  // As sdk-fh1nx's BlockToHashBlockNumberSTFS. The first table of a level comes before the tables of the levels above it,
  // so only the later ones are moved by those.
  function hashTableOffset(blockIndex, level) {
    const [perL0, perL1] = BLOCKS_PER_HASH_LEVEL;
    let backing;
    if (level === 0) {
      backing = blockIndex < perL0 ? 0 : Math.floor(blockIndex / perL0) * blockStep0 + (Math.floor(blockIndex / perL1) + 1) * blocksPerHashTable;
      if (blockIndex >= perL1) backing += blocksPerHashTable;
    } else if (level === 1) {
      backing = blockIndex < perL1 ? blockStep0 : Math.floor(blockIndex / perL1) * blockStep1 + blocksPerHashTable;
    } else {
      backing = blockStep1;
    }
    return baseOffset + backing * STFS_BLOCK_SIZE;
  }

  async function readHashTable(offset) {
    let cached = hashTableCache.get(offset);
    if (!cached) {
      cached = await source.read(offset, STFS_BLOCK_SIZE);
      // Bound cache size on very large packages (keeps memory tiny).
      if (hashTableCache.size > 256) hashTableCache.clear();
      hashTableCache.set(offset, cached);
    }
    return cached;
  }

  async function nextBlockFromHash(blockIndex) {
    let l0Offset = hashTableOffset(blockIndex, 0);
    if (!readOnly) {
      if (totalBlockCount <= BLOCKS_PER_HASH_LEVEL[0]) {
        if (rootActiveIndex) l0Offset += STFS_BLOCK_SIZE;
      } else {
        let l1Offset = hashTableOffset(blockIndex, 1);
        if (totalBlockCount <= BLOCKS_PER_HASH_LEVEL[1]) {
          if (rootActiveIndex) l1Offset += STFS_BLOCK_SIZE;
        } else {
          let l2Offset = hashTableOffset(blockIndex, 2);
          if (rootActiveIndex) l2Offset += STFS_BLOCK_SIZE;
          const l2Table = await readHashTable(l2Offset);
          const l2Idx = Math.floor(blockIndex / BLOCKS_PER_HASH_LEVEL[1]) % BLOCKS_PER_HASH_LEVEL[0];
          const l2Info = readBe32(l2Table, l2Idx * 24 + 20);
          if ((l2Info >>> 30) & 1) l1Offset += STFS_BLOCK_SIZE;
        }
        const l1Table = await readHashTable(l1Offset);
        const l1Idx = Math.floor(blockIndex / BLOCKS_PER_HASH_LEVEL[0]) % BLOCKS_PER_HASH_LEVEL[0];
        const l1Info = readBe32(l1Table, l1Idx * 24 + 20);
        if ((l1Info >>> 30) & 1) l0Offset += STFS_BLOCK_SIZE;
      }
    }
    const l0Table = await readHashTable(l0Offset);
    const l0Idx = blockIndex % BLOCKS_PER_HASH_LEVEL[0];
    return readBe32(l0Table, l0Idx * 24 + 20) & 0xffffff;
  }

  async function readChain(startBlock, maxBlocks, contiguous) {
    const chain = [];
    let block = startBlock;
    for (let i = 0; i < maxBlocks; i++) {
      if (block === STFS_END_OF_CHAIN || block >= totalBlockCount) break;
      chain.push(block);
      block = contiguous ? block + 1 : await nextBlockFromHash(block);
    }
    if (new Set(chain).size !== chain.length) {
      throw new Error(`${source.name || 'STFS'}: damaged package, a block chain repeats itself`);
    }
    return chain;
  }

  // Read directory table
  const tableBlocks = await readChain(fileTableBlockNumber, fileTableBlockCount, false);
  const damagedList = `${source.name || 'STFS'}: damaged file list, the package cannot be unpacked completely`;
  if (tableBlocks.length !== fileTableBlockCount) throw new Error(damagedList);
  const rawTable = new Uint8Array(tableBlocks.length * STFS_BLOCK_SIZE);
  for (let i = 0; i < tableBlocks.length; i++) {
    const off = baseOffset + dataBlockToBacking(tableBlocks[i]) * STFS_BLOCK_SIZE;
    const blockData = await source.read(off, STFS_BLOCK_SIZE);
    if (blockData.length !== STFS_BLOCK_SIZE) throw new Error(damagedList);
    rawTable.set(blockData, i * STFS_BLOCK_SIZE);
  }

  const entries = [];
  const asciiDecoder = new TextDecoder('ascii');
  for (let pos = 0; pos + 64 <= rawTable.length; pos += 64) {
    if (rawTable[pos] === 0) break;
    const flags = rawTable[pos + 40];
    const nameLen = flags & 0x3f;
    if (nameLen === 0 || nameLen > 40) break;
    const name = asciiDecoder.decode(rawTable.subarray(pos, pos + nameLen)).replace(/\0+$/, '');
    const contiguous = (flags & 0x40) !== 0;
    const isDir = (flags & 0x80) !== 0;
    const validBlocks = readLe24(rawTable, pos + 41);
    const startBlock = readLe24(rawTable, pos + 47);
    const dirIndex = readBe16(rawTable, pos + 50);
    const length = readBe32(rawTable, pos + 52);
    entries.push({ name, contiguous, isDir, validBlocks, startBlock, dirIndex, length });
  }

  function resolvePath(idx) {
    const parts = [];
    let cur = idx;
    const seen = new Set();
    while (cur !== 0xffff && cur < entries.length && !seen.has(cur)) {
      seen.add(cur);
      parts.push(entries[cur].name);
      cur = entries[cur].dirIndex;
    }
    parts.reverse();
    return parts.join('/');
  }

  const files = [];
  for (let i = 0; i < entries.length; i++) {
    const ent = entries[i];
    if (ent.isDir) continue;
    const filePath = resolvePath(i);
    if (!filePath) continue;
    const fileSize = ent.length;
    const needBlocks = Math.max(ent.validBlocks, Math.ceil(fileSize / STFS_BLOCK_SIZE));

    const chunks = async function* (batchBytes = 1024 * 1024) {
      if (fileSize === 0) return;
      const chain = await readChain(ent.startBlock, needBlocks, ent.contiguous);
      let remaining = fileSize;
      let idx = 0;
      const maxBlocksPerBatch = Math.max(1, Math.floor(batchBytes / STFS_BLOCK_SIZE));

      while (idx < chain.length && remaining > 0) {
        // Coalesce contiguous backing blocks so large DLC files stream quickly with minimal read() calls.
        const firstBacking = dataBlockToBacking(chain[idx]);
        let runBlocks = 1;
        while (
          idx + runBlocks < chain.length &&
          runBlocks < maxBlocksPerBatch &&
          dataBlockToBacking(chain[idx + runBlocks]) === firstBacking + runBlocks &&
          runBlocks * STFS_BLOCK_SIZE < remaining
        ) {
          runBlocks++;
        }
        const byteCount = Math.min(remaining, runBlocks * STFS_BLOCK_SIZE);
        const off = baseOffset + firstBacking * STFS_BLOCK_SIZE;
        const data = await source.read(off, byteCount);
        if (data.length !== byteCount) {
          throw new Error(`${source.name || 'STFS'}: truncated read for ${filePath} (expected ${byteCount}, got ${data.length})`);
        }
        yield data;
        remaining -= data.length;
        idx += runBlocks;
      }
      if (remaining !== 0) {
        throw new Error(`${source.name || 'STFS'}: short block chain for ${filePath} (${remaining} bytes missing)`);
      }
    };

    const readAll = async () => {
      const out = new Uint8Array(fileSize);
      let pos = 0;
      for await (const chunk of chunks()) {
        out.set(chunk, pos);
        pos += chunk.length;
      }
      return out;
    };

    files.push({
      path: filePath,
      size: fileSize,
      chunks,
      read: async (offset, length) => {
        const all = await readAll();
        return all.subarray(offset, offset + length);
      },
    });
  }

  return {
    magic,
    contentType,
    titleId,
    contentIdHex,
    displayName,
    licenseMask,
    readOnly,
    files,
  };
}
