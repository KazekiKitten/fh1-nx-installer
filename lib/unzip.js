// Pure-JS ZIP reader supporting standard EOCD, ZIP64, Store (method 0, zero-copy random access),
// and Deflate (method 8, via DecompressionStream('deflate-raw')). Works in Web Workers and Node 18+.

const SIG_LFH = 0x04034b50;
const SIG_CDH = 0x02014b50;
const SIG_EOCD = 0x06054b50;
const SIG_ZIP64_LOC = 0x07064b50;
const SIG_ZIP64_EOCD = 0x06064b50;

function readLe16(b, o) {
  return (b[o] | (b[o + 1] << 8)) >>> 0;
}

function readLe32(b, o) {
  return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
}

function readLe64Number(b, o) {
  const lo = readLe32(b, o);
  const hi = readLe32(b, o + 4);
  return hi * 0x100000000 + lo;
}

export function isZipHeader(bytes) {
  if (!bytes || bytes.length < 4) return false;
  const sig = readLe32(bytes, 0);
  return sig === SIG_LFH || sig === SIG_EOCD;
}

async function inflateRawStream(source, startOffset, compSize) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser/runtime does not support DecompressionStream("deflate-raw") for compressed .zip files');
  }
  const CHUNK = 1024 * 1024;
  let pos = 0;
  const compressed = new ReadableStream({
    async pull(controller) {
      if (pos >= compSize) {
        controller.close();
        return;
      }
      const len = Math.min(CHUNK, compSize - pos);
      const data = await source.read(startOffset + pos, len);
      pos += data.length;
      if (data.length === 0) {
        controller.close();
        return;
      }
      controller.enqueue(data);
    },
  });
  return compressed.pipeThrough(new DecompressionStream('deflate-raw'));
}

export async function listZipEntries(source) {
  if (!source || source.size < 22) {
    throw new Error(`${source?.name || 'ZIP'}: file too small to be a ZIP archive`);
  }

  // Locate EOCD within trailing 64 KiB + 22 bytes.
  const tailLen = Math.min(source.size, 65557);
  const tailStart = source.size - tailLen;
  const tail = await source.read(tailStart, tailLen);

  let eocdPos = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (readLe32(tail, i) === SIG_EOCD) {
      const commentLen = readLe16(tail, i + 20);
      if (i + 22 + commentLen === tail.length) {
        eocdPos = i;
        break;
      }
    }
  }
  if (eocdPos < 0) {
    throw new Error(`${source.name || 'ZIP'}: central directory not found`);
  }

  let entryCount = readLe16(tail, eocdPos + 10);
  let cdSize = readLe32(tail, eocdPos + 12);
  let cdOffset = readLe32(tail, eocdPos + 16);

  // Check for ZIP64 locator immediately preceding EOCD.
  if (
    (entryCount === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) &&
    eocdPos >= 20 &&
    readLe32(tail, eocdPos - 20) === SIG_ZIP64_LOC
  ) {
    const zip64EocdOff = readLe64Number(tail, eocdPos - 12);
    const z64 = await source.read(zip64EocdOff, 56);
    if (z64.length < 56 || readLe32(z64, 0) !== SIG_ZIP64_EOCD) {
      throw new Error(`${source.name || 'ZIP'}: invalid ZIP64 central directory record`);
    }
    entryCount = readLe64Number(z64, 32);
    cdSize = readLe64Number(z64, 40);
    cdOffset = readLe64Number(z64, 48);
  }

  const cd = await source.read(cdOffset, cdSize);
  const decoder = new TextDecoder('utf-8');
  const entries = [];

  let pos = 0;
  for (let i = 0; i < entryCount && pos + 46 <= cd.length; i++) {
    if (readLe32(cd, pos) !== SIG_CDH) {
      throw new Error(`${source.name || 'ZIP'}: corrupt central directory entry`);
    }
    const flags = readLe16(cd, pos + 8);
    const method = readLe16(cd, pos + 10);
    let compSize = readLe32(cd, pos + 20);
    let uncompSize = readLe32(cd, pos + 24);
    const nameLen = readLe16(cd, pos + 28);
    const extraLen = readLe16(cd, pos + 30);
    const commentLen = readLe16(cd, pos + 32);
    let localOff = readLe32(cd, pos + 42);

    const rawName = decoder.decode(cd.subarray(pos + 46, pos + 46 + nameLen));
    const extraStart = pos + 46 + nameLen;
    const extraEnd = extraStart + extraLen;

    // Parse ZIP64 extra field (0x0001) when needed.
    if (uncompSize === 0xffffffff || compSize === 0xffffffff || localOff === 0xffffffff) {
      let ex = extraStart;
      while (ex + 4 <= extraEnd) {
        const headerId = readLe16(cd, ex);
        const fieldSize = readLe16(cd, ex + 2);
        ex += 4;
        if (headerId === 0x0001) {
          let p = ex;
          if (uncompSize === 0xffffffff && p + 8 <= ex + fieldSize) {
            uncompSize = readLe64Number(cd, p);
            p += 8;
          }
          if (compSize === 0xffffffff && p + 8 <= ex + fieldSize) {
            compSize = readLe64Number(cd, p);
            p += 8;
          }
          if (localOff === 0xffffffff && p + 8 <= ex + fieldSize) {
            localOff = readLe64Number(cd, p);
          }
          break;
        }
        ex += fieldSize;
      }
    }

    pos = extraEnd + commentLen;
    const normalized = rawName.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!normalized || normalized.endsWith('/')) continue;
    if (flags & 1) {
      throw new Error(`${source.name || 'ZIP'}: encrypted entry "${normalized}" is not supported`);
    }
    if (method !== 0 && method !== 8) {
      throw new Error(`${source.name || 'ZIP'}: unsupported compression method ${method} on "${normalized}"`);
    }

    let resolvedDataOffset = -1;
    async function getDataOffset() {
      if (resolvedDataOffset >= 0) return resolvedDataOffset;
      const lfh = await source.read(localOff, 30);
      if (lfh.length < 30 || readLe32(lfh, 0) !== SIG_LFH) {
        throw new Error(`${source.name || 'ZIP'}: invalid local file header for "${normalized}"`);
      }
      const lfhNameLen = readLe16(lfh, 26);
      const lfhExtraLen = readLe16(lfh, 28);
      resolvedDataOffset = localOff + 30 + lfhNameLen + lfhExtraLen;
      return resolvedDataOffset;
    }

    let inflatedCache = null;
    async function readInflatedAll() {
      if (inflatedCache) return inflatedCache;
      const dataOffset = await getDataOffset();
      const stream = await inflateRawStream(source, dataOffset, compSize);
      const reader = stream.getReader();
      const out = new Uint8Array(uncompSize);
      let written = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (written + value.length > out.length) {
          throw new Error(`${source.name || 'ZIP'}: inflated size exceeds header for "${normalized}"`);
        }
        out.set(value, written);
        written += value.length;
      }
      if (written !== uncompSize) {
        throw new Error(`${source.name || 'ZIP'}: truncated deflate stream for "${normalized}"`);
      }
      inflatedCache = out;
      return out;
    }

    const entry = {
      name: normalized.split('/').pop(),
      path: normalized,
      size: uncompSize,
      method,
      async read(offset, length) {
        if (length === 0) return new Uint8Array(0);
        if (method === 0) {
          const dataOffset = await getDataOffset();
          return source.read(dataOffset + offset, Math.min(length, uncompSize - offset));
        }
        const full = await readInflatedAll();
        return full.subarray(offset, Math.min(offset + length, full.length));
      },
      async *chunks(chunkSize = 4 * 1024 * 1024) {
        if (uncompSize === 0) return;
        const dataOffset = await getDataOffset();
        if (method === 0) {
          for (let off = 0; off < uncompSize; off += chunkSize) {
            yield await source.read(dataOffset + off, Math.min(chunkSize, uncompSize - off));
          }
          return;
        }
        if (inflatedCache) {
          for (let off = 0; off < inflatedCache.length; off += chunkSize) {
            yield inflatedCache.subarray(off, Math.min(off + chunkSize, inflatedCache.length));
          }
          return;
        }
        const stream = await inflateRawStream(source, dataOffset, compSize);
        const reader = stream.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          yield value;
        }
      },
    };
    entries.push(entry);
  }

  return entries;
}
