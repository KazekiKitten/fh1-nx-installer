// Makes the package with the page's code in Node, from a disc image/folder and/or Title Update 4 and DLC packs.
// Usage:
//   Legacy:   node test/package_node.mjs <game .iso | game folder> <output .zip>
//   Extended: node test/package_node.mjs [--game <iso|dir>] [--tu4 <file|dir>] [--dlc <file|dir> ...]
//             [--lsfg-mode off|30x2|25x2|20x2] [--lsfg-quality performance|quality]
//             [--lossless-dll <Lossless.dll>] <output .zip>
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { listIsoFiles } from '../lib/iso.js';
import { createPackage } from '../lib/installer.js';

const argv = process.argv.slice(2);
let gamePath = null;
const tu4Paths = [];
const dlcPaths = [];
let lsfgMode = 'off';
let lsfgQuality = 'performance';
let losslessDll = null;
const positional = [];

for (let i = 0; i < argv.length; i++) {
  const arg = argv[i];
  if (arg === '--game' && i + 1 < argv.length) {
    gamePath = argv[++i];
  } else if (arg === '--tu4' && i + 1 < argv.length) {
    tu4Paths.push(argv[++i]);
  } else if (arg === '--dlc' && i + 1 < argv.length) {
    dlcPaths.push(argv[++i]);
  } else if (arg === '--lsfg-mode' && i + 1 < argv.length) {
    lsfgMode = argv[++i];
  } else if (arg === '--lsfg-quality' && i + 1 < argv.length) {
    lsfgQuality = argv[++i];
  } else if (arg === '--lossless-dll' && i + 1 < argv.length) {
    losslessDll = argv[++i];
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
      '  node test/package_node.mjs [--game <iso|dir>] [--tu4 <file|dir>] [--dlc <file|dir> ...] <output .zip>\n' +
      '    [--lsfg-mode off|30x2|25x2|20x2] [--lsfg-quality performance|quality] [--lossless-dll <Lossless.dll>]'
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

// Lossless.dll -> LSFG cache with the vendored WASM preparer, the way renut_nx_ultimate_base's
// tools/lsfg_prepare.mjs runs it (empty VM context: no require/process/FS/network for the bundle).
async function prepareLsfgCache(dllPath, log) {
  const dll = fs.readFileSync(dllPath);
  if (dll.length < 1024 || dll[0] !== 0x4d || dll[1] !== 0x5a) throw new Error('not a DLL (missing MZ header)');
  const bundlePath = path.join(release, '..', 'wasm', 'lsfgprep-bundle.js');
  const box = {
    self: { location: { href: '' } },
    console: { log: () => {}, warn: () => {}, error: (m) => log(`[lsfgprep] ${m}`) },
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
  const wasm = Buffer.from(vm.runInContext('self.LSFGPREP.wasm', ctx), 'base64');
  vm.runInContext(vm.runInContext('self.LSFGPREP.js', ctx), ctx, { timeout: 30000 });
  box.__wasm = new Uint8Array(wasm);
  const M = await vm.runInContext('createLsfgPrep({ wasmBinary: __wasm, print: () => {}, printErr: () => {} })', ctx);
  M.FS.writeFile('/Lossless.dll', new Uint8Array(dll.buffer, dll.byteOffset, dll.length));
  const files = [];
  for (const [label, perf] of [['Performance', 1], ['Quality', 0]]) {
    const out = '/out/' + label;
    M.FS.mkdirTree(out);
    const rc = M.ccall('lsfgprep_run', 'number', ['string', 'string', 'number'], ['/Lossless.dll', out, perf]);
    if (rc !== 0) {
      throw new Error(`${label}: ${M.UTF8ToString(M.ccall('lsfgprep_error', 'number', [], [])) || 'code ' + rc}`);
    }
    for (const name of M.FS.readdir(out)) {
      if (name === '.' || name === '..') continue;
      files.push({ path: `lsfg/Cache/${label}/${name}`, data: M.FS.readFile(out + '/' + name) });
    }
  }
  return files;
}

const manifest = JSON.parse(fs.readFileSync(path.join(release, 'manifest.json'), 'utf8'));
const tu4Catalog = JSON.parse(fs.readFileSync(path.join(release, 'tu4_catalog.json'), 'utf8'));
const dlcCatalog = JSON.parse(fs.readFileSync(path.join(release, 'dlc_catalog.json'), 'utf8'));

const out = fs.openSync(output, 'w');
const sink = { write: async (bytes) => void fs.writeSync(out, bytes), close: async () => fs.closeSync(out) };
const started = Date.now();
const log = (t) => console.log(`${((Date.now() - started) / 1000).toFixed(0).padStart(5)} s  ${t}`);
let size = 0;

try {
  const lsfgFiles = losslessDll ? await prepareLsfgCache(losslessDll, log) : null;
  const playerTemplate =
    lsfgMode !== 'off' ? fs.readFileSync(path.join(release, 'fh1nx_template.toml'), 'utf8') : null;
  const result = await createPackage(
    {
      gameFiles,
      tu4Sources,
      dlcSources,
      lsfg: { mode: lsfgMode, quality: lsfgQuality },
      playerTemplate,
      lsfgFiles,
    },
    { manifest, tu4Catalog, dlcCatalog },
    sink,
    log,
    () => {},
    (s) => (size = s)
  );
  const written = fs.statSync(output).size;
  log(
    `${result.filename}: ${result.files} game files, ${result.tu4Files} TU4 files, ` +
      `${result.dlcPacks.length} DLC pack(s), LSFG ${result.lsfg || 'off'} (${result.lsfgFiles} cache files), ` +
      `${written} bytes (announced ${size}, ${written === size ? 'same' : 'DIFFERENT'})`
  );
} finally {
  for (const fd of openFds) {
    try {
      fs.closeSync(fd);
    } catch {}
  }
}
