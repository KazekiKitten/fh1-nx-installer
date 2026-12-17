// Makes the package off the main thread and streams the zip to the download (sw.js) through a MessagePort.
import { listIsoFiles } from './lib/iso.js';
import { createPackage } from './lib/installer.js';

const base = new URL('./', self.location.href).href;
const log = (text) => postMessage({ type: 'log', text });
const progress = (fraction) => postMessage({ type: 'progress', fraction });

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Could not download ${url} (HTTP ${response.status})`);
  }
  return response.json();
}

async function fetchText(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Could not download ${url} (HTTP ${response.status})`);
  }
  return response.text();
}

// Writes one chunk each time the download asks for more.
function portSink(port) {
  let credits = 0;
  let cancelled = false;
  let waiting = null;
  port.onmessage = ({ data }) => {
    if (data.type === 'pull') {
      credits++;
    } else if (data.type === 'cancel') {
      cancelled = true;
    }
    if (waiting) {
      const wake = waiting;
      waiting = null;
      wake();
    }
  };
  return {
    async write(bytes) {
      while (!credits && !cancelled) {
        await new Promise((resolve) => (waiting = resolve));
      }
      if (cancelled) {
        throw new Error('The download was cancelled');
      }
      credits--;
      const copy = bytes.slice();
      port.postMessage({ type: 'chunk', buffer: copy.buffer }, [copy.buffer]);
    },
    async close() {
      port.postMessage({ type: 'end' });
    },
    fail(message) {
      port.postMessage({ type: 'error', message });
    },
  };
}

function wrapBrowserFile(file, relPath = null) {
  return {
    name: file.name,
    path: relPath || file.name,
    size: file.size,
    read: async (offset, length) => new Uint8Array(await file.slice(offset, offset + length).arrayBuffer()),
  };
}

async function resolveGameFiles(game) {
  if (!game) return null;
  if (game.kind === 'iso') {
    return listIsoFiles(game.file);
  }
  return game.entries.map(({ path, file }) => wrapBrowserFile(file, path));
}

function resolveEntries(items) {
  if (!items || !items.length) return [];
  return items.map(({ path, file }) => wrapBrowserFile(file, path));
}

self.onmessage = async ({ data }) => {
  const sink = portSink(data.port);
  try {
    const game = data.game ?? (data.kind ? { kind: data.kind, file: data.file, entries: data.entries } : null);
    const tu4Items = data.tu4 || [];
    const dlcItems = data.dlc || [];
    const lsfg = data.lsfg && data.lsfg.mode && data.lsfg.mode !== 'off' ? data.lsfg : null;
    const lsfgFiles = Array.isArray(data.lsfgFiles) ? data.lsfgFiles : null;

    if (game) log('Reading the game files');
    const gameFiles = await resolveGameFiles(game);
    const tu4Sources = resolveEntries(tu4Items);
    const dlcSources = resolveEntries(dlcItems);

    const [manifest, tu4Catalog, dlcCatalog, playerTemplate] = await Promise.all([
      gameFiles ? fetchJson(`${base}release/manifest.json`) : Promise.resolve(null),
      tu4Sources.length ? fetchJson(`${base}release/tu4_catalog.json`) : Promise.resolve(null),
      dlcSources.length ? fetchJson(`${base}release/dlc_catalog.json`) : Promise.resolve(null),
      lsfg ? fetchText(`${base}release/fh1nx_template.toml`) : Promise.resolve(null),
    ]);
    if (lsfg) log(`LSFG frame generation: ${lsfg.mode} (quality: ${lsfg.quality || 'performance'})`);

    const result = await createPackage(
      { gameFiles, tu4Sources, dlcSources, lsfg, playerTemplate, lsfgFiles },
      { manifest, tu4Catalog, dlcCatalog },
      sink,
      log,
      progress,
      (size, filename) => postMessage({ type: 'size', size, filename })
    );
    postMessage({ type: 'done', result });
  } catch (error) {
    const message = error.message || String(error);
    sink.fail(message);
    postMessage({ type: 'error', message });
  }
};
