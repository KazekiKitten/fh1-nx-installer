// Makes the package off the main thread and streams the zip to the download (sw.js) through a MessagePort.
import { listIsoFiles } from './lib/iso.js';
import { createPackage, identifyGame } from './lib/installer.js';

const base = new URL('./', self.location.href).href;
const log = (text) => postMessage({ type: 'log', text });
const progress = (fraction) => postMessage({ type: 'progress', fraction });

async function fetchBytes(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Could not download ${url} (HTTP ${response.status})`);
  }
  return new Uint8Array(await response.arrayBuffer());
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

function gameFiles(data) {
  if (data.kind === 'iso') {
    return listIsoFiles(data.file);
  }
  return data.entries.map(({ path, file }) => ({
    path,
    size: file.size,
    read: async (offset, length) => new Uint8Array(await file.slice(offset, offset + length).arrayBuffer()),
  }));
}

self.onmessage = async ({ data }) => {
  const sink = portSink(data.port);
  try {
    log('Reading the game files');
    const files = await gameFiles(data);
    const manifest = JSON.parse(new TextDecoder().decode(await fetchBytes(`${base}release/manifest.json`)));
    const { build, xexHash } = await identifyGame(files, manifest);
    if (!build) {
      throw new Error(`This copy of the game is not supported (default.xex SHA-256 ${xexHash}). FH1-nx needs the ` +
        'USA retail disc, MS-2505.');
    }
    const result = await createPackage(files, { manifest }, sink, log, progress,
      (size) => postMessage({ type: 'size', size }));
    postMessage({ type: 'done', result });
  } catch (error) {
    const message = error.message || String(error);
    sink.fail(message);
    postMessage({ type: 'error', message });
  }
};
