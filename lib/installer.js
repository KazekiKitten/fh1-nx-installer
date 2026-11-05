// Identifies the disc and writes the package: the game files under fh1-nx/game_root/. The program, its shader files and
// its settings come from the GitHub release, not from this page.

import { ZipWriter, zipSize } from './zip.js';

export const ROOT = 'fh1-nx';

export async function sha256(bytes) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function* chunksOf(file, size = 4 * 1024 * 1024) {
  for (let offset = 0; offset < file.size; offset += size) {
    yield await file.read(offset, Math.min(size, file.size - offset));
  }
}

// Every disc file but the console's system update.
function isGameFile(path) {
  return !path.startsWith('$SystemUpdate/');
}

// The build for this disc: { build, xexHash } (build null when the disc is not supported).
export async function identifyGame(files, manifest) {
  const entry = files.find((f) => f.path.toLowerCase() === 'default.xex');
  if (!entry) {
    throw new Error('default.xex is missing: choose the Forza Horizon disc image or its extracted folder');
  }
  const xex = await entry.read(0, entry.size);
  const xexHash = await sha256(xex);
  return { xexHash, build: manifest.builds.find((b) => b.xex_sha256 === xexHash) || null };
}

// release: { manifest }; sink: the zip's destination ({ write, close }).
export async function createPackage(files, release, sink, log = () => {}, progress = () => {}, onSize = () => {}) {
  const { xexHash, build } = await identifyGame(files, release.manifest);
  if (!build) {
    throw new Error(`This copy of the game is not supported (default.xex SHA-256 ${xexHash}). FH1-nx needs the USA ` +
      'retail disc, MS-2505.');
  }
  log(`Disc: ${build.edition}`);
  const copies = files.filter((f) => isGameFile(f.path)).sort((a, b) => a.path.toLowerCase().localeCompare(b.path.toLowerCase()));
  onSize(zipSize(copies.map((f) => ({ path: `${ROOT}/game_root/${f.path}`, size: f.size }))));

  const zip = new ZipWriter(sink);
  const total = copies.reduce((sum, f) => sum + f.size, 0);
  let done = 0;
  for (const f of copies) {
    await zip.addFile(`${ROOT}/game_root/${f.path}`, f.size, chunksOf(f), (chunk) => {
      done += chunk.length;
      progress(done / total);
    });
    if (f.size > 64 * 1024 * 1024) {
      log(`Copied ${f.path}`);
    }
  }
  log(`Copied ${copies.length} game files`);
  await zip.finish();
  progress(1);
  log('Done');
  return { edition: build.edition, files: copies.length };
}
