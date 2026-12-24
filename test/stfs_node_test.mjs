// Pure-JS Node test suite for FH1-nx installer STFS, ZIP, SHA-256, .header layout, TU4, and DLC packaging.
// Run: node test/stfs_node_test.mjs

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

import {
  CONTENT_TYPE_MARKETPLACE,
  CONTENT_TYPE_TITLE_UPDATE,
  FH1_TITLE_ID,
  Sha256,
  buildContentHeader,
  canonicalPackageId,
  isStfsHeader,
  parseStfs,
  sha256Source,
} from '../lib/stfs.js';
import { isZipHeader, listZipEntries } from '../lib/unzip.js';
import { ZipWriter, crc32Update, zipSize } from '../lib/zip.js';
import { createPackage, applyLsfgToTemplate, identifyGame } from '../lib/installer.js';
import { prepareLsfg } from '../lib/lsfg.js';

const BLOCK_SIZE = 0x1000;

function memSource(bytes, name = 'mem.bin', relPath = null) {
  return {
    name,
    path: relPath || name,
    size: bytes.length,
    read: async (offset, length) => bytes.subarray(offset, offset + length),
  };
}

// Builds a valid synthetic Xbox 360 STFS container in memory (readOnly=true or false, multi-block files, nested dirs).
function buildSyntheticStfs({
  magic = 'LIVE',
  titleId = FH1_TITLE_ID,
  contentType = CONTENT_TYPE_MARKETPLACE,
  contentIdHex = '6F6992766050D818245ADD408031E280FB5F4E63',
  displayName = 'Rally Expansion Pack',
  licenseMask = 0x00000001,
  readOnly = true,
  files = [],
}) {
  const baseOffset = 0xa000;
  const bph = readOnly ? 1 : 2;

  // Build directory tree (unique parent dirs + leaf files).
  const dirIndexByPath = new Map();
  const dirEntries = [];

  function ensureDir(dirPath) {
    if (!dirPath) return 0xffff;
    if (dirIndexByPath.has(dirPath)) return dirIndexByPath.get(dirPath);
    const slash = dirPath.lastIndexOf('/');
    const parentPath = slash >= 0 ? dirPath.slice(0, slash) : '';
    const name = slash >= 0 ? dirPath.slice(slash + 1) : dirPath;
    const parentIdx = ensureDir(parentPath);
    const idx = dirEntries.length;
    dirEntries.push({ name, isDir: true, dirIndex: parentIdx, startBlock: 0, validBlocks: 0, length: 0, contiguous: false });
    dirIndexByPath.set(dirPath, idx);
    return idx;
  }

  // Block 0 is the first block of the file table (64 entries each, the others come last); file data starts at block 1.
  let nextDataBlock = 1;
  const blockNextMap = new Map();
  blockNextMap.set(0, 0xffffff);
  const blockPayloads = new Map();

  for (const f of files) {
    const norm = f.path.replace(/\\/g, '/').replace(/^\/+/, '');
    const slash = norm.lastIndexOf('/');
    const parentPath = slash >= 0 ? norm.slice(0, slash) : '';
    const name = slash >= 0 ? norm.slice(slash + 1) : norm;
    const parentIdx = ensureDir(parentPath);
    const data = f.bytes;
    const blockCount = Math.max(1, Math.ceil(data.length / BLOCK_SIZE));
    const startBlock = nextDataBlock;
    for (let b = 0; b < blockCount; b++) {
      const cur = nextDataBlock++;
      const chunk = new Uint8Array(BLOCK_SIZE);
      chunk.set(data.subarray(b * BLOCK_SIZE, Math.min(data.length, (b + 1) * BLOCK_SIZE)), 0);
      blockPayloads.set(cur, chunk);
      blockNextMap.set(cur, b + 1 < blockCount ? cur + 1 : 0xffffff);
    }
    dirEntries.push({
      name,
      isDir: false,
      dirIndex: parentIdx,
      startBlock,
      validBlocks: blockCount,
      length: data.length,
      contiguous: Boolean(f.contiguous),
    });
  }

  const tableBlocks = [0];
  while (tableBlocks.length * 64 < dirEntries.length) {
    blockNextMap.set(tableBlocks.at(-1), nextDataBlock);
    blockNextMap.set(nextDataBlock, 0xffffff);
    tableBlocks.push(nextDataBlock++);
  }
  const totalBlocks = nextDataBlock;
  assert(totalBlocks <= 28900, 'synthetic test builder supports up to 28900 blocks');

  // Serialize 64-byte STFS directory entries into the file table.
  const fileTableBlock = new Uint8Array(BLOCK_SIZE * tableBlocks.length);
  const enc = new TextEncoder();
  for (let i = 0; i < dirEntries.length; i++) {
    const e = dirEntries[i];
    const off = i * 64;
    const nameBytes = enc.encode(e.name);
    fileTableBlock.set(nameBytes.subarray(0, 40), off);
    const flags = (nameBytes.length & 0x3f) | (e.contiguous ? 0x40 : 0) | (e.isDir ? 0x80 : 0);
    fileTableBlock[off + 40] = flags;
    fileTableBlock[off + 41] = e.validBlocks & 0xff;
    fileTableBlock[off + 42] = (e.validBlocks >>> 8) & 0xff;
    fileTableBlock[off + 43] = (e.validBlocks >>> 16) & 0xff;
    fileTableBlock[off + 44] = e.validBlocks & 0xff;
    fileTableBlock[off + 45] = (e.validBlocks >>> 8) & 0xff;
    fileTableBlock[off + 46] = (e.validBlocks >>> 16) & 0xff;
    fileTableBlock[off + 47] = e.startBlock & 0xff;
    fileTableBlock[off + 48] = (e.startBlock >>> 8) & 0xff;
    fileTableBlock[off + 49] = (e.startBlock >>> 16) & 0xff;
    fileTableBlock[off + 50] = (e.dirIndex >>> 8) & 0xff;
    fileTableBlock[off + 51] = e.dirIndex & 0xff;
    fileTableBlock[off + 52] = (e.length >>> 24) & 0xff;
    fileTableBlock[off + 53] = (e.length >>> 16) & 0xff;
    fileTableBlock[off + 54] = (e.length >>> 8) & 0xff;
    fileTableBlock[off + 55] = e.length & 0xff;
  }
  tableBlocks.forEach((b, i) => blockPayloads.set(b, fileTableBlock.subarray(i * BLOCK_SIZE, (i + 1) * BLOCK_SIZE)));

  // As sdk-fh1nx's BlockToOffsetSTFS and BlockToHashBlockNumberSTFS: a hash table before every 170 blocks, and the level 1
  // table after the first 170.
  const dataBacking = (b) => b + (Math.floor(b / 170) + 1) * bph + (b >= 170 ? bph : 0);
  const l0Backing = (b) => (b < 170 ? 0 : Math.floor(b / 170) * (170 + bph) + bph);
  const l1Backing = 170 + bph;
  const backingCount = dataBacking(totalBlocks - 1) + 1;
  const buf = new Uint8Array(baseOffset + backingCount * BLOCK_SIZE);
  const dv = new DataView(buf.buffer);

  buf.set(enc.encode(magic), 0x000);
  // License entry 0 at 0x22C
  dv.setBigUint64(0x22c, 0xffffffffffffffffn, false);
  dv.setUint32(0x22c + 8, licenseMask >>> 0, false);
  dv.setUint32(0x22c + 12, licenseMask !== 0 ? 1 : 0, false);

  // Content ID (20 bytes at 0x32C)
  for (let i = 0; i < 20; i++) {
    buf[0x32c + i] = parseInt(contentIdHex.slice(i * 2, i * 2 + 2), 16);
  }
  dv.setUint32(0x340, baseOffset, false); // header_size
  dv.setUint32(0x344, contentType >>> 0, false);
  dv.setUint32(0x360, titleId >>> 0, false);
  buf[0x379] = 0x24; // descriptor size
  buf[0x37b] = readOnly ? 0x01 : 0x02; // readOnly or root_active_index=1 for RW
  dv.setUint16(0x37c, tableBlocks.length, true); // file_table_block_count (LE)
  buf[0x37e] = 0; // file_table_block_number = 0 (LE24)
  dv.setUint32(0x395, totalBlocks, false);
  dv.setUint32(0x3a9, 0, false); // volume_type = STFS

  for (let i = 0; i < displayName.length; i++) {
    const ch = displayName.charCodeAt(i);
    buf[0x411 + i * 2] = (ch >>> 8) & 0xff;
    buf[0x411 + i * 2 + 1] = ch & 0xff;
  }

  // Write the hash tables (the second copy of each for RW: root_active_index=1, and the level 1 entries say so too)
  const copy = readOnly ? 0 : 1;
  for (let b = 0; b < totalBlocks; b++) {
    const next = blockNextMap.get(b) ?? 0xffffff;
    const l0Off = baseOffset + (l0Backing(b) + copy) * BLOCK_SIZE;
    dv.setUint32(l0Off + (b % 170) * 24 + 20, (0x80 << 24) | (next & 0xffffff), false);
    if (totalBlocks > 170) {
      dv.setUint32(baseOffset + (l1Backing + copy) * BLOCK_SIZE + Math.floor(b / 170) * 24 + 20, copy << 30, false);
    }
  }

  // Write data blocks
  for (let b = 0; b < totalBlocks; b++) {
    buf.set(blockPayloads.get(b), baseOffset + dataBacking(b) * BLOCK_SIZE);
  }

  return buf;
}

// Builds a standard ZIP archive containing either Stored (0) or Deflated (8) entries.
function buildTestZip(items) {
  const chunks = [];
  const cdRecords = [];
  let offset = 0;
  const enc = new TextEncoder();

  for (const item of items) {
    const nameBytes = enc.encode(item.path);
    const raw = item.bytes;
    const deflate = Boolean(item.deflate);
    const payload = deflate ? new Uint8Array(zlib.deflateRawSync(raw)) : raw;
    const crc = crc32Update(0, raw);

    const lfh = new Uint8Array(30 + nameBytes.length);
    const ldv = new DataView(lfh.buffer);
    ldv.setUint32(0, 0x04034b50, true);
    ldv.setUint16(4, 20, true);
    ldv.setUint16(6, 0x0800, true);
    ldv.setUint16(8, deflate ? 8 : 0, true);
    ldv.setUint32(14, crc, true);
    ldv.setUint32(18, payload.length, true);
    ldv.setUint32(22, raw.length, true);
    ldv.setUint16(26, nameBytes.length, true);
    lfh.set(nameBytes, 30);

    chunks.push(lfh, payload);

    const cdh = new Uint8Array(46 + nameBytes.length);
    const cdv = new DataView(cdh.buffer);
    cdv.setUint32(0, 0x02014b50, true);
    cdv.setUint16(4, 20, true);
    cdv.setUint16(6, 20, true);
    cdv.setUint16(8, 0x0800, true);
    cdv.setUint16(10, deflate ? 8 : 0, true);
    cdv.setUint32(16, crc, true);
    cdv.setUint32(20, payload.length, true);
    cdv.setUint32(24, raw.length, true);
    cdv.setUint16(28, nameBytes.length, true);
    cdv.setUint32(42, offset, true);
    cdh.set(nameBytes, 46);
    cdRecords.push(cdh);

    offset += lfh.length + payload.length;
  }

  const cdOffset = offset;
  let cdSize = 0;
  for (const r of cdRecords) {
    chunks.push(r);
    cdSize += r.length;
  }

  const eocd = new Uint8Array(22);
  const edv = new DataView(eocd.buffer);
  edv.setUint32(0, 0x06054b50, true);
  edv.setUint16(8, items.length, true);
  edv.setUint16(10, items.length, true);
  edv.setUint32(12, cdSize, true);
  edv.setUint32(16, cdOffset, true);
  chunks.push(eocd);

  const total = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(total);
  let p = 0;
  for (const c of chunks) {
    out.set(c, p);
    p += c.length;
  }
  return out;
}

async function testSha256MatchesWebCrypto() {
  const cases = [
    new Uint8Array(0),
    new TextEncoder().encode('abc'),
    new TextEncoder().encode('Forza Horizon 1 Title Update 4 & DLC test vector'.repeat(17)),
    (() => {
      const b = new Uint8Array(256 * 1024 + 13);
      for (let i = 0; i < b.length; i++) b[i] = (i * 73 + 19) & 0xff;
      return b;
    })(),
  ];
  for (const buf of cases) {
    const expected = [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))]
      .map((x) => x.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
    const actual = await sha256Source(memSource(buf), true, 16384);
    assert.equal(actual, expected);
  }
}

async function testContentHeaderBinaryLayout() {
  const pkgId = '6F6992766050D818245ADD408031E280FB5F4E634D';
  const hdr = buildContentHeader({
    packageId: pkgId,
    displayName: 'Rally Expansion Pack',
    licenseMask: 0x00000008,
  });
  assert.equal(hdr.length, 0x14c);
  const dv = new DataView(hdr.buffer);
  assert.equal(dv.getUint32(0x000, false), 1);
  assert.equal(dv.getUint32(0x004, false), CONTENT_TYPE_MARKETPLACE);
  assert.equal(hdr[0x008], 0x00);
  assert.equal(hdr[0x009], 'R'.charCodeAt(0));
  assert.equal(new TextDecoder().decode(hdr.subarray(0x108, 0x108 + pkgId.length)), pkgId);
  assert.equal(dv.getUint32(0x134, false), 0); // alignment pad
  assert.equal(dv.getBigUint64(0x138, false), 0n);
  assert.equal(dv.getUint32(0x140, false), FH1_TITLE_ID);
  assert.equal(dv.getUint32(0x144, false), 0); // trailing pad
  assert.equal(dv.getUint32(0x148, true), 0x00000008); // LE license_mask

  const noLic = buildContentHeader({ packageId: pkgId, displayName: 'Test', licenseMask: 0 });
  assert.equal(noLic.length, 0x148);
}

async function testStfsReadOnlyAndReadWrite() {
  const bigFile = new Uint8Array(BLOCK_SIZE * 3 + 517);
  for (let i = 0; i < bigFile.length; i++) bigFile[i] = (i * 31 + 7) & 0xff;
  const smallFile = new TextEncoder().encode('hello rally');

  for (const readOnly of [true, false]) {
    const stfsBytes = buildSyntheticStfs({
      readOnly,
      licenseMask: readOnly ? 0x00000001 : 0x00000008,
      files: [
        { path: 'Media/Cars/test.bin', bytes: bigFile, contiguous: false },
        { path: 'readme.txt', bytes: smallFile, contiguous: true },
      ],
    });
    assert.equal(isStfsHeader(stfsBytes), true);
    const parsed = await parseStfs(memSource(stfsBytes, 'pack.stfs'));
    assert.equal(parsed.titleId, FH1_TITLE_ID);
    assert.equal(parsed.contentType, CONTENT_TYPE_MARKETPLACE);
    assert.equal(parsed.displayName, 'Rally Expansion Pack');
    assert.equal(parsed.licenseMask, readOnly ? 0x00000001 : 0x00000008);
    assert.equal(parsed.files.length, 2);

    const byPath = new Map(parsed.files.map((f) => [f.path, f]));
    const gotBig = await byPath.get('Media/Cars/test.bin').read(0, bigFile.length);
    assert.deepEqual(gotBig, bigFile);
    const gotSmall = await byPath.get('readme.txt').read(0, smallFile.length);
    assert.deepEqual(gotSmall, smallFile);
  }
}

// The 1000 Club pack: over 64 entries and 170 blocks. Its first 64 entries were all that got installed (2026-12-24).
async function testStfsLongFileTable() {
  for (const readOnly of [true, false]) {
    const files = [];
    for (let i = 0; i < 218; i++) {
      const bytes = new Uint8Array(BLOCK_SIZE * 2 + i).fill(i + 1);
      files.push({ path: `Media/carchallenges/carchallenges_${1000 + i}.xml`, bytes, contiguous: i % 2 === 0 });
    }
    const parsed = await parseStfs(memSource(buildSyntheticStfs({ readOnly, files }), 'club.stfs'));
    assert.deepEqual(parsed.files.map((f) => f.path), files.map((f) => f.path));
    for (const [i, f] of parsed.files.entries()) {
      assert.deepEqual(await f.read(0, f.size), files[i].bytes, `${f.path} (readOnly ${readOnly})`);
    }
  }
}

const readLe24 = (d, at) => d[at] | (d[at + 1] << 8) | (d[at + 2] << 16);

async function testStfsDamagedPackage() {
  const files = [{ path: 'a.bin', bytes: new Uint8Array(BLOCK_SIZE * 3).fill(7), contiguous: false }];
  const good = buildSyntheticStfs({ readOnly: true, files });
  const list = 0xa000 + (readLe24(good, 0x37e) + 1) * BLOCK_SIZE;
  // Cut off inside the file list.
  await assert.rejects(parseStfs(memSource(good.slice(0, list + 100), 'cut.stfs')), /damaged file list/);
  // The file's first block names itself as the next one.
  const loop = good.slice();
  const first = readLe24(good, list + 47);
  loop.set([first >> 16, (first >> 8) & 255, first & 255], 0xa000 + first * 24 + 21);
  const [file] = (await parseStfs(memSource(loop, 'loop.stfs'))).files;
  await assert.rejects(file.read(0, file.size), /repeats itself/);
}

async function testUnzipStoreAndDeflate() {
  const payloadA = new TextEncoder().encode('Stored payload content 0123456789'.repeat(200));
  const payloadB = new TextEncoder().encode('Deflated payload content ABCDEFGH'.repeat(500));
  const zipBytes = buildTestZip([
    { path: 'folder/stored.bin', bytes: payloadA, deflate: false },
    { path: 'folder/deflated.bin', bytes: payloadB, deflate: true },
  ]);
  assert.equal(isZipHeader(zipBytes), true);
  const entries = await listZipEntries(memSource(zipBytes, 'test.zip'));
  assert.equal(entries.length, 2);
  assert.deepEqual(await entries[0].read(0, payloadA.length), payloadA);
  assert.deepEqual(await entries[1].read(0, payloadB.length), payloadB);
}

async function testCreatePackageAddonsAndMerging() {
  const releaseDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'release');
  const dlcCatalog = JSON.parse(fs.readFileSync(path.join(releaseDir, 'dlc_catalog.json'), 'utf8'));

  // Verify January Recaro 41-char canonical package_id resolution via catalog.
  assert.equal(
    canonicalPackageId('DFCA0F246444BEB5F96E33802B0C3D082B25003F', dlcCatalog),
    'DFCA0F246444BEB5F96E33802B0C3D082B25003F4'
  );

  // Build synthetic TU4 catalog + matching synthetic TU4 STFS package.
  const tu4Payloads = {
    'default.xexp': new TextEncoder().encode('TU4-DEFAULT-XEXP-PAYLOAD'),
    'media.zip': new TextEncoder().encode('TU4-MEDIA-ZIP-RAW-PAYLOAD'),
    'SpeechFacade_default.xexp': new TextEncoder().encode('TU4-SPEECH-XEXP'),
    'XMediaFacade_default.xexp': new TextEncoder().encode('TU4-XMEDIA-XEXP'),
  };
  const syntheticTu4Catalog = {
    schema_version: 1,
    updates: [
      {
        id: 'synthetic-tu4',
        files: await Promise.all(
          Object.entries(tu4Payloads).map(async ([guest_path, bytes]) => ({
            guest_path,
            size_bytes: bytes.length,
            sha256: await sha256Source(memSource(bytes), true),
          }))
        ),
      },
    ],
  };
  const tu4Stfs = buildSyntheticStfs({
    contentType: CONTENT_TYPE_TITLE_UPDATE,
    contentIdHex: '0000000000000000000000000000000000000001',
    displayName: 'Forza Horizon Title Update 4',
    licenseMask: 0,
    files: Object.entries(tu4Payloads).map(([p, bytes]) => ({ path: p, bytes })),
  });

  // Two variants of December IGN Car Pack with different license masks (0x01 and 0x08 -> merged 0x09),
  // with the second one wrapped inside a Deflated .zip archive!
  const dlcFileBytes = new TextEncoder().encode('CAR-PACK-DATA-PAYLOAD'.repeat(300));
  const dlcStfs1 = buildSyntheticStfs({
    contentIdHex: 'BC6F8A24F1F38F719B9F09C002DDC1F3024AC2AB',
    displayName: 'December IGN Car Pack',
    licenseMask: 0x00000001,
    files: [{ path: 'Media/Cars/car.zip', bytes: dlcFileBytes }],
  });
  const dlcStfs2 = buildSyntheticStfs({
    contentIdHex: 'BC6F8A24F1F38F719B9F09C002DDC1F3024AC2AB',
    displayName: 'December IGN Car Pack',
    licenseMask: 0x00000008,
    files: [{ path: 'Media/Cars/car.zip', bytes: dlcFileBytes }],
  });
  const dlcZip = buildTestZip([{ path: 'BC6F8A24.stfs', bytes: dlcStfs2, deflate: true }]);

  const outChunks = [];
  let announcedSize = 0;
  let announcedName = '';
  const sink = {
    write: async (b) => void outChunks.push(new Uint8Array(b)),
    close: async () => {},
  };

  const lsfgManifest = new TextEncoder().encode('fake LSFG manifest');
  const lsfgModule = new Uint8Array([0xde, 0xad, 0xbe, 0xef]);
  const playerTemplate = [
    '#fh1_lsfg = "off"',
    '#fh1_lsfg_quality = "performance"   # "performance" (default) or "quality"',
    '#fh1_lsfg_folder = "sdmc:/config/lsfg"',
    'fh1_limite_fps = "30"',
    '',
  ].join('\n');

  const result = await createPackage(
    {
      gameFiles: null,
      tu4Sources: [memSource(tu4Stfs, 'TU_4000D145')],
      dlcSources: [memSource(dlcStfs1, 'dec_ign_v1'), memSource(dlcZip, 'dec_ign_v2.zip')],
      lsfg: { mode: '30x2', quality: 'quality' },
      playerTemplate,
      lsfgFiles: [
        { path: 'lsfg/Cache/Performance/manifest.bin', data: lsfgManifest },
        { path: 'lsfg/Cache/Quality/module_000.dksh', data: lsfgModule },
      ],
    },
    { manifest: null, tu4Catalog: syntheticTu4Catalog, dlcCatalog },
    sink,
    () => {},
    () => {},
    (sz, name) => {
      announcedSize = sz;
      announcedName = name;
    }
  );

  const outBytes = new Uint8Array(outChunks.reduce((s, c) => s + c.length, 0));
  let pos = 0;
  for (const c of outChunks) {
    outBytes.set(c, pos);
    pos += c.length;
  }

  assert.equal(announcedName, 'fh1-nx-addons.zip');
  assert.equal(result.filename, 'fh1-nx-addons.zip');
  assert.equal(outBytes.length, announcedSize, 'exact zipSize must match written ZIP bytes');
  assert.equal(result.tu4Files, 4);
  assert.equal(result.dlcPacks.length, 1);
  assert.equal(result.lsfg, null);
  assert.equal(result.lsfgFiles, 2);

  // Read the produced ZIP back and check every entry + merged license_mask in .header!
  const outEntries = await listZipEntries(memSource(outBytes, 'fh1-nx-addons.zip'));
  const byZipPath = new Map(outEntries.map((e) => [e.path, e]));

  for (const [rel, expectedBytes] of Object.entries(tu4Payloads)) {
    const ent = byZipPath.get(`fh1-nx/title-update-v4/${rel}`);
    assert.ok(ent, `missing TU4 entry ${rel}`);
    assert.deepEqual(await ent.read(0, ent.size), expectedBytes);
  }

  const pkgId = 'BC6F8A24F1F38F719B9F09C002DDC1F3024AC2AB4D';
  const hdrEnt = byZipPath.get(`fh1-nx/dlc/0000000000000000/4D5309C9/Headers/00000002/${pkgId}.header`);
  assert.ok(hdrEnt, 'missing DLC .header entry');
  const hdrBytes = await hdrEnt.read(0, hdrEnt.size);
  assert.equal(hdrBytes.length, 0x14c);
  const hdv = new DataView(hdrBytes.buffer, hdrBytes.byteOffset, hdrBytes.byteLength);
  assert.equal(hdv.getUint32(0x148, true), 0x00000009, 'merged license_mask must be 0x01 | 0x08 = 0x09');

  const dataEnt = byZipPath.get(`fh1-nx/dlc/0000000000000000/4D5309C9/00000002/${pkgId}/Media/Cars/car.zip`);
  assert.ok(dataEnt, 'missing DLC payload entry');
  assert.deepEqual(await dataEnt.read(0, dataEnt.size), dlcFileBytes);

  // An add-on zip must not replace the settings of an installed game, even with a mode chosen on the page.
  assert.ok(!byZipPath.has('fh1-nx/fh1nx.toml'), 'add-on zip must not carry fh1nx.toml');

  const lsfgPerf = byZipPath.get('fh1-nx/lsfg/Cache/Performance/manifest.bin');
  assert.ok(lsfgPerf, 'missing LSFG Performance manifest');
  assert.deepEqual(await lsfgPerf.read(0, lsfgPerf.size), lsfgManifest);
  const lsfgQual = byZipPath.get('fh1-nx/lsfg/Cache/Quality/module_000.dksh');
  assert.ok(lsfgQual, 'missing LSFG Quality module');
  assert.deepEqual(await lsfgQual.read(0, lsfgQual.size), lsfgModule);

  // Every extra also builds on its own, in any mix; only a zip with the game carries fh1nx.toml.
  const parts = {
    game: { gameFiles: [memSource(buildSyntheticXex(), 'default.xex')] },
    tu4: { tu4Sources: [memSource(tu4Stfs, 'TU_4000D145')] },
    dlc: { dlcSources: [memSource(dlcStfs1, 'dec_ign_v1')] },
    lsfg: { lsfgFiles: [{ path: 'lsfg/Cache/Performance/manifest.bin', data: lsfgManifest }] },
  };
  const folderOf = { game: 'game_root', tu4: 'title-update-v4', dlc: 'dlc', lsfg: 'lsfg' };
  const manifest = JSON.parse(fs.readFileSync(path.join(releaseDir, 'manifest.json'), 'utf8'));
  const build = async (names) => {
    const chunks = [];
    const input = Object.assign({ lsfg: { mode: '30x2', quality: 'quality' }, playerTemplate }, ...names.map((n) => parts[n]));
    const { filename } = await createPackage(
      input,
      { manifest, tu4Catalog: syntheticTu4Catalog, dlcCatalog },
      { write: async (b) => void chunks.push(Buffer.from(b)), close: async () => {} }
    );
    return { filename, entries: await listZipEntries(memSource(new Uint8Array(Buffer.concat(chunks)), filename)) };
  };
  for (const names of [['tu4'], ['dlc'], ['lsfg'], ['dlc', 'tu4'], ['dlc', 'lsfg'], ['tu4', 'lsfg'], ['game', 'lsfg']]) {
    const { filename, entries } = await build(names);
    const withGame = names.includes('game');
    assert.equal(filename, withGame ? 'fh1-nx.zip' : 'fh1-nx-addons.zip');
    const folders = new Set(entries.map((e) => e.path.split('/')[1]));
    assert.deepEqual([...folders].sort(), [...names.map((n) => folderOf[n]), ...(withGame ? ['fh1nx.toml'] : [])].sort());
    if (!withGame) continue;
    const toml = entries.find((e) => e.path === 'fh1-nx/fh1nx.toml');
    const tomlText = new TextDecoder().decode(await toml.read(0, toml.size));
    assert.match(tomlText, /^fh1_lsfg = "30x2"$/m);
    assert.match(tomlText, /^fh1_lsfg_quality = "quality"$/m);
    assert.match(tomlText, /^fh1_limite_fps = "30"$/m);
  }
  await assert.rejects(() => build([]), /Choose at least one item/);

  // Verify wrong Title ID is rejected cleanly.
  const wrongTitleStfs = buildSyntheticStfs({
    titleId: 0x4d530910,
    files: [{ path: 'x.bin', bytes: new Uint8Array([1, 2, 3]) }],
  });
  await assert.rejects(
    () =>
      createPackage(
        { gameFiles: null, tu4Sources: [], dlcSources: [memSource(wrongTitleStfs, 'wrong_title')] },
        { manifest: null, tu4Catalog: null, dlcCatalog },
        { write: async () => {}, close: async () => {} }
      ),
    /not Forza Horizon 1/
  );
}

function buildSyntheticXex({ mediaId = 0x2b7a1346, titleId = FH1_TITLE_ID, version = 7, baseVersion = 7 } = {}) {
  const buf = new Uint8Array(0x100);
  buf.set(new TextEncoder().encode('XEX2'), 0);
  const dv = new DataView(buf.buffer);
  dv.setUint32(0x14, 1, false); // optional header count
  dv.setUint32(0x18, 0x00040006, false); // execution info key
  dv.setUint32(0x1c, 0x60, false); // execution info offset
  dv.setUint32(0x60, mediaId, false);
  dv.setUint32(0x64, version, false);
  dv.setUint32(0x68, baseVersion, false);
  dv.setUint32(0x6c, titleId, false);
  return buf;
}

async function testIdentifyGameRegionalDiscs() {
  const releaseDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'release');
  const manifest = JSON.parse(fs.readFileSync(path.join(releaseDir, 'manifest.json'), 'utf8'));

  const euAsia = await identifyGame([memSource(buildSyntheticXex({ mediaId: 0x2b7a1346 }), 'default.xex')], manifest);
  assert.match(euAsia.build?.edition || '', /Europe\/Asia/);

  const eu = await identifyGame([memSource(buildSyntheticXex({ mediaId: 0x4000d145, version: 12, baseVersion: 12 }), 'default.xex')], manifest);
  assert.match(eu.build?.edition || '', /^Europe \(/);

  const usa = await identifyGame([memSource(buildSyntheticXex({ mediaId: 0x2dc7007b }), 'default.xex')], manifest);
  assert.match(usa.build?.edition || '', /USA/);

  const patch = await identifyGame([memSource(buildSyntheticXex({ version: 12, baseVersion: 7 }), 'default.xex')], manifest);
  assert.equal(patch.build, null, 'a patch (version != base version) must not match a base disc');

  const wrongTitle = await identifyGame([memSource(buildSyntheticXex({ titleId: 0x4d530910 }), 'default.xex')], manifest);
  assert.equal(wrongTitle.build, null, 'a different title ID must not match');
}

function testApplyLsfgToTemplate() {
  const template = [
    '#fh1_lsfg = "off"',
    '#fh1_lsfg_quality = "performance"   # "performance" (default) or "quality"',
    '#fh1_lsfg_folder = "sdmc:/config/lsfg"',
    '',
  ].join('\n');
  const out = applyLsfgToTemplate(template, { mode: '25x2', quality: 'performance' });
  assert.match(out, /^fh1_lsfg = "25x2"$/m);
  assert.match(out, /^fh1_lsfg_quality = "performance"$/m);
  assert.match(out, /^#fh1_lsfg_folder/m, 'folder line stays untouched');
  assert.throws(() => applyLsfgToTemplate(template, { mode: '60x2' }), /Unknown LSFG frame generation mode/);
  assert.throws(() => applyLsfgToTemplate(template, { mode: '30x2', quality: 'ultra' }), /Unknown LSFG quality/);
  assert.throws(() => applyLsfgToTemplate('fh1_limite_fps = "30"\n', { mode: '30x2' }), /no fh1_lsfg settings/);
  assert.throws(() => applyLsfgToTemplate(null, { mode: '30x2' }), /template is missing/);
}

async function testPrepareLsfgRejectsNonDll() {
  const notDll = { arrayBuffer: async () => new ArrayBuffer(2048) };
  await assert.rejects(() => prepareLsfg(notDll, () => {}), /notDll/);
  const tiny = { arrayBuffer: async () => new ArrayBuffer(16) };
  await assert.rejects(() => prepareLsfg(tiny, () => {}), /notDll/);
}

// The vendored preparer bundle must load and instantiate; a garbage DLL (MZ header only) must fail inside
// lsfgprep_run with an error string, not crash the host. (A real Lossless.dll conversion needs the user's
// own DLL and is exercised in the browser.)
async function testLsfgBundleSmoke() {
  const bundlePath = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'wasm', 'lsfgprep-bundle.js');
  if (!fs.existsSync(bundlePath)) {
    console.log('  (lsfgprep bundle absent, skipping)');
    return;
  }
  const vm = await import('node:vm');
  const box = {
    self: { location: { href: '' } },
    console: { log: () => {}, warn: () => {}, error: () => {} },
    TextDecoder,
    TextEncoder,
    performance: { now: () => performance.now() },
    setTimeout,
    clearTimeout,
    crypto: { getRandomValues: (a) => globalThis.crypto.getRandomValues(a) },
  };
  box.globalThis = box;
  const ctx = vm.createContext(box);
  vm.runInContext(fs.readFileSync(bundlePath, 'utf8'), ctx, { timeout: 30000 });
  const wasmB64 = vm.runInContext('self.LSFGPREP.wasm', ctx);
  assert.equal(typeof wasmB64, 'string');
  assert.ok(wasmB64.length > 100000, 'wasm payload looks too small');
  vm.runInContext(vm.runInContext('self.LSFGPREP.js', ctx), ctx, { timeout: 30000 });
  box.__wasm = new Uint8Array(Buffer.from(wasmB64, 'base64'));
  const M = await vm.runInContext('createLsfgPrep({ wasmBinary: __wasm, print: () => {}, printErr: () => {} })', ctx);
  assert.equal(typeof M.ccall, 'function');
  const garbage = new Uint8Array(4096);
  garbage[0] = 0x4d;
  garbage[1] = 0x5a;
  M.FS.writeFile('/Lossless.dll', garbage);
  M.FS.mkdirTree('/out/Performance');
  const rc = M.ccall('lsfgprep_run', 'number', ['string', 'string', 'number'], ['/Lossless.dll', '/out/Performance', 1]);
  assert.notEqual(rc, 0, 'garbage DLL must be rejected');
  const err = M.UTF8ToString(M.ccall('lsfgprep_error', 'number', [], []));
  assert.ok(typeof err === 'string' && err.length > 0, 'preparer must report an error string');
}

await testSha256MatchesWebCrypto();
await testContentHeaderBinaryLayout();
await testStfsReadOnlyAndReadWrite();
await testStfsLongFileTable();
await testStfsDamagedPackage();
await testUnzipStoreAndDeflate();
await testCreatePackageAddonsAndMerging();
await testIdentifyGameRegionalDiscs();
testApplyLsfgToTemplate();
await testPrepareLsfgRejectsNonDll();
await testLsfgBundleSmoke();
console.log('stfs_node_test: ALL PASSED');
