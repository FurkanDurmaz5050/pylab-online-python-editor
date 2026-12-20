// Safari-safe Pyodide Web Worker (uses Pyodide v0.26.4 — rock-solid on macOS Safari,
// iOS Safari, Chrome, Firefox, and Edge without Wasm-GC / Wasm-EH WebKit crashes).

importScripts('./python-bootstrap.js?v=4');

// v0.26.4 is universally stable across Safari/iOS WebKit and all desktop/mobile browsers
const PYODIDE_BASE = 'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/';

let pyodide = null;
let pendingAsyncStdin = null;

// Output batching to keep UI smooth even during heavy print loops
let pendingStreamKind = null;
let pendingStreamText = '';
let lastFlushTime = 0;

function flushOutput() {
  if (pendingStreamText.length > 0 && pendingStreamKind) {
    self.postMessage({ type: pendingStreamKind, text: pendingStreamText });
    pendingStreamText = '';
    lastFlushTime = performance.now();
  }
}

function enqueueOutput(kind, text) {
  if (!text) return;
  if (pendingStreamKind && pendingStreamKind !== kind) {
    flushOutput();
  }
  pendingStreamKind = kind;
  pendingStreamText += text;
  const now = performance.now();
  if (pendingStreamText.length >= 2048 || now - lastFlushTime >= 18) {
    flushOutput();
  }
}

function requestStdinAsync(promptText) {
  flushOutput();
  return new Promise((resolve, reject) => {
    pendingAsyncStdin = { resolve, reject };
    self.postMessage({ type: 'stdin_request', prompt: promptText || '' });
  });
}

function requestStdinSync() {
  throw new Error('input() doğrudan eval() içinde desteklenmiyor.');
}

function emitPlot(dataUrl, title) {
  flushOutput();
  self.postMessage({ type: 'plot', dataUrl, title: title || '' });
}

self.addEventListener('error', (e) => {
  self.postMessage({ type: 'error', message: e.message || 'Worker hatası' });
});

self.addEventListener('unhandledrejection', (e) => {
  const msg = e.reason ? (e.reason.message || String(e.reason)) : 'Bilinmeyen hata';
  self.postMessage({ type: 'error', message: msg });
});

async function initPyodide() {
  self.postMessage({ type: 'booting' });
  importScripts(`${PYODIDE_BASE}pyodide.js`);
  pyodide = await loadPyodide({ indexURL: PYODIDE_BASE });

  pyodide.runPython(globalThis.__PYLAB_BOOTSTRAP_PYTHON__);
  const setupIo = pyodide.globals.get('_pylab_setup_io');
  setupIo(enqueueOutput, requestStdinAsync, requestStdinSync, emitPlot);
  setupIo.destroy();

  const pyVersion = pyodide.runPython(
    'import sys; f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}"'
  );
  self.postMessage({ type: 'ready', version: pyVersion });
}

function syncFilesToVfs(files) {
  const FS = pyodide.FS;
  const root = '/workspace';
  try {
    FS.mkdir(root);
  } catch {
    // exists
  }

  for (const [name, content] of Object.entries(files)) {
    const safeName = name.replace(/^\/+/, '');
    FS.writeFile(`${root}/${safeName}`, content, { encoding: 'utf8' });
  }
}

async function autoLoadImports(files) {
  const combined = Object.entries(files)
    .filter(([k]) => k.endsWith('.py'))
    .map(([, v]) => v)
    .join('\n');

  if (!combined.trim()) return;
  try {
    let notifiedLoading = false;
    await pyodide.loadPackagesFromImports(combined, {
      messageCallback: (msg) => {
        if (msg && msg.startsWith('Loading ') && !notifiedLoading) {
          notifiedLoading = true;
          const label = combined.includes('matplotlib')
            ? '🎨 Grafik hazırlanıyor…\n'
            : '📦 Kütüphaneler hazırlanıyor…\n';
          enqueueOutput('system', label);
          flushOutput();
        }
      }
    });
    pyodide.runPython('_pylab_patch_matplotlib()');
  } catch {
    // Ignore unknown/local imports
  }
}

async function handleRun(msg) {
  if (!pyodide) {
    self.postMessage({ type: 'stderr', text: 'Python henüz hazır değil.\n' });
    self.postMessage({ type: 'done', ok: false, durationMs: 0 });
    return;
  }

  const start = performance.now();
  try {
    syncFilesToVfs(msg.files);
    await autoLoadImports(msg.files);

    const runFn = pyodide.globals.get('_pylab_run_file');
    const resJson = await runFn(msg.entryFile, JSON.stringify(Object.keys(msg.files)));
    runFn.destroy();
    flushOutput();

    const result = JSON.parse(resJson);
    self.postMessage({
      type: 'done',
      ok: !!result.ok,
      traceback: result.traceback || '',
      durationMs: performance.now() - start
    });
  } catch (err) {
    flushOutput();
    self.postMessage({ type: 'stderr', text: `${err?.message || err}\n` });
    self.postMessage({
      type: 'done',
      ok: false,
      durationMs: performance.now() - start
    });
  }
}

self.onmessage = async (event) => {
  const msg = event.data;
  if (!msg || !msg.type) return;

  if (msg.type === 'stdin_reply') {
    if (pendingAsyncStdin) {
      const { resolve } = pendingAsyncStdin;
      pendingAsyncStdin = null;
      resolve(msg.value ?? '');
    }
    return;
  }

  if (msg.type === 'init') {
    try {
      await initPyodide();
    } catch (err) {
      self.postMessage({ type: 'error', message: err?.message || String(err) });
    }
  } else if (msg.type === 'run') {
    await handleRun(msg);
  }
};
