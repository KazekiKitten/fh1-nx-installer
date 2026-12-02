// Makes the package with the page's code in Node, from a disc image/folder and/or Title Update 4 and DLC packs.
// Usage:
//   Legacy:   node test/package_node.mjs <game .iso | game folder> <output .zip>
//   Extended: node test/package_node.mjs [--game <iso|dir>] [--tu4 <file|dir>] [--dlc <file|dir> ...] <output .zip>
import fs from 'node:fs';
import path from 'node:path';
import { listIsoFiles } from '../lib/iso.js';
import { createPackage } from '../lib/installer.js';

const argv = process.argv.slice(2);
let gamePath = null;
const tu4Paths = [];
const dlcPaths = [];
const positional = [];

for (let i = 0; i < argv.length; i++) {
  const arg = argv[i];
  if (arg === '--game' && i + 1 < argv.length) {
    gamePath = argv[++i];
  } else if (arg === '--tu4' && i + 1 < argv.length) {
    tu4Paths.push(argv[++i]);
  } else if (arg === '--dlc' && i + 1 < argv.length) {
    dlcPaths.push(argv[++i]);
  } else {
    positional.push(arg);
  }
}

let output;
if (!gamePath && tu4Paths.length === 0 && dlcPaths.length === 0 && positional.length === 2) {
  [gamePath, output] = positional;
} else if (positional.length === 1) {
  [output] = positional;
} else {
  console.error(
    'Usage:\n' +
      '  node test/package_node.mjs <game .iso | game folder> <output .zip>\n' +
      '  node test/package_node.mjs [--game <iso|dir>] [--tu4 <file|dir>] [--dlc <file|dir> ...] <output .zip>'
  );
  process.exit(1);
}

const release = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'release');
const openFds = [];

function fileReader(fd) {
  return async (offset, length) => {
    const b = Buffer.alloc(length);
    fs.readSync(fd, b, 0, length, offset);
    return new Uint8Array(b.buffer, b.byteOffset, length);
  };
}

function collectSources(targetPath) {
  const st = fs.statSync(targetPath);
  if (st.isDirectory()) {
    const out = [];
    const walk = (dir, prefix) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const rel = prefix ? `${prefix}/${e.name}` : e.name;
        const full = path.join(dir, e.name);
        if (e.isDirectory()) {
          walk(full, rel);
        } else {
          const fd = fs.openSync(full, 'r');
          openFds.push(fd);
          out.push({ name: e.name, path: rel, size: fs.fstatSync(fd).size, read: fileReader(fd) });
        }
      }
    };
    walk(targetPath, '');
    return out;
  }
  const fd = fs.openSync(targetPath, 'r');
  openFds.push(fd);
  const name = path.basename(targetPath);
  return [{ name, path: name, size: st.size, read: fileReader(fd) }];
}

let gameFiles = null;
if (gamePath) {
  if (fs.statSync(gamePath).isDirectory()) {
    gameFiles = collectSources(gamePath);
  } else {
    const fd = fs.openSync(gamePath, 'r');
    openFds.push(fd);
    const read = fileReader(fd);
    gameFiles = await listIsoFiles({
      size: fs.fstatSync(fd).size,
      slice: (start, end) => ({ arrayBuffer: async () => (await read(start, end - start)).slice().buffer }),
    });
  }
}

const tu4Sources = tu4Paths.flatMap(collectSources);
const dlcSources = dlcPaths.flatMap(collectSources);

const manifest = JSON.parse(fs.readFileSync(path.join(release, 'manifest.json'), 'utf8'));
const tu4Catalog = JSON.parse(fs.readFileSync(path.join(release, 'tu4_catalog.json'), 'utf8'));
const dlcCatalog = JSON.parse(fs.readFileSync(path.join(release, 'dlc_catalog.json'), 'utf8'));

const out = fs.openSync(output, 'w');
const sink = { write: async (bytes) => void fs.writeSync(out, bytes), close: async () => fs.closeSync(out) };
const started = Date.now();
const log = (t) => console.log(`${((Date.now() - started) / 1000).toFixed(0).padStart(5)} s  ${t}`);
let size = 0;

try {
  const result = await createPackage(
    { gameFiles, tu4Sources, dlcSources },
    { manifest, tu4Catalog, dlcCatalog },
    sink,
    log,
    () => {},
    (s) => (size = s)
  );
  const written = fs.statSync(output).size;
  log(
    `${result.filename}: ${result.files} game files, ${result.tu4Files} TU4 files, ` +
      `${result.dlcPacks.length} DLC pack(s), ${written} bytes (announced ${size}, ${written === size ? 'same' : 'DIFFERENT'})`
  );
} finally {
  for (const fd of openFds) {
    try {
      fs.closeSync(fd);
    } catch {}
  }
}
