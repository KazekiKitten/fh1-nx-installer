// The page: picks any of the base game, Title Update 4, DLC packs and the LSFG cache made from Lossless.dll,
// runs worker.js and hands its zip stream to sw.js.

import { cancelLsfg, prepareLsfg } from './lib/lsfg.js';

const $ = (id) => document.getElementById(id);
const startButton = $('start');
const logBox = $('log');
let downloadFrame = null;
let busy = false;
let status = null; // { key, vars, error } so it can be redrawn when the language changes
const notes = {}; // step -> translation key of a drop warning

// Strings live in index.html; this falls back to the key if the page script did not run.
const tr = (key, vars) => window.fh1t?.(key, vars) ?? key;

function setStatus(key, vars, error = false) {
  status = key ? { key, vars, error } : null;
  $('status').textContent = key ? tr(key, vars) : '';
  $('status').className = error ? 'error' : 'muted';
  const line = $('status').parentElement;
  if (error) line.dataset.state = 'bad';
  else if (key === 'done') line.dataset.state = 'ok';
  else delete line.dataset.state;
}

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

function setStep(step, count, warning, ready = count > 0) {
  const card = document.querySelector(`fieldset.card[data-step="${step}"]`);
  const row = document.querySelector(`.manifest-row[data-target="${step}"]`);
  card.classList.toggle('has-selection', ready);
  card.classList.toggle('has-warning', Boolean(warning));
  row.classList.toggle('is-ready', ready && !warning);
  row.classList.toggle('has-warning', Boolean(warning));
  row.querySelector('.manifest-state').textContent = warning ? tr('badgeCheck') : ready ? tr('badgeReady') : tr('notAdded');
  const note = $(`${step}-note`);
  note.textContent = warning ? tr(warning) : '';
  note.hidden = !warning;
}

// Fills a picker box with what is selected, or how to select it.
function describe(step, files, emptyKey, folder) {
  let title = tr(emptyKey);
  let detail = tr('orDrop');
  if (files.length) {
    const size = formatSize(files.reduce((sum, f) => sum + f.size, 0));
    title = folder || (files.length > 1 ? `${files[0].name} +${files.length - 1}` : files[0].name);
    detail = folder || files.length > 1 ? tr('files', { n: files.length, size }) : size;
  }
  $(`${step}-pick`).textContent = title;
  $(`${step}-sub`).textContent = detail;
}

const folderName = (id) => $(id).files[0]?.webkitRelativePath.split('/')[0];

function gameWarning(game) {
  if (game?.kind === 'iso' && !/\.iso$/i.test(game.file.name)) return 'warnIso';
  if (game?.kind === 'folder' && !game.entries.some((e) => e.path.toLowerCase() === 'default.xex')) return 'warnXex';
  return null;
}

function refresh() {
  $('iso').hidden = radioValue('kind') !== 'iso';
  $('folder').hidden = radioValue('kind') !== 'folder';
  $('tu4-file').hidden = radioValue('tu4-kind') !== 'file';
  $('tu4-folder').hidden = radioValue('tu4-kind') !== 'folder';
  $('dlc-files').hidden = radioValue('dlc-kind') !== 'files';
  $('dlc-folder').hidden = radioValue('dlc-kind') !== 'folder';

  const game = gameSource();
  const gameFiles = !game ? [] : game.kind === 'iso' ? [game.file] : game.entries.map((e) => e.file);
  const tu4 = tu4Source();
  const dlc = dlcSource();
  const dll = $('lsfg-dll').files[0];

  $('clear-game').hidden = !game;
  $('clear-tu4').hidden = tu4.length === 0;
  $('clear-dlc').hidden = dlc.length === 0;
  $('clear-lsfg').hidden = !dll;

  const gameIsFolder = radioValue('kind') === 'folder';
  const tu4IsFolder = radioValue('tu4-kind') === 'folder';
  const dlcIsFolder = radioValue('dlc-kind') === 'folder';
  describe('game', gameFiles, gameIsFolder ? 'chooseFolder' : 'chooseFile', gameIsFolder && folderName('folder'));
  describe('tu4', tu4.map((e) => e.file), tu4IsFolder ? 'chooseFolder' : 'chooseFiles', tu4IsFolder && folderName('tu4-folder'));
  describe('dlc', dlc.map((e) => e.file), dlcIsFolder ? 'chooseFolder' : 'chooseFiles', dlcIsFolder && folderName('dlc-folder'));
  describe('lsfg', dll ? [dll] : [], 'chooseFile');

  setStep('game', gameFiles.length, notes.game || gameWarning(game));
  setStep('tu4', tu4.length, notes.tu4);
  setStep('dlc', dlc.length, notes.dlc);

  const frameGen = $('lsfg-mode').value !== 'off';
  const lsfgWarning =
    notes.lsfg || (frameGen && !dll ? 'lsfgNeedsDll' : game && !frameGen && lsfgCache ? 'lsfgIsOff' : null);
  setStep('lsfg', dll ? 1 : 0, lsfgWarning, Boolean(lsfgCache));
  renderLsfgStatus(Boolean(game));

  const hasAny = Boolean(game || tu4.length || dlc.length || lsfgCache);
  startButton.textContent = tr(busy ? 'building' : !hasAny || game ? 'createZip' : 'createAddons');
  startButton.disabled = busy || !hasAny;
  $('action-hint').textContent = hasAny ? '' : tr(lsfgState?.key === 'lsfgPreparing' ? 'waitingLsfg' : 'hintPick');

  for (const el of document.querySelectorAll('input, select, button.secondary:not(#open-guide)')) {
    el.disabled = busy;
  }
  // Quality only matters when fh1nx.toml is written, which needs frame generation on.
  $('lsfg-quality').disabled = busy || !frameGen;
  if (status) setStatus(status.key, status.vars, status.error);
}

// LSFG: Lossless.dll -> shader cache, prepared in the browser as soon as the DLL is picked (lib/lsfg.js).
let lsfgCache = null; // [{ path: 'lsfg/Cache/<Mode>/<name>', data }] or null
let lsfgRun = null; // in-flight preparation promise, or null
let lsfgSeq = 0;

let lsfgState = null; // { key, vars, error }, or null when no DLL is selected

function renderLsfgStatus(withGame) {
  const el = $('lsfg-status');
  // The idle text contains <code> markup; other states include file names, so they are set as text.
  if (!lsfgState) {
    el.innerHTML = tr('lsfgDefaultStatus');
  } else {
    el.textContent = tr(lsfgState.key, lsfgState.vars);
    // Only a zip with the game carries fh1nx.toml (lib/installer.js).
    if (lsfgCache && !withGame) el.textContent += `. ${tr('lsfgAddon')}`;
  }
  el.style.color = lsfgState?.error ? 'var(--bad)' : '';
}

function setLsfg(key, vars, error = false) {
  lsfgState = key ? { key, vars, error } : null;
  refresh();
}

$('lsfg-dll').addEventListener('change', () => {
  const file = $('lsfg-dll').files[0];
  const seq = ++lsfgSeq;
  lsfgCache = null;
  lsfgRun = null;
  delete notes.lsfg;
  if (!file) {
    cancelLsfg();
    setLsfg(null);
    return;
  }
  const preparing = (mode) =>
    setLsfg('lsfgPreparing', { file: file.name, mode: tr(mode === 'performance' ? 'lsfgPerf' : 'lsfgQual') });
  preparing('performance');
  const run = (async () => {
    try {
      const files = await prepareLsfg(file, (mode) => {
        if (seq === lsfgSeq) preparing(mode);
      });
      if (seq !== lsfgSeq) return;
      lsfgCache = files;
      const bytes = files.reduce((sum, f) => sum + f.data.length, 0);
      setLsfg('lsfgReady', { n: files.length, size: formatSize(bytes) });
    } catch (e) {
      if (seq !== lsfgSeq || e.message === 'cancelled') return;
      lsfgCache = null;
      if (e.message === 'notDll') setLsfg('lsfgNotDll', {}, true);
      else setLsfg('lsfgFailed', { error: e.message }, true);
    }
  })();
  lsfgRun = run;
  run.then(() => {
    if (lsfgRun === run) lsfgRun = null;
  });
});

$('clear-lsfg').addEventListener('click', () => {
  ++lsfgSeq;
  lsfgRun = null;
  lsfgCache = null;
  cancelLsfg();
  $('lsfg-dll').value = '';
  setLsfg(null);
});

for (const input of document.querySelectorAll('input, select')) {
  input.addEventListener('change', () => {
    const step = input.closest('fieldset.card')?.dataset.step;
    delete notes[step];
    if (!busy) setStatus(null);
    $('open-guide').hidden = true;
    refresh();
  });
}
document.addEventListener('fh1:lang', refresh);

$('clear-game').addEventListener('click', () => {
  delete notes.game;
  $('iso').value = '';
  $('folder').value = '';
  refresh();
});
$('clear-tu4').addEventListener('click', () => {
  delete notes.tu4;
  $('tu4-file').value = '';
  $('tu4-folder').value = '';
  refresh();
});
$('clear-dlc').addEventListener('click', () => {
  delete notes.dlc;
  $('dlc-files').value = '';
  $('dlc-folder').value = '';
  refresh();
});

// Dropping on a card selects the files; dropping elsewhere must not navigate away from the page.
const dropTargets = {
  game: { input: 'iso', radio: ['kind', 'iso'] },
  tu4: { input: 'tu4-file', radio: ['tu4-kind', 'file'] },
  dlc: { input: 'dlc-files', radio: ['dlc-kind', 'files'] },
  lsfg: { input: 'lsfg-dll' },
};
const hasFiles = (event) => event.dataTransfer?.types.includes('Files');

for (const type of ['dragover', 'drop']) {
  document.addEventListener(type, (event) => {
    if (!hasFiles(event)) return;
    const isFolder = [...(event.dataTransfer.items ?? [])].some((item) => item.webkitGetAsEntry?.()?.isDirectory);
    // A folder input reads a dropped folder itself (keeping the relative paths).
    if (event.target.matches?.('input[webkitdirectory]:enabled') && (type === 'dragover' || isFolder)) return;
    event.preventDefault();
    const step = event.target.closest?.('fieldset.card')?.dataset.step;
    if (type === 'dragover') {
      event.dataTransfer.dropEffect = step && !busy ? 'copy' : 'none';
      return;
    }
    if (!step || busy) return;
    const { input, radio } = dropTargets[step];
    if (isFolder) {
      notes[step] = 'warnFolderDrop';
      refresh();
      return;
    }
    const picked = new DataTransfer();
    const files = [...event.dataTransfer.files];
    for (const file of $(input).multiple ? files : files.slice(0, 1)) picked.items.add(file);
    if (!picked.files.length) return;
    if (radio) document.querySelector(`input[name="${radio[0]}"][value="${radio[1]}"]`).checked = true;
    $(input).files = picked.files;
    $(input).dispatchEvent(new Event('change', { bubbles: true }));
  });
}

window.addEventListener('beforeunload', (event) => {
  if (busy) event.preventDefault();
});

$('copy-log').addEventListener('click', async () => {
  const text = [...logBox.children].map((line) => line.textContent).join('\n');
  try {
    await navigator.clipboard.writeText(text);
    $('copy-log').textContent = tr('copied');
    setTimeout(() => ($('copy-log').textContent = tr('copyLog')), 1600);
  } catch {
    getSelection().selectAllChildren(logBox); // clipboard blocked: leave it selected for Ctrl+C
  }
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
  if (busy || (!game && !tu4.length && !dlc.length && !lsfgCache)) {
    return;
  }
  busy = true;
  refresh();
  try {
    await helper;
  } catch {
    busy = false;
    refresh();
    return;
  }
  const current = () => navigator.serviceWorker.controller;
  logBox.textContent = '';
  $('open-guide').hidden = true;
  $('copy-log').hidden = true;
  if (lsfgRun) {
    setStatus('waitingLsfg');
    await lsfgRun;
    if ($('lsfg-dll').files[0] && !lsfgCache) {
      log(tr('lsfgSkipped'), true);
    }
  }
  $('progress').hidden = false;
  $('progress').value = 0;
  $('percent').textContent = '0%';
  setStatus('working');
  // On narrow screens the progress is below the cards, so bring it into view.
  if (matchMedia('(max-width: 900px)').matches) $('status').scrollIntoView({ block: 'center' });

  const worker = new Worker('./worker.js', { type: 'module' });
  const channel = new MessageChannel();
  const keepAlive = setInterval(() => current()?.postMessage({ type: 'ping' }), 10000);
  let activeFilename = game ? 'fh1-nx.zip' : 'fh1-nx-addons.zip';

  const finish = (key, vars, error = false) => {
    clearInterval(keepAlive);
    worker.terminate();
    busy = false;
    if (error) {
      $('progress').hidden = true;
      $('percent').textContent = '';
    } else {
      $('progress').value = 1;
      $('percent').textContent = '100%';
      $('open-guide').hidden = false;
    }
    setStatus(key, vars, error);
    $('copy-log').hidden = !logBox.childElementCount;
    refresh();
  };

  worker.onmessage = async ({ data }) => {
    if (data.type === 'log') {
      log(data.text);
    } else if (data.type === 'progress') {
      $('progress').value = data.fraction;
      $('percent').textContent = `${Math.floor(data.fraction * 100)}%`;
    } else if (data.type === 'size') {
      const id = crypto.randomUUID();
      activeFilename = data.filename || activeFilename;
      const ack = new MessageChannel();
      const registered = new Promise((resolve) => (ack.port1.onmessage = resolve));
      const controller = current();
      if (!controller) {
        log(tr('noHelper'), true);
        finish('failed', {}, true);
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
        log(tr('helperSilent'), true);
        finish('failed', {}, true);
        return;
      }
      downloadFrame?.remove();
      downloadFrame = document.createElement('iframe');
      downloadFrame.hidden = true;
      downloadFrame.src = `./download/${id}/${activeFilename}`;
      document.body.appendChild(downloadFrame);
      log(tr('downloadStarted', { name: activeFilename, size: formatSize(data.size) }));
    } else if (data.type === 'done') {
      const name = data.result?.filename || activeFilename;
      finish('done', { name });
    } else if (data.type === 'error') {
      log(data.message, true);
      finish('failed', {}, true);
    }
  };
  worker.onerror = (event) => {
    log(event.message || 'The worker stopped', true);
    finish('failed', {}, true);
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
