// Identifies the disc, Title Update 4, and Xbox 360 Marketplace DLC packages and streams a ready-to-extract
// SD card zip for FH1-nx:
//   fh1-nx/game_root/                                      (optional base USA/Europe retail disc MS-2505)
//   fh1-nx/title-update-v4/                                (optional verified Title Update 4 files)
//   fh1-nx/dlc/0000000000000000/4D5309C9/00000002/<ID>/    (optional extracted DLC payloads)
//   fh1-nx/dlc/0000000000000000/4D5309C9/Headers/00000002/<ID>.header
//   fh1-nx/fh1nx.toml                                      (only when LSFG frame generation is enabled)
//   fh1-nx/lsfg/Cache/{Performance,Quality}/               (the LSFG shader cache prepared from Lossless.dll)

import { ZipWriter, zipSize } from './zip.js';
import {
  CONTENT_TYPE_MARKETPLACE,
  CONTENT_TYPE_TITLE_UPDATE,
  FH1_TITLE_ID,
  buildContentHeader,
  canonicalPackageId,
  isStfsHeader,
  parseStfs,
  sha256Source,
} from './stfs.js';
import { isZipHeader, listZipEntries } from './unzip.js';

export const ROOT = 'fh1-nx';
const DLC_BASE = `${ROOT}/dlc/0000000000000000/4D5309C9`;
const TU4_BASE = `${ROOT}/title-update-v4`;

export async function sha256(bytes) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function* chunksOf(file, size = 4 * 1024 * 1024) {
  if (typeof file.chunks === 'function') {
    yield* file.chunks(size);
    return;
  }
  for (let offset = 0; offset < file.size; offset += size) {
    yield await file.read(offset, Math.min(size, file.size - offset));
  }
}

async function peekHeader(source, length = 16) {
  if (!source || source.size === 0) return new Uint8Array(0);
  return source.read(0, Math.min(length, source.size));
}

function basenameOf(p) {
  const norm = String(p || '').replace(/\\/g, '/');
  const idx = norm.lastIndexOf('/');
  return idx >= 0 ? norm.slice(idx + 1) : norm;
}

// Every disc file but the console's system update.
function isGameFile(path) {
  return !path.startsWith('$SystemUpdate/');
}

// Reads the XEX2 execution info (media ID, version, base version, title ID). The regional discs share the same
// code but have different media IDs, so this identifies printings that have no pinned SHA-256 in the manifest.
export function parseXexExecutionInfo(bytes) {
  if (!bytes || bytes.length < 0x18) return null;
  if (String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) !== 'XEX2') return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(0x14, false);
  if (!count || count > 256 || 0x18 + count * 8 > bytes.length) return null;
  let execOffset = null;
  for (let i = 0; i < count; i++) {
    const off = 0x18 + i * 8;
    const key = view.getUint32(off, false);
    const value = view.getUint32(off + 4, false);
    if (key === 0x00040006) execOffset = value;
  }
  if (execOffset === null || execOffset + 24 > bytes.length) return null;
  const mediaId = view.getUint32(execOffset, false);
  const version = view.getUint32(execOffset + 4, false);
  const baseVersion = view.getUint32(execOffset + 8, false);
  const titleId = view.getUint32(execOffset + 12, false);
  const hex = (n) => n.toString(16).toUpperCase().padStart(8, '0');
  return {
    titleId,
    mediaId,
    version,
    baseVersion,
    titleIdHex: hex(titleId),
    mediaIdHex: hex(mediaId),
    versionText: `${(version >>> 24) & 0xff}.${(version >>> 16) & 0xff}.${(version >>> 8) & 0xff}.${version & 0xff}`,
  };
}

// The build for this disc: { build, xexHash, xexInfo } (build null when the disc is not supported).
export async function identifyGame(files, manifest) {
  const entry = files.find((f) => f.path.toLowerCase() === 'default.xex');
  if (!entry) {
    throw new Error('default.xex is missing: choose the Forza Horizon disc image or its extracted folder');
  }
  const xex = await entry.read(0, entry.size);
  const xexHash = await sha256(xex);
  const xexInfo = parseXexExecutionInfo(xex);
  const normalizedHash = xexHash.toLowerCase();
  const build =
    manifest.builds.find((b) => {
      if (b.xex_sha256 && String(b.xex_sha256).toLowerCase() === normalizedHash) {
        return true;
      }
      if (!xexInfo || !Array.isArray(b.media_ids) || b.media_ids.length === 0) {
        return false;
      }
      const titleId = String(b.title_id || '4D5309C9').toUpperCase();
      if (xexInfo.titleIdHex !== titleId) {
        return false;
      }
      if (!b.media_ids.some((id) => String(id).toUpperCase() === xexInfo.mediaIdHex)) {
        return false;
      }
      // Base discs are not patches: base version equals version (0.0.0.7, 0.0.0.12, ...).
      return xexInfo.baseVersion === xexInfo.version;
    }) || null;
  return { xexHash, xexInfo, build };
}

function getTu4Spec(tu4Catalog) {
  const update = tu4Catalog?.updates?.[0];
  if (!update || !Array.isArray(update.files) || update.files.length === 0) {
    throw new Error('Title Update 4 catalog is missing or invalid');
  }
  return update;
}

async function prepareTu4Entries(tu4Sources, tu4Catalog, log) {
  const update = getTu4Spec(tu4Catalog);
  const expectedPkgSha = update.package?.sha256 ? String(update.package.sha256).toUpperCase() : null;
  const expectedPkgSize = Number(update.package?.size_bytes) || 0;
  const requiredByLower = new Map(update.files.map((f) => [f.guest_path.toLowerCase(), f]));
  const foundFiles = new Map(); // lower guest_path -> source
  let lockedToCanonicalPkg = false;

  const queue = [...tu4Sources];
  const expandedZips = new Set();

  while (queue.length > 0) {
    const src = queue.shift();
    if (!src || src.size <= 0) continue;
    const baseLower = basenameOf(src.path || src.name).toLowerCase();

    // Never unpack TU4's own media.zip payload as an outer wrapper archive!
    if (requiredByLower.has(baseLower)) {
      if (!lockedToCanonicalPkg) foundFiles.set(baseLower, src);
      continue;
    }

    const head = await peekHeader(src, 16);
    if (isStfsHeader(head)) {
      if (lockedToCanonicalPkg) continue;
      const stfs = await parseStfs(src);
      if (stfs.titleId !== FH1_TITLE_ID) {
        throw new Error(
          `${src.name || src.path}: STFS Title ID 0x${stfs.titleId.toString(16).toUpperCase()} is not Forza Horizon 1 (4D5309C9)`
        );
      }
      if (stfs.contentType === CONTENT_TYPE_MARKETPLACE) {
        throw new Error(
          `${src.name || src.path}: this is a Marketplace DLC pack, not Title Update 4. Add it under DLC packs instead.`
        );
      }
      let isCanonical = false;
      if (expectedPkgSha && (!expectedPkgSize || src.size === expectedPkgSize)) {
        const pkgSha = await sha256Source(src, true);
        isCanonical = pkgSha === expectedPkgSha;
        if (!isCanonical && foundFiles.size > 0) {
          log(`Skipping non-canonical TU4 STFS (${src.name || src.path})`);
          continue;
        }
      }
      log(`Unpacking Title Update 4 STFS (${src.name || src.path})${isCanonical ? ' [canonical 4000D145]' : ''}…`);
      for (const inner of stfs.files) {
        const innerLower = basenameOf(inner.path).toLowerCase();
        if (requiredByLower.has(innerLower)) {
          foundFiles.set(innerLower, inner);
        }
      }
      if (isCanonical) lockedToCanonicalPkg = true;
      continue;
    }

    if (isZipHeader(head) && !expandedZips.has(src)) {
      expandedZips.add(src);
      log(`Inspecting Title Update 4 archive (${src.name || src.path})…`);
      const zipEntries = await listZipEntries(src);
      for (const ze of zipEntries) {
        queue.push(ze);
      }
    }
  }

  const missing = [];
  const verified = [];
  for (const spec of update.files) {
    const key = spec.guest_path.toLowerCase();
    const src = foundFiles.get(key);
    if (!src) {
      missing.push(spec.guest_path);
      continue;
    }
    if (src.size !== spec.size_bytes) {
      throw new Error(
        `Title Update 4 file "${spec.guest_path}" has size ${src.size} bytes (expected ${spec.size_bytes}). ` +
          'Please use the official Forza Horizon Title Update 4 (4000D145).'
      );
    }
    const actualSha = await sha256Source(src, true);
    if (actualSha !== spec.sha256.toUpperCase()) {
      throw new Error(
        `Title Update 4 file "${spec.guest_path}" failed SHA-256 verification (${actualSha.slice(0, 12)}… != ` +
          `${spec.sha256.slice(0, 12)}…).`
      );
    }
    verified.push({
      zipPath: `${TU4_BASE}/${spec.guest_path}`,
      size: src.size,
      source: src,
    });
  }

  if (missing.length > 0) {
    throw new Error(
      `Title Update 4 is incomplete (missing: ${missing.join(', ')}). Select the Xbox 360 TU4 STFS package, ` +
        'a .zip containing it, or an extracted folder with all 4 TU4 files.'
    );
  }

  log(`Verified Title Update 4 (${update.id}: ${verified.length} files)`);
  return verified;
}

function buildRejectedIndex(dlcCatalog) {
  const bySize = new Map();
  for (const pkg of dlcCatalog?.packages || []) {
    for (const rej of pkg.rejected || []) {
      const list = bySize.get(rej.size) || [];
      list.push({
        sha256: String(rej.sha256 || '').toUpperCase(),
        displayName: pkg.display_name || pkg.package_id,
        reason: rej.reason || 'Known corrupt DLC dump',
      });
      bySize.set(rej.size, list);
    }
  }
  return bySize;
}

async function prepareDlcEntries(dlcSources, dlcCatalog, log) {
  const rejectedBySize = buildRejectedIndex(dlcCatalog);
  const catalogById = new Map(
    (dlcCatalog?.packages || []).map((p) => [String(p.package_id || '').toUpperCase(), p])
  );

  // packageId -> { packageId, displayName, licenseMask, files: [{ relPath, size, source }], headerBytes? }
  const packs = new Map();
  const looseExtracted = [];

  const queue = [...dlcSources];
  const expandedZips = new Set();

  while (queue.length > 0) {
    const src = queue.shift();
    if (!src || src.size <= 0) continue;
    const label = src.path || src.name || 'DLC';

    const head = await peekHeader(src, 16);
    if (isStfsHeader(head)) {
      // Guard against known-corrupt dumps (e.g. damaged Rally Expansion dump) before unpacking.
      const candidates = rejectedBySize.get(src.size);
      if (candidates && candidates.length > 0) {
        log(`Checking ${basenameOf(label)} integrity…`);
        const sha = await sha256Source(src, true);
        const bad = candidates.find((c) => c.sha256 === sha);
        if (bad) {
          throw new Error(
            `${basenameOf(label)} (${bad.displayName}) is a known corrupt dump (${sha.slice(0, 12)}…): ${bad.reason}`
          );
        }
      }

      const stfs = await parseStfs(src);
      if (stfs.titleId !== FH1_TITLE_ID) {
        throw new Error(
          `${basenameOf(label)}: STFS Title ID 0x${stfs.titleId.toString(16).toUpperCase()} is not Forza Horizon 1 (4D5309C9)`
        );
      }
      if (stfs.contentType === CONTENT_TYPE_TITLE_UPDATE) {
        throw new Error(
          `${basenameOf(label)}: this is a Title Update package, not a Marketplace DLC pack. Add it under Title Update 4 instead.`
        );
      }
      if (stfs.contentType !== CONTENT_TYPE_MARKETPLACE) {
        throw new Error(
          `${basenameOf(label)}: unsupported STFS content type 0x${stfs.contentType.toString(16).toUpperCase()} (expected 0x00000002 Marketplace DLC)`
        );
      }

      const packageId = canonicalPackageId(stfs.contentIdHex, dlcCatalog, basenameOf(label));
      const cat = catalogById.get(packageId);
      const displayName = stfs.displayName || cat?.display_name || packageId;

      const existing = packs.get(packageId);
      if (existing) {
        const mergedMask = (existing.licenseMask | stfs.licenseMask) >>> 0;
        if (mergedMask !== existing.licenseMask) {
          existing.licenseMask = mergedMask;
          log(`Merged duplicate DLC variant for ${displayName} (license mask 0x${mergedMask.toString(16).toUpperCase()})`);
        } else {
          log(`Skipped duplicate DLC pack: ${displayName}`);
        }
        continue;
      }

      packs.set(packageId, {
        packageId,
        displayName,
        licenseMask: stfs.licenseMask >>> 0,
        files: stfs.files.map((f) => ({ relPath: f.path, size: f.size, source: f })),
        headerBytes: null,
      });
      log(`Queued DLC: ${displayName} (${stfs.files.length} files)`);
      continue;
    }

    if (isZipHeader(head) && !expandedZips.has(src)) {
      expandedZips.add(src);
      log(`Inspecting DLC archive (${basenameOf(label)})…`);
      const zipEntries = await listZipEntries(src);
      for (const ze of zipEntries) {
        queue.push(ze);
      }
      continue;
    }

    // Track pre-extracted Xenia / Pinyon DLC directory files (00000002/<PKG_ID>/... and Headers/00000002/<PKG_ID>.header).
    looseExtracted.push(src);
  }

  // Group any pre-extracted Xenia/Pinyon DLC folder entries.
  const preExtractedHeaders = new Map();
  const preExtractedFiles = new Map();
  for (const src of looseExtracted) {
    const norm = String(src.path || src.name || '').replace(/\\/g, '/');
    const hdrMatch = /(?:^|\/)Headers\/00000002\/([^/]+)\.header$/i.exec(norm);
    if (hdrMatch) {
      const pkgId = hdrMatch[1].toUpperCase();
      preExtractedHeaders.set(pkgId, src);
      continue;
    }
    const payloadMatch = /(?:^|\/)00000002\/([^/]+)\/(.+)$/i.exec(norm);
    if (payloadMatch) {
      const pkgId = payloadMatch[1].toUpperCase();
      const relPath = payloadMatch[2];
      const list = preExtractedFiles.get(pkgId) || [];
      list.push({ relPath, size: src.size, source: src });
      preExtractedFiles.set(pkgId, list);
    }
  }

  for (const [pkgId, files] of preExtractedFiles.entries()) {
    if (packs.has(pkgId)) continue;
    const cat = catalogById.get(pkgId);
    const displayName = cat?.display_name || pkgId;
    const hdrSrc = preExtractedHeaders.get(pkgId);
    const headerBytes = hdrSrc
      ? await hdrSrc.read(0, hdrSrc.size)
      : buildContentHeader({ packageId: pkgId, displayName, licenseMask: 0x00000001 });
    packs.set(pkgId, {
      packageId: pkgId,
      displayName,
      licenseMask: 0,
      files,
      headerBytes,
    });
    log(`Queued pre-extracted DLC: ${displayName} (${files.length} files)`);
  }

  if (packs.size === 0) {
    throw new Error(
      'No valid Forza Horizon 1 Marketplace DLC packages were found in the selected files. ' +
        'Select Xbox 360 STFS DLC packages, .zip archives containing them, or an extracted 4D5309C9 DLC folder.'
    );
  }

  const out = [];
  const sortedPacks = [...packs.values()].sort((a, b) => a.packageId.localeCompare(b.packageId));
  for (const pack of sortedPacks) {
    const headerBytes =
      pack.headerBytes ||
      buildContentHeader({
        packageId: pack.packageId,
        displayName: pack.displayName,
        licenseMask: pack.licenseMask,
      });
    out.push({
      zipPath: `${DLC_BASE}/Headers/00000002/${pack.packageId}.header`,
      size: headerBytes.length,
      bytes: headerBytes,
    });
    const sortedFiles = [...pack.files].sort((a, b) =>
      a.relPath.toLowerCase().localeCompare(b.relPath.toLowerCase())
    );
    for (const f of sortedFiles) {
      out.push({
        zipPath: `${DLC_BASE}/00000002/${pack.packageId}/${f.relPath}`,
        size: f.size,
        source: f.source,
      });
    }
    if (pack.packageId === 'EE8ECC936E550AE8C52031F6968068D2273165584D') {
      log('Note: 1000 Club Expansion Pack requires Title Update 4 (fh1nx_v4.nro + title-update-v4/).');
    }
  }

  return { entries: out, packs: sortedPacks.map((p) => ({ packageId: p.packageId, displayName: p.displayName })) };
}

// LSFG 2x frame generation (FH1-nx's fh1_lsfg / fh1_lsfg_quality settings; see fh1_ajustes_graficos.cpp there).
export const LSFG_MODES = ['off', '30x2', '25x2', '20x2'];
export const LSFG_QUALITIES = ['performance', 'quality'];

// Sets the fh1_lsfg / fh1_lsfg_quality lines of the player-settings template from the page's LSFG choice.
// The template ships those lines commented out (the game's defaults: off / performance); both must be present.
export function applyLsfgToTemplate(templateText, lsfg) {
  const mode = lsfg?.mode ?? 'off';
  const quality = lsfg?.quality ?? 'performance';
  if (!LSFG_MODES.includes(mode)) {
    throw new Error(`Unknown LSFG frame generation mode: ${mode} (expected one of ${LSFG_MODES.join(', ')})`);
  }
  if (!LSFG_QUALITIES.includes(quality)) {
    throw new Error(`Unknown LSFG quality: ${quality} (expected one of ${LSFG_QUALITIES.join(', ')})`);
  }
  if (typeof templateText !== 'string' || !templateText) {
    throw new Error('The fh1nx.toml template is missing: cannot write the LSFG settings');
  }
  let replacedMode = false;
  let replacedQuality = false;
  const text = templateText
    .replace(/^#?\s*fh1_lsfg\s*=.*$/m, () => {
      replacedMode = true;
      return `fh1_lsfg = "${mode}"`;
    })
    .replace(/^#?\s*fh1_lsfg_quality\s*=.*$/m, () => {
      replacedQuality = true;
      return `fh1_lsfg_quality = "${quality}"`;
    });
  if (!replacedMode || !replacedQuality) {
    throw new Error('The fh1nx.toml template has no fh1_lsfg settings (template out of date?)');
  }
  return text;
}

// Supports both legacy signature createPackage(gameFilesArray, release, sink, ...)
// and extended signature createPackage({ gameFiles, tu4Sources, dlcSources, lsfg, playerTemplate, lsfgFiles }, release, sink, ...).
// lsfgFiles: [{ path: 'lsfg/Cache/<Mode>/<name>', data: Uint8Array }] prepared from Lossless.dll (lib/lsfg.js).
export async function createPackage(input, release, sink, log = () => {}, progress = () => {}, onSize = () => {}) {
  const opts = Array.isArray(input)
    ? { gameFiles: input, tu4Sources: [], dlcSources: [], lsfg: null, playerTemplate: null, lsfgFiles: null }
    : {
        gameFiles: input?.gameFiles || null,
        tu4Sources: input?.tu4Sources || [],
        dlcSources: input?.dlcSources || [],
        lsfg: input?.lsfg || null,
        playerTemplate: input?.playerTemplate || null,
        lsfgFiles: input?.lsfgFiles || null,
      };

  const hasGame = Array.isArray(opts.gameFiles) && opts.gameFiles.length > 0;
  const hasTu4 = opts.tu4Sources.length > 0;
  const hasDlc = opts.dlcSources.length > 0;

  const hasLsfg = Boolean(opts.lsfgFiles?.length);

  if (!hasGame && !hasTu4 && !hasDlc && !hasLsfg) {
    throw new Error('Choose at least one item to package: base game, Title Update 4, DLC packs, or the LSFG cache.');
  }

  const plan = []; // { zipPath, size, source?, bytes?, logAfter? }
  let edition = null;
  let gameFileCount = 0;

  if (hasGame) {
    const { xexHash, xexInfo, build } = await identifyGame(opts.gameFiles, release.manifest);
    if (!build) {
      const details = xexInfo
        ? `SHA-256 ${xexHash}, media ID ${xexInfo.mediaIdHex}, version ${xexInfo.versionText}`
        : `SHA-256 ${xexHash}`;
      throw new Error(
        `This copy of the game is not supported (default.xex ${details}). FH1-nx needs a USA or European ` +
          'retail disc, MS-2505 (Europe/Asia includes Russian voice acting).'
      );
    }
    edition = build.edition;
    log(`Disc: ${build.edition}`);
    const copies = opts.gameFiles
      .filter((f) => isGameFile(f.path))
      .sort((a, b) => a.path.toLowerCase().localeCompare(b.path.toLowerCase()));
    gameFileCount = copies.length;
    for (const f of copies) {
      plan.push({
        zipPath: `${ROOT}/game_root/${f.path}`,
        size: f.size,
        source: f,
        logAfter: f.size > 64 * 1024 * 1024 ? `Copied ${f.path}` : null,
      });
    }
  }

  let tu4FileCount = 0;
  if (hasTu4) {
    const tu4Entries = await prepareTu4Entries(opts.tu4Sources, release.tu4Catalog, log);
    tu4FileCount = tu4Entries.length;
    for (const e of tu4Entries) plan.push(e);
  }

  let dlcPacks = [];
  if (hasDlc) {
    const dlcResult = await prepareDlcEntries(opts.dlcSources, release.dlcCatalog, log);
    dlcPacks = dlcResult.packs;
    for (const e of dlcResult.entries) plan.push(e);
  }

  // LSFG frame generation (opt-in): the package then carries fh1nx.toml with the player's choice written in.
  // Extracting the release zip first and this zip second makes these settings the ones that stick.
  // An add-on zip never carries it: it would replace the settings of an installed game.
  let lsfgMode = null;
  if (hasGame && opts.lsfg && opts.lsfg.mode && opts.lsfg.mode !== 'off') {
    const tomlBytes = new TextEncoder().encode(applyLsfgToTemplate(opts.playerTemplate, opts.lsfg));
    plan.push({ zipPath: `${ROOT}/fh1nx.toml`, size: tomlBytes.length, bytes: tomlBytes });
    lsfgMode = opts.lsfg.mode;
  }

  // The LSFG shader cache prepared from Lossless.dll (either mode may be present; the game reads the folder
  // for the quality it is configured with and runs without frame generation when it is missing).
  let lsfgFileCount = 0;
  if (hasLsfg) {
    for (const f of opts.lsfgFiles) {
      const rel = String(f.path || '').replace(/^\/+/, '');
      if (!/^lsfg\/Cache\/(Performance|Quality)\/[^/]+$/.test(rel)) {
        throw new Error(`Invalid LSFG cache file path: ${f.path}`);
      }
      const bytes = f.data instanceof Uint8Array ? f.data : new Uint8Array(f.data);
      plan.push({ zipPath: `${ROOT}/${rel}`, size: bytes.length, bytes });
      ++lsfgFileCount;
    }
  }

  const filename = hasGame ? 'fh1-nx.zip' : 'fh1-nx-addons.zip';
  const announcedSize = zipSize(plan.map((e) => ({ path: e.zipPath, size: e.size })));
  onSize(announcedSize, filename);

  const zip = new ZipWriter(sink);
  const totalBytes = plan.reduce((sum, e) => sum + e.size, 0) || 1;
  let doneBytes = 0;

  for (const item of plan) {
    if (item.bytes) {
      await zip.addFile(item.zipPath, item.size, [item.bytes], (chunk) => {
        doneBytes += chunk.length;
        progress(Math.min(1, doneBytes / totalBytes));
      });
    } else {
      await zip.addFile(item.zipPath, item.size, chunksOf(item.source), (chunk) => {
        doneBytes += chunk.length;
        progress(Math.min(1, doneBytes / totalBytes));
      });
    }
    if (item.logAfter) {
      log(item.logAfter);
    }
  }

  if (gameFileCount > 0) log(`Copied ${gameFileCount} game files`);
  if (tu4FileCount > 0) log(`Packaged Title Update 4 (${tu4FileCount} files -> ${TU4_BASE}/)`);
  if (dlcPacks.length > 0) log(`Packaged ${dlcPacks.length} DLC pack(s) -> ${DLC_BASE}/`);
  if (lsfgMode) log(`LSFG frame generation ${lsfgMode}: settings written to ${ROOT}/fh1nx.toml`);
  if (lsfgFileCount > 0) log(`Packaged the LSFG shader cache (${lsfgFileCount} files -> ${ROOT}/lsfg/Cache/)`);
  if (lsfgFileCount > 0 && !hasGame) log('Turn frame generation on in-game: Settings > Performance');

  await zip.finish();
  progress(1);
  log('Done');

  return {
    filename,
    edition,
    files: gameFileCount,
    tu4Files: tu4FileCount,
    dlcPacks,
    lsfg: lsfgMode,
    lsfgFiles: lsfgFileCount,
    totalEntries: plan.length,
  };
}
