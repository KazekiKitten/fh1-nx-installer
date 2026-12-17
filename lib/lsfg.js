// Lossless.dll -> LSFG shader cache, adapted from blacklight_reswitch's installer (lib/lsfg.js, GPL-3.0;
// itself from celosia-nx's installer): the preparer (wasm/lsfgprep-bundle.js: lsfg-deko3d + SPIRV-Cross +
// uam built to WebAssembly, vendored from blacklight_reswitch) runs in a worker made from memory (Blob).
// Its output goes to lsfg/Cache/{Performance,Quality}/, the folder FH1-nx reads
// (sdmc:/switch/fh1-nx/lsfg/Cache/... first, then the shared sdmc:/config/lsfg/Cache/Deko3D/...).

function workerBody() {
  /* global createLsfgPrep */
  let module = null;
  onmessage = async (event) => {
    const { dll, wasm } = event.data;
    try {
      if (!module) {
        module = await createLsfgPrep({ wasmBinary: wasm, print: () => {}, printErr: (m) => postMessage({ type: 'log', text: m }) });
      }
      const M = module;
      M.FS.writeFile('/Lossless.dll', new Uint8Array(dll));
      const result = {};
      for (const [label, perf] of [['Performance', 1], ['Quality', 0]]) {
        postMessage({ type: 'step', mode: perf ? 'performance' : 'quality' });
        const out = '/out/' + label;
        try {
          M.FS.mkdirTree(out);
        } catch (e) {
          // exists
        }
        const rc = M.ccall('lsfgprep_run', 'number', ['string', 'string', 'number'], ['/Lossless.dll', out, perf]);
        if (rc !== 0) {
          throw new Error(M.UTF8ToString(M.ccall('lsfgprep_error', 'number', [], [])) || 'code ' + rc);
        }
        result[label] = M.FS.readdir(out).filter((n) => n !== '.' && n !== '..').map((n) => ({ name: n, data: M.FS.readFile(out + '/' + n) }));
      }
      postMessage({ type: 'done', result });
    } catch (e) {
      postMessage({ type: 'error', text: String((e && e.message) || e) });
    }
  };
}

function wasmBytes() {
  const s = atob(self.LSFGPREP.wasm);
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) {
    b[i] = s.charCodeAt(i);
  }
  return b.buffer;
}

let bundle = null;
function loadBundle() {
  bundle ??= new Promise((resolve, reject) => {
    if (self.LSFGPREP) {
      resolve();
      return;
    }
    const script = document.createElement('script');
    script.src = './wasm/lsfgprep-bundle.js';
    script.onload = () => (self.LSFGPREP ? resolve() : reject(new Error('missing')));
    script.onerror = () => reject(new Error('missing'));
    document.head.appendChild(script);
  });
  return bundle;
}

let running = null; // { worker, cancel }
let token = 0;

function stopRunning() {
  const job = running;
  if (!job) return;
  running = null;
  job.worker.terminate();
  job.cancel();
}

// Stops any preparation in flight; its promise rejects with 'cancelled'.
export function cancelLsfg() {
  token++;
  stopRunning();
}

// file: the chosen Lossless.dll (from the user's own Lossless Scaling install). onStep(mode) for each mode.
// Resolves to [{ path: 'lsfg/Cache/<Mode>/<name>', data }].
// Errors: 'notDll', 'missing', 'cancelled', or the preparer's own message.
export async function prepareLsfg(file, onStep) {
  const myToken = ++token;
  stopRunning();
  const dll = await file.arrayBuffer();
  if (myToken !== token) throw new Error('cancelled');
  const head = new Uint8Array(dll, 0, Math.min(2, dll.byteLength));
  if (dll.byteLength < 1024 || head[0] !== 0x4d || head[1] !== 0x5a) {
    throw new Error('notDll');
  }
  await loadBundle();
  if (myToken !== token) throw new Error('cancelled');
  const source = self.LSFGPREP.js + '\n;(' + workerBody.toString() + ')();\n';
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  const worker = new Worker(url);
  let cancel;
  const cancelled = new Promise((_, reject) => {
    cancel = () => reject(new Error('cancelled'));
  });
  running = { worker, cancel };
  try {
    return await Promise.race([
      new Promise((resolve, reject) => {
        worker.onmessage = ({ data: m }) => {
          if (m.type === 'step') {
            onStep(m.mode);
          } else if (m.type === 'log') {
            console.log('[lsfgprep]', m.text);
          } else if (m.type === 'error') {
            reject(new Error(m.text));
          } else if (m.type === 'done') {
            const files = [];
            for (const mode of ['Performance', 'Quality']) {
              for (const f of m.result[mode]) {
                files.push({ path: `lsfg/Cache/${mode}/${f.name}`, data: f.data });
              }
            }
            resolve(files);
          }
        };
        worker.onerror = (e) => reject(new Error(e.message || 'worker error'));
        const wasm = wasmBytes();
        worker.postMessage({ dll, wasm }, [dll, wasm]);
      }),
      cancelled,
    ]);
  } finally {
    worker.terminate();
    URL.revokeObjectURL(url);
    if (running?.worker === worker) {
      running = null;
    }
  }
}
