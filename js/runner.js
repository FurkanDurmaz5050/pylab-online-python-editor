// Universal Safari-proof Python Runner
// 1) Primary: Pyodide v0.26.4 inside a Web Worker (fast, stoppable infinite loops)
// 2) Automatic Fallback (10s watchdog or Worker failure): Pyodide v0.26.4 on Main Thread
//    so macOS Safari, iOS Safari, and strict WebViews NEVER get stuck on "Hazırlanıyor…".

const PYODIDE_BASE = 'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/';
const WORKER_BOOT_TIMEOUT_MS = 12000;

function loadScriptOnce(src) {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded === '1') {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error(`Yüklenemedi: ${src}`)), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = () => {
      script.dataset.loaded = '1';
      resolve();
    };
    script.onerror = () => reject(new Error(`Yüklenemedi: ${src}`));
    document.head.appendChild(script);
  });
}

function isSafariOrWebKit() {
  const ua = navigator.userAgent || '';
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isSafari = /Safari/i.test(ua) && !/Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS/i.test(ua);
  return isIOS || isSafari;
}

export class PythonRunner {
  constructor(callbacks) {
    this.cb = callbacks;
    this.mode = 'worker'; // 'worker' | 'main'
    this.ready = false;
    this.isRunning = false;

    // Worker mode state
    this.worker = null;
    this.bootTimer = null;

    // Main-thread fallback state
    this.mainPyodide = null;
    this.mainPendingStdin = null;
    this.mainCancelFlag = false;
  }

  async init() {
    this.ready = false;
    this.cb.onStatus?.('loading');

    // On Safari / iOS WebKit, Web Workers frequently stall or hit strict Wasm memory caps;
    // still try Worker on desktop Chrome/Firefox, and boot Main Thread directly on Safari/iOS
    // OR automatically fall back to Main Thread if Worker ever stalls > 12s.
    const forceMain = new URLSearchParams(window.location.search).get('mode') === 'main';
    if (forceMain || isSafariOrWebKit()) {
      await this.startMainThreadPyodide();
      return;
    }

    this.startPyodideWorker();
  }

  clearBootTimer() {
    if (this.bootTimer) {
      clearTimeout(this.bootTimer);
      this.bootTimer = null;
    }
  }

  startPyodideWorker() {
    this.mode = 'worker';
    this.clearBootTimer();
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.ready = false;
    this.cb.onStatus?.('loading');

    try {
      this.worker = new Worker('js/pyodide-worker.js?v=4');
    } catch {
      this.startMainThreadPyodide();
      return;
    }

    this.worker.onmessage = (event) => this.handleWorkerMessage(event.data);
    this.worker.onerror = () => {
      if (!this.ready) {
        this.fallbackToMainThread();
      } else {
        this.isRunning = false;
        this.cb.onStderr?.('Beklenmeyen bir hata oluştu, motor yenileniyor…\n');
        this.startPyodideWorker();
      }
    };

    // Watchdog: if Worker stalls silently (e.g. strict WebView), fall back to Main Thread
    this.bootTimer = setTimeout(() => {
      if (!this.ready && this.mode === 'worker') {
        this.fallbackToMainThread();
      }
    }, WORKER_BOOT_TIMEOUT_MS);

    this.worker.postMessage({ type: 'init' });
  }

  fallbackToMainThread() {
    this.clearBootTimer();
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.startMainThreadPyodide();
  }

  async startMainThreadPyodide() {
    this.mode = 'main';
    this.clearBootTimer();
    this.ready = false;
    this.cb.onStatus?.('loading');

    try {
      await loadScriptOnce('js/python-bootstrap.js?v=4');
      await loadScriptOnce(`${PYODIDE_BASE}pyodide.js`);

      if (typeof window.loadPyodide !== 'function') {
        throw new Error('Pyodide yükleyicisi bulunamadı');
      }

      this.mainPyodide = await window.loadPyodide({ indexURL: PYODIDE_BASE });
      this.mainPyodide.runPython(globalThis.__PYLAB_BOOTSTRAP_PYTHON__);

      const emit = (kind, text) => {
        if (!text || this.mainCancelFlag) return;
        if (kind === 'stderr') this.cb.onStderr?.(text);
        else if (kind === 'system') this.cb.onSystem?.(text);
        else this.cb.onStdout?.(text);
      };

      const stdinAsync = (promptText) =>
        new Promise((resolve, reject) => {
          this.mainPendingStdin = { resolve, reject };
          this.cb.onStdinRequest?.(promptText || '');
        });

      const stdinSync = () => {
        throw new Error('input() doğrudan eval() içinde desteklenmiyor.');
      };

      const emitPlot = (dataUrl, title) => {
        this.cb.onPlot?.(dataUrl, title || '');
      };

      const setupIo = this.mainPyodide.globals.get('_pylab_setup_io');
      setupIo(emit, stdinAsync, stdinSync, emitPlot);
      setupIo.destroy();

      const pyVersion = this.mainPyodide.runPython(
        'import sys; f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}"'
      );
      this.ready = true;
      this.cb.onStatus?.('ready', pyVersion, 'pyodide');
    } catch (err) {
      this.ready = false;
      this.cb.onStatus?.('error');
      this.cb.onStderr?.(`Python başlatılamadı: ${err?.message || err}\n`);
    }
  }

  handleWorkerMessage(msg) {
    if (!msg) return;
    switch (msg.type) {
      case 'booting':
        break;
      case 'ready':
        this.clearBootTimer();
        this.ready = true;
        this.cb.onStatus?.('ready', msg.version || '3.12', 'pyodide');
        break;
      case 'stdout':
        this.cb.onStdout?.(msg.text);
        break;
      case 'stderr':
        this.cb.onStderr?.(msg.text);
        break;
      case 'system':
        this.cb.onSystem?.(msg.text);
        break;
      case 'stdin_request':
        this.cb.onStdinRequest?.(msg.prompt || '');
        break;
      case 'plot':
        this.cb.onPlot?.(msg.dataUrl, msg.title);
        break;
      case 'done':
        this.isRunning = false;
        this.cb.onStatus?.('ready', '', 'pyodide');
        this.cb.onRunDone?.(msg.ok, msg.durationMs || 0, msg.traceback || '');
        break;
      case 'error':
        if (!this.ready) {
          this.fallbackToMainThread();
        } else {
          this.isRunning = false;
          this.cb.onStatus?.('error');
          this.cb.onStderr?.(`Pyodide hatası: ${msg.message}\n`);
        }
        break;
    }
  }

  isReady() {
    return this.ready;
  }

  async run(files, entryFile) {
    if (this.isRunning || !this.ready) return;
    this.isRunning = true;
    this.cb.onStatus?.('running');

    if (this.mode === 'worker' && this.worker) {
      this.worker.postMessage({ type: 'run', files, entryFile });
      return;
    }

    await this.runOnMainThread(files, entryFile);
  }

  async runOnMainThread(files, entryFile) {
    const pyodide = this.mainPyodide;
    const start = performance.now();
    this.mainCancelFlag = false;

    try {
      const FS = pyodide.FS;
      try { FS.mkdir('/workspace'); } catch { /* exists */ }
      for (const [name, content] of Object.entries(files)) {
        FS.writeFile(`/workspace/${name.replace(/^\/+/, '')}`, content, { encoding: 'utf8' });
      }

      const combined = Object.entries(files)
        .filter(([k]) => k.endsWith('.py'))
        .map(([, v]) => v)
        .join('\n');

      if (combined.trim()) {
        try {
          let notifiedLoading = false;
          await pyodide.loadPackagesFromImports(combined, {
            messageCallback: (msg) => {
              if (msg && msg.startsWith('Loading ') && !notifiedLoading) {
                notifiedLoading = true;
                const label = combined.includes('matplotlib')
                  ? '🎨 Grafik hazırlanıyor…\n'
                  : '📦 Kütüphaneler hazırlanıyor…\n';
                this.cb.onSystem?.(label);
              }
            }
          });
          pyodide.runPython('_pylab_patch_matplotlib()');
        } catch {
          // ignore unknown imports
        }
      }

      // Let the browser paint before running Python
      await new Promise((r) => setTimeout(r, 0));

      const runFn = pyodide.globals.get('_pylab_run_file');
      const resJson = await runFn(entryFile, JSON.stringify(Object.keys(files)));
      runFn.destroy();

      if (this.mainCancelFlag) return;
      const result = JSON.parse(resJson);
      this.isRunning = false;
      this.cb.onStatus?.('ready', '', 'pyodide');
      this.cb.onRunDone?.(!!result.ok, performance.now() - start, result.traceback || '');
    } catch (err) {
      if (this.mainCancelFlag) return;
      this.isRunning = false;
      this.cb.onStderr?.(`${err?.message || err}\n`);
      this.cb.onStatus?.('ready', '', 'pyodide');
      this.cb.onRunDone?.(false, performance.now() - start, '');
    }
  }

  async sendStdin(value) {
    if (this.mode === 'main') {
      if (this.mainPendingStdin) {
        const { resolve } = this.mainPendingStdin;
        this.mainPendingStdin = null;
        resolve(value ?? '');
      }
      return;
    }

    if (this.worker) {
      this.worker.postMessage({ type: 'stdin_reply', value });
    }
  }

  stop() {
    if (!this.isRunning) return;
    this.isRunning = false;

    if (this.mode === 'main') {
      this.mainCancelFlag = true;
      if (this.mainPendingStdin) {
        const { reject } = this.mainPendingStdin;
        this.mainPendingStdin = null;
        reject(new Error('__PYLAB_EOF__'));
      }
      this.cb.onStatus?.('ready', '', 'pyodide');
      this.cb.onStopped?.();
      return;
    }

    this.cb.onStopped?.();
    this.startPyodideWorker();
  }
}
