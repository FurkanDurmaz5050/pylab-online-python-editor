// Unified Python Execution Controller
// Primary engine: Pyodide (WebAssembly CPython in a Web Worker — works 100% client-side online)
// Secondary engine (auto-detected when hosted by server.py): Local Python 3 subprocess via SSE

export class PythonRunner {
  constructor(callbacks) {
    this.cb = callbacks;
    this.engine = 'pyodide'; // 'pyodide' | 'local'
    this.localAvailable = false;
    this.localVersion = '';
    this.wasmVersion = '';
    this.wasmReady = false;
    this.isRunning = false;

    // Pyodide Web Worker + SharedArrayBuffer for synchronous input()
    this.worker = null;
    this.signalBuffer = null;
    this.signalView = null;
    this.dataBuffer = null;
    this.dataLenView = null;
    this.dataBytes = null;

    // Local SSE session tracking
    this.localRunId = null;
    this.localAbort = null;

    this.installedPackages = new Set();
  }

  async init() {
    // Check if local server backend is available (fails gracefully on static hosting)
    const localProbe = this.probeLocalBackend();
    this.startPyodideWorker();
    await localProbe;
  }

  async probeLocalBackend() {
    const host = window.location.hostname;
    if (host !== 'localhost' && host !== '127.0.0.1' && host !== '[::1]') {
      this.localAvailable = false;
      return;
    }
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (data && data.ok) {
        this.localAvailable = true;
        this.localVersion = data.pythonVersion || '3';
        this.cb.onLocalAvailable?.(this.localVersion);
      }
    } catch {
      this.localAvailable = false;
    }
  }

  startPyodideWorker() {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.wasmReady = false;
    if (this.engine === 'pyodide') {
      this.cb.onStatus?.('loading');
    }

    if (typeof SharedArrayBuffer !== 'undefined' && self.crossOriginIsolated) {
      this.signalBuffer = new SharedArrayBuffer(4);
      this.signalView = new Int32Array(this.signalBuffer);
      this.dataBuffer = new SharedArrayBuffer(65536);
      this.dataLenView = new Int32Array(this.dataBuffer, 0, 1);
      this.dataBytes = new Uint8Array(this.dataBuffer);
    } else {
      this.signalBuffer = null;
      this.signalView = null;
      this.dataBuffer = null;
    }

    this.worker = new Worker('js/pyodide-worker.js?v=3');
    this.worker.onmessage = (event) => this.handleWorkerMessage(event.data);
    this.worker.onerror = (err) => {
      this.isRunning = false;
      this.cb.onStderr?.(`Worker hatası: ${err.message || err}\n`);
      if (this.localAvailable && this.engine === 'pyodide') {
        this.setEngine('local');
      } else {
        this.cb.onStatus?.('error');
      }
    };

    this.worker.postMessage({
      type: 'init',
      signalBuffer: this.signalBuffer,
      dataBuffer: this.dataBuffer
    });
  }

  handleWorkerMessage(msg) {
    if (!msg) return;
    switch (msg.type) {
      case 'ready':
        this.wasmReady = true;
        this.wasmVersion = msg.version || '3.13';
        if (this.engine === 'pyodide') {
          this.cb.onStatus?.('ready', this.wasmVersion, 'pyodide');
        }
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
      case 'variables':
        this.cb.onVariables?.(msg.items || []);
        break;
      case 'fs_sync':
        this.cb.onFsSync?.(msg.files || {});
        break;
      case 'done':
        this.isRunning = false;
        this.cb.onStatus?.('ready', this.wasmVersion, 'pyodide');
        this.cb.onRunDone?.(msg.ok, msg.durationMs || 0, msg.traceback || '');
        break;
      case 'repl_done':
        this.isRunning = false;
        this.cb.onStatus?.('ready', this.wasmVersion, 'pyodide');
        break;
      case 'pkg_progress':
        this.cb.onPkgProgress?.(msg.text);
        break;
      case 'pkg_result':
        if (msg.ok && msg.packageName) this.installedPackages.add(msg.packageName);
        this.cb.onPkgResult?.(msg.packageName, msg.ok, msg.error);
        break;
      case 'error':
        if (this.localAvailable && this.engine === 'pyodide') {
          this.cb.onSystem?.('Tarayıcı Python (CDN) yüklenemedi, yerel Python motoruna geçildi.\n');
          this.setEngine('local');
        } else {
          this.cb.onStatus?.('error');
          this.cb.onStderr?.(`Pyodide başlatılamadı: ${msg.message}\n`);
        }
        break;
    }
  }

  setEngine(engine) {
    if (engine === 'local' && !this.localAvailable) return;
    if (this.isRunning) this.stop();
    this.engine = engine;
    if (engine === 'local') {
      this.cb.onStatus?.('ready', this.localVersion, 'local');
    } else if (this.wasmReady) {
      this.cb.onStatus?.('ready', this.wasmVersion, 'pyodide');
    } else {
      this.cb.onStatus?.('loading');
    }
  }

  isReady() {
    return this.engine === 'local' ? this.localAvailable : this.wasmReady;
  }

  async run(files, entryFile) {
    if (this.isRunning) return;
    this.isRunning = true;
    this.cb.onStatus?.('running');

    if (this.engine === 'local') {
      await this.runLocal(files, entryFile);
    } else {
      if (!this.wasmReady) {
        this.isRunning = false;
        this.cb.onStatus?.('loading');
        this.cb.onSystem?.('Python (WASM) hâlâ yükleniyor, lütfen birkaç saniye bekleyin…\n');
        return;
      }
      this.worker.postMessage({ type: 'run', files, entryFile });
    }
  }

  async runLocal(files, entryFile) {
    const start = performance.now();
    this.localAbort = new AbortController();
    let tracebackAccum = '';

    try {
      const response = await fetch('/api/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ files, entryFile }),
        signal: this.localAbort.signal
      });

      if (!response.ok || !response.body) {
        throw new Error(`Sunucu yanıtı başarısız (${response.status})`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let ok = true;

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const parts = buffer.split('\n\n');
        buffer = parts.pop() || '';

        for (const chunk of parts) {
          const line = chunk.trim();
          if (!line.startsWith('data:')) continue;
          const payload = JSON.parse(line.slice(5).trim());
          switch (payload.type) {
            case 'session':
              this.localRunId = payload.runId;
              break;
            case 'stdout':
              this.cb.onStdout?.(payload.text);
              break;
            case 'stderr':
              tracebackAccum += payload.text;
              this.cb.onStderr?.(payload.text);
              break;
            case 'stdin_request':
              this.cb.onStdinRequest?.(payload.prompt || '');
              break;
            case 'plot':
              this.cb.onPlot?.(payload.dataUrl, payload.title);
              break;
            case 'variables':
              this.cb.onVariables?.(payload.items || []);
              break;
            case 'fs_sync':
              this.cb.onFsSync?.(payload.files || {});
              break;
            case 'done':
              ok = !!payload.ok;
              break;
          }
        }
      }

      this.isRunning = false;
      this.localRunId = null;
      this.cb.onStatus?.('ready', this.localVersion, 'local');
      this.cb.onRunDone?.(ok, performance.now() - start, tracebackAccum);
    } catch (err) {
      this.isRunning = false;
      this.localRunId = null;
      if (err.name !== 'AbortError') {
        this.cb.onStderr?.(`Yerel çalıştırma hatası: ${err.message}\n`);
      }
      this.cb.onStatus?.('ready', this.localVersion, 'local');
      this.cb.onRunDone?.(false, performance.now() - start, tracebackAccum);
    }
  }

  async sendStdin(value) {
    if (this.engine === 'local') {
      if (!this.localRunId) return;
      await fetch('/api/stdin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ runId: this.localRunId, text: value })
      }).catch(() => {});
      return;
    }

    // Primary universal path: resolve async input() Promise in Web Worker (no COOP/COEP needed)
    if (this.worker) {
      this.worker.postMessage({ type: 'stdin_reply', value });
    }

    // Secondary sync path if SharedArrayBuffer fallback is waiting
    if (this.signalView && this.dataLenView && this.dataBytes) {
      const encoded = new TextEncoder().encode(value);
      const maxLen = this.dataBytes.length - 4;
      const len = Math.min(encoded.length, maxLen);
      this.dataLenView[0] = len;
      this.dataBytes.set(encoded.subarray(0, len), 4);
      Atomics.store(this.signalView, 0, 1);
      Atomics.notify(this.signalView, 0, 1);
    }
  }

  async evalRepl(code) {
    if (this.isRunning || !code.trim()) return;
    if (this.engine === 'local') {
      this.isRunning = true;
      this.cb.onStatus?.('running');
      try {
        const res = await fetch('/api/repl', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code })
        });
        const data = await res.json();
        if (data.stdout) this.cb.onStdout?.(data.stdout);
        if (data.stderr) this.cb.onStderr?.(data.stderr);
        if (data.variables) this.cb.onVariables?.(data.variables);
      } catch (err) {
        this.cb.onStderr?.(`${err.message}\n`);
      } finally {
        this.isRunning = false;
        this.cb.onStatus?.('ready', this.localVersion, 'local');
      }
      return;
    }

    if (!this.wasmReady) {
      this.cb.onSystem?.('Python (WASM) henüz yüklenmedi.\n');
      return;
    }
    this.isRunning = true;
    this.cb.onStatus?.('running');
    this.worker.postMessage({ type: 'repl', code });
  }

  installPackage(packageName) {
    if (this.engine === 'local') {
      this.cb.onPkgResult?.(packageName, false, 'Yerel modda paket kurulumu için terminalde pip kullanın.');
      return;
    }
    if (!this.wasmReady) {
      this.cb.onPkgResult?.(packageName, false, 'Pyodide henüz hazır değil.');
      return;
    }
    this.worker.postMessage({ type: 'install_pkg', packageName });
  }

  stop() {
    if (!this.isRunning) return;
    this.isRunning = false;

    if (this.engine === 'local') {
      if (this.localRunId) {
        fetch('/api/stop', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ runId: this.localRunId })
        }).catch(() => {});
      }
      this.localAbort?.abort();
      this.localRunId = null;
      this.cb.onStatus?.('ready', this.localVersion, 'local');
      this.cb.onStopped?.();
      return;
    }

    // Terminate the Web Worker cleanly (kills infinite loops immediately!) and respawn it
    this.cb.onStopped?.();
    this.startPyodideWorker();
  }
}
