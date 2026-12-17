// The page: picks the base game, Title Update 4, and/or DLC packs, optionally prepares the LSFG cache from
// Lossless.dll, runs worker.js and hands its zip stream to sw.js.

import { cancelLsfg, prepareLsfg } from './lib/lsfg.js';

const $ = (id) => document.getElementById(id);
const startButton = $('start');
const logBox = $('log');
let downloadFrame = null;

function log(text, error = false) {
  const line = document.createElement('div');
  line.textContent = text;
  if (error) {
    line.className = 'error';
  }
  logBox.appendChild(line);
  logBox.scrollTop = logBox.scrollHeight;
}

function formatSize(bytes) {
  if (bytes >= 1 << 30) return `${(bytes / (1 << 30)).toFixed(2)} GB`;
  if (bytes >= 1 << 20) return `${(bytes / (1 << 20)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function radioValue(name) {
  return document.querySelector(`input[name="${name}"]:checked`).value;
}

function folderEntries(inputEl) {
  const all = [...inputEl.files];
  if (!all.length) return [];
  // Strip common top folder so paths start cleanly at the folder's root.
  const first = (all[0].webkitRelativePath || all[0].name).split('/');
  const strip = first.length > 1 ? `${first[0]}/` : '';
  return all.map((file) => {
    const relative = file.webkitRelativePath || file.name;
    return { path: strip && relative.startsWith(strip) ? relative.slice(strip.length) : relative, file };
  });
}

function fileListEntries(inputEl) {
  return [...inputEl.files].map((file) => ({ path: file.name, file }));
}

function gameSource() {
  if (radioValue('kind') === 'iso') {
    const file = $('iso').files[0];
    return file ? { kind: 'iso', file } : null;
  }
  const entries = folderEntries($('folder'));
  return entries.length ? { kind: 'folder', entries } : null;
}

function tu4Source() {
  if (radioValue('tu4-kind') === 'file') {
    return fileListEntries($('tu4-file'));
  }
  return folderEntries($('tu4-folder'));
}

function dlcSource() {
  if (radioValue('dlc-kind') === 'files') {
    return fileListEntries($('dlc-files'));
  }
  return folderEntries($('dlc-folder'));
}

function refresh() {
  $('iso').hidden = radioValue('kind') !== 'iso';
  $('folder').hidden = radioValue('kind') !== 'folder';
  $('tu4-file').hidden = radioValue('tu4-kind') !== 'file';
  $('tu4-folder').hidden = radioValue('tu4-kind') !== 'folder';
  $('dlc-files').hidden = radioValue('dlc-kind') !== 'files';
  $('dlc-folder').hidden = radioValue('dlc-kind') !== 'folder';

  const game = gameSource();
  const tu4 = tu4Source();
  const dlc = dlcSource();

  $('clear-game').hidden = !game;
  $('clear-tu4').hidden = tu4.length === 0;
  $('clear-dlc').hidden = dlc.length === 0;

  $('tu4-summary').textContent = tu4.length ? `${tu4.length} file(s) selected` : 'Optional: leave empty for the base disc only';
  $('dlc-summary').textContent = dlc.length ? `${dlc.length} file(s) selected` : 'Optional: select STFS packs, .zip archives, or an extracted DLC folder';

  const hasAny = Boolean(game || tu4.length || dlc.length);
  const outName = game ? 'fh1-nx.zip' : 'fh1-nx-addons.zip';
  startButton.textContent = `Create ${outName}`;
  startButton.disabled = !hasAny;
}

// LSFG: Lossless.dll -> shader cache, prepared in the browser as soon as the DLL is picked (lib/lsfg.js).
let lsfgCache = null; // [{ path: 'lsfg/Cache/<Mode>/<name>', data }] or null
let lsfgRun = null; // in-flight preparation promise, or null
let lsfgSeq = 0;

function lsfgStatus(text, error = false) {
  const el = $('lsfg-status');
  el.textContent = text;
  el.style.color = error ? 'var(--bad, #c62828)' : '';
}

const lsfgIdleText = () =>
  'No Lossless.dll selected. With frame generation on, the zip also gets fh1nx.toml with these settings: ' +
  'extract the release zip first, then this one.';

$('lsfg-dll').addEventListener('change', () => {
  const file = $('lsfg-dll').files[0];
  const seq = ++lsfgSeq;
  lsfgCache = null;
  lsfgRun = null;
  $('clear-lsfg').hidden = !file;
  if (!file) {
    cancelLsfg();
    lsfgStatus(lsfgIdleText());
    refresh();
    return;
  }
  lsfgStatus(`Preparing the LSFG shader cache from ${file.name} (Performance)…`);
  const run = (async () => {
    try {
      const files = await prepareLsfg(file, (mode) => {
        if (seq === lsfgSeq) {
          lsfgStatus(`Preparing the LSFG shader cache from ${file.name} (${mode === 'performance' ? 'Performance' : 'Quality'})…`);
        }
      });
      if (seq !== lsfgSeq) return;
      lsfgCache = files;
      const bytes = files.reduce((sum, f) => sum + f.data.length, 0);
      lsfgStatus(`LSFG cache ready: ${files.length} files (${formatSize(bytes)}), Performance + Quality.`);
    } catch (e) {
      if (seq !== lsfgSeq || e.message === 'cancelled') return;
      lsfgCache = null;
      lsfgStatus(
        e.message === 'notDll'
          ? 'That file is not Lossless.dll: pick Lossless.dll from your Lossless Scaling folder.'
          : `LSFG preparation failed: ${e.message}`,
        true
      );
    }
  })();
  lsfgRun = run;
  run.then(() => {
    if (lsfgRun === run) lsfgRun = null;
  });
  refresh();
});

$('clear-lsfg').addEventListener('click', () => {
  ++lsfgSeq;
  lsfgRun = null;
  lsfgCache = null;
  cancelLsfg();
  $('lsfg-dll').value = '';
  $('clear-lsfg').hidden = true;
  lsfgStatus(lsfgIdleText());
  refresh();
});

for (const input of document.querySelectorAll('input')) {
  input.addEventListener('change', refresh);
}

$('clear-game').addEventListener('click', () => {
  $('iso').value = '';
  $('folder').value = '';
  refresh();
});
$('clear-tu4').addEventListener('click', () => {
  $('tu4-file').value = '';
  $('tu4-folder').value = '';
  refresh();
});
$('clear-dlc').addEventListener('click', () => {
  $('dlc-files').value = '';
  $('dlc-folder').value = '';
  refresh();
});

// sw.js serves the zip as a normal download, streamed while it is made.
async function downloadHelper() {
  if (!('serviceWorker' in navigator)) {
    throw new Error('This browser cannot stream downloads (no service workers). Try Chrome, Edge or Firefox.');
  }
  await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
  const registration = await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) {
    const claimed = new Promise((resolve) =>
      navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true })
    );
    registration.active.postMessage({ type: 'claim' });
    await claimed;
  }
  return navigator.serviceWorker.controller;
}
const helper = downloadHelper();
helper.catch((error) => log(error.message, true));

startButton.addEventListener('click', async () => {
  const game = gameSource();
  const tu4 = tu4Source();
  const dlc = dlcSource();
  if (!game && !tu4.length && !dlc.length) {
    return;
  }
  try {
    await helper;
  } catch {
    return;
  }
  const current = () => navigator.serviceWorker.controller;
  startButton.disabled = true;
  logBox.textContent = '';
  if (lsfgRun) {
    log('Waiting for the LSFG shader cache to finish preparing…');
    await lsfgRun;
    if ($('lsfg-dll').files[0] && !lsfgCache) {
      log('LSFG cache was not prepared; building the zip without it.', true);
    }
  }
  $('progress').hidden = false;
  $('progress').value = 0;
  $('status').textContent = 'Working…';
  $('status').className = 'muted';

  const worker = new Worker('./worker.js', { type: 'module' });
  const channel = new MessageChannel();
  const keepAlive = setInterval(() => current()?.postMessage({ type: 'ping' }), 10000);
  let activeFilename = game ? 'fh1-nx.zip' : 'fh1-nx-addons.zip';

  const finish = (text, error = false) => {
    clearInterval(keepAlive);
    worker.terminate();
    $('status').textContent = text;
    $('status').className = error ? 'error' : 'muted';
    refresh();
  };

  worker.onmessage = async ({ data }) => {
    if (data.type === 'log') {
      log(data.text);
    } else if (data.type === 'progress') {
      $('progress').value = data.fraction;
    } else if (data.type === 'size') {
      const id = crypto.randomUUID();
      activeFilename = data.filename || activeFilename;
      const ack = new MessageChannel();
      const registered = new Promise((resolve) => (ack.port1.onmessage = resolve));
      const controller = current();
      if (!controller) {
        log('The download helper is not running. Reload the page (F5) and try again.', true);
        finish('Something went wrong (see above).', true);
        return;
      }
      controller.postMessage({ type: 'download', id, filename: activeFilename, size: data.size }, [
        channel.port2,
        ack.port2,
      ]);
      const answered = await Promise.race([
        registered.then(() => true),
        new Promise((resolve) => setTimeout(() => resolve(false), 10000)),
      ]);
      if (!answered) {
        log('The download helper did not answer. Reload the page (F5) and try again.', true);
        finish('Something went wrong (see above).', true);
        return;
      }
      downloadFrame?.remove();
      downloadFrame = document.createElement('iframe');
      downloadFrame.hidden = true;
      downloadFrame.src = `./download/${id}/${activeFilename}`;
      document.body.appendChild(downloadFrame);
      log(`Download started: ${activeFilename} (${formatSize(data.size)})`);
    } else if (data.type === 'done') {
      const name = data.result?.filename || activeFilename;
      finish(`Done. Extract ${name} into sdmc:/switch/.`);
    } else if (data.type === 'error') {
      log(data.message, true);
      finish('Something went wrong (see above).', true);
    }
  };
  worker.onerror = (event) => {
    log(event.message || 'The worker stopped', true);
    finish('Something went wrong (see above).', true);
  };
  worker.postMessage(
    {
      game,
      tu4,
      dlc,
      lsfg: { mode: $('lsfg-mode').value, quality: $('lsfg-quality').value },
      lsfgFiles: lsfgCache ? lsfgCache.map((f) => ({ path: f.path, data: f.data })) : null,
      port: channel.port1,
    },
    [channel.port1]
  );
});

refresh();
