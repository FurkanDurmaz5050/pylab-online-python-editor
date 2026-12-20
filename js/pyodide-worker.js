// Pyodide Web Worker — runs real CPython (WebAssembly) off the main thread
// Uses async Promise-based stdin + Python AST rewriting so interactive input() works in
// 100% of browsers (Safari, iOS, Chrome, Firefox, embedded webviews, static hosts)
// with ZERO dependency on COOP/COEP headers or SharedArrayBuffer.

const PYODIDE_URLS = [
  'https://cdn.jsdelivr.net/pyodide/v0.29.3/full/',
  'https://cdn.jsdelivr.net/pyodide/v0.27.5/full/'
];

let pyodide = null;
let signalView = null;
let dataLenView = null;
let dataBytes = null;
let pendingAsyncStdin = null;
const textDecoder = new TextDecoder('utf-8');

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

// Universal non-blocking Promise-based stdin (works everywhere without COOP/COEP)
function requestStdinAsync(promptText) {
  flushOutput();
  return new Promise((resolve, reject) => {
    pendingAsyncStdin = { resolve, reject };
    self.postMessage({ type: 'stdin_request', prompt: promptText || '' });
  });
}

// Optional SharedArrayBuffer sync fallback (only used if code calls input() via dynamic eval)
function requestStdinSync(promptText) {
  flushOutput();
  if (!signalView || !dataLenView || !dataBytes) {
    throw new Error('input() doğrudan eval() içinde bu tarayıcıda desteklenmiyor.');
  }
  Atomics.store(signalView, 0, 0);
  self.postMessage({ type: 'stdin_request', prompt: promptText || '' });
  Atomics.wait(signalView, 0, 0);

  const status = Atomics.load(signalView, 0);
  if (status === 2) {
    throw new Error('__PYLAB_EOF__');
  }
  const len = dataLenView[0];
  const copy = new Uint8Array(len);
  copy.set(dataBytes.subarray(4, 4 + len));
  return textDecoder.decode(copy);
}

function emitPlot(dataUrl, title) {
  flushOutput();
  self.postMessage({ type: 'plot', dataUrl, title: title || '' });
}

const BOOTSTRAP_PYTHON = `
import ast
import sys
import os
import io
import builtins
import importlib.util
import inspect
import traceback
import types
import json
import base64

# Always force non-interactive Agg backend so Matplotlib works inside Web Workers
os.environ["MPLBACKEND"] = "Agg"

_PYLAB_WORKSPACE = "/workspace"
os.makedirs(_PYLAB_WORKSPACE, exist_ok=True)
if _PYLAB_WORKSPACE not in sys.path:
    sys.path.insert(0, _PYLAB_WORKSPACE)
os.chdir(_PYLAB_WORKSPACE)

class _PyLabStream(io.TextIOBase):
    def __init__(self, kind, emit_fn):
        self._kind = kind
        self._emit = emit_fn

    def write(self, s):
        if not isinstance(s, str):
            s = str(s)
        if s:
            self._emit(self._kind, s)
        return len(s)

    def flush(self):
        pass

    def isatty(self):
        return False

_pylab_async_stdin_js = None

async def _pylab_async_input(prompt=""):
    if prompt:
        sys.stdout.write(str(prompt))
        sys.stdout.flush()
    return await _pylab_async_stdin_js(str(prompt))

def _pylab_setup_io(emit_fn, stdin_async_fn, stdin_sync_fn, plot_fn):
    global _pylab_async_stdin_js
    sys.stdout = _PyLabStream("stdout", emit_fn)
    sys.stderr = _PyLabStream("stderr", emit_fn)
    sys._pylab_plot_fn = plot_fn
    _pylab_async_stdin_js = stdin_async_fn

    def _pylab_input_sync(prompt=""):
        if prompt:
            sys.stdout.write(str(prompt))
            sys.stdout.flush()
        try:
            return stdin_sync_fn(str(prompt))
        except Exception as exc:
            msg = str(exc)
            if "__PYLAB_EOF__" in msg:
                raise EOFError("Girdi sonlandırıldı")
            raise RuntimeError(msg)

    builtins.input = _pylab_input_sync

def _pylab_patch_matplotlib():
    if "matplotlib" not in sys.modules and importlib.util.find_spec("matplotlib") is None:
        return
    try:
        os.environ["MPLBACKEND"] = "Agg"
        import matplotlib
        matplotlib.use("Agg", force=True)
        import matplotlib.pyplot as plt
        if getattr(plt, "_pylab_patched", False):
            return

        def _capture_open_figures():
            fignums = plt.get_fignums()
            captured = 0
            for num in fignums:
                fig = plt.figure(num)
                buf = io.BytesIO()
                fig.savefig(buf, format="png", dpi=140, bbox_inches="tight", facecolor="white")
                buf.seek(0)
                b64 = base64.b64encode(buf.read()).decode("ascii")
                title = ""
                if fig._suptitle and fig._suptitle.get_text():
                    title = fig._suptitle.get_text()
                elif fig.axes and fig.axes[0].get_title():
                    title = fig.axes[0].get_title()
                sys._pylab_plot_fn("data:image/png;base64," + b64, title)
                captured += 1
            if fignums:
                plt.close("all")
            return captured

        def _pylab_show(*args, **kwargs):
            _capture_open_figures()

        plt.show = _pylab_show
        plt._pylab_capture_open_figures = _capture_open_figures
        plt._pylab_patched = True
    except Exception:
        pass

def _pylab_compile_async_input(source, filename):
    tree = ast.parse(source, filename=filename, mode="exec")

    func_defs = {}
    for node in ast.walk(tree):
        if isinstance(node, ast.FunctionDef):
            if not (node.name.startswith("__") and node.name.endswith("__")):
                func_defs[node.name] = node

    async_funcs = set()
    changed = True
    while changed:
        changed = False
        for name, fn in func_defs.items():
            if name in async_funcs:
                continue
            for sub in ast.walk(fn):
                if isinstance(sub, ast.Call) and isinstance(sub.func, ast.Name):
                    if sub.func.id == "input" or sub.func.id in async_funcs:
                        async_funcs.add(name)
                        changed = True
                        break

    class _InputTransformer(ast.NodeTransformer):
        def visit_FunctionDef(self, node):
            self.generic_visit(node)
            if node.name in async_funcs:
                kwargs = {
                    "name": node.name,
                    "args": node.args,
                    "body": node.body,
                    "decorator_list": node.decorator_list,
                    "returns": node.returns,
                    "type_comment": node.type_comment,
                }
                if hasattr(node, "type_params"):
                    kwargs["type_params"] = node.type_params
                return ast.copy_location(ast.AsyncFunctionDef(**kwargs), node)
            return node

        def visit_Call(self, node):
            self.generic_visit(node)
            if isinstance(node.func, ast.Name):
                if node.func.id == "input":
                    new_call = ast.Call(
                        func=ast.Name(id="_pylab_async_input", ctx=ast.Load()),
                        args=node.args,
                        keywords=node.keywords,
                    )
                    ast.copy_location(new_call, node)
                    return ast.copy_location(ast.Await(value=new_call), node)
                if node.func.id in async_funcs:
                    return ast.copy_location(ast.Await(value=node), node)
            return node

    tree = _InputTransformer().visit(tree)
    ast.fix_missing_locations(tree)
    return compile(tree, filename, "exec", flags=ast.PyCF_ALLOW_TOP_LEVEL_AWAIT)

_pylab_user_ns = {"__name__": "__main__", "__file__": "/workspace/main.py"}

def _pylab_clear_local_modules(filenames):
    mod_names = set()
    for name in filenames:
        if name.endswith(".py"):
            mod = name[:-3].replace("/", ".")
            mod_names.add(mod)
            if "." in mod:
                mod_names.add(mod.split(".")[0])
    for mod in list(sys.modules.keys()):
        if mod in mod_names:
            del sys.modules[mod]

def _pylab_inspect_vars():
    items = []
    for k, v in _pylab_user_ns.items():
        if k.startswith("_") or isinstance(v, types.ModuleType):
            continue
        tname = type(v).__name__
        try:
            shape = getattr(v, "shape", None)
            if shape is not None and isinstance(shape, tuple):
                tname = f"{tname}{shape}"
            elif isinstance(v, (list, tuple, set, dict)):
                tname = f"{tname}[{len(v)}]"
            val_str = repr(v)
        except Exception:
            val_str = f"<{tname}>"
        if len(val_str) > 180:
            val_str = val_str[:177] + "..."
        items.append({"name": k, "type": tname, "value": val_str})
    items.sort(key=lambda x: x["name"].lower())
    return json.dumps(items[:80])

def _pylab_read_workspace_files():
    result = {}
    allowed_ext = (".py", ".txt", ".json", ".csv", ".md")
    try:
        for entry in sorted(os.listdir(_PYLAB_WORKSPACE)):
            full = os.path.join(_PYLAB_WORKSPACE, entry)
            if not os.path.isfile(full):
                continue
            if not entry.lower().endswith(allowed_ext):
                continue
            if os.path.getsize(full) > 262144:
                continue
            try:
                with open(full, "r", encoding="utf-8") as f:
                    result[entry] = f.read()
            except Exception:
                pass
    except Exception:
        pass
    return json.dumps(result)

async def _pylab_run_file(entry_file, filenames_json):
    global _pylab_user_ns
    filenames = json.loads(filenames_json)
    _pylab_clear_local_modules(filenames)
    os.chdir(_PYLAB_WORKSPACE)
    if _PYLAB_WORKSPACE not in sys.path:
        sys.path.insert(0, _PYLAB_WORKSPACE)

    full_path = os.path.join(_PYLAB_WORKSPACE, entry_file)
    with open(full_path, "r", encoding="utf-8") as f:
        source = f.read()

    _pylab_user_ns = {
        "__name__": "__main__",
        "__file__": full_path,
        "__builtins__": builtins,
        "_pylab_async_input": _pylab_async_input,
    }

    _pylab_patch_matplotlib()

    try:
        code_obj = _pylab_compile_async_input(source, entry_file)
        res = eval(code_obj, _pylab_user_ns)
        if inspect.iscoroutine(res):
            await res
        if "matplotlib.pyplot" in sys.modules:
            _pylab_patch_matplotlib()
            import matplotlib.pyplot as plt
            if hasattr(plt, "_pylab_capture_open_figures"):
                plt._pylab_capture_open_figures()
        return json.dumps({"ok": True})
    except SystemExit as exc:
        if exc.code not in (None, 0):
            sys.stderr.write(f"SystemExit: {exc.code}\\n")
        return json.dumps({"ok": True})
    except BaseException:
        tb_text = traceback.format_exc()
        lines = tb_text.splitlines(True)
        filtered = []
        skip_next = False
        for line in lines:
            if 'File "<exec>"' in line or '_pylab_run_file' in line or '_pylab_compile_async_input' in line:
                skip_next = True
                continue
            if skip_next and line.startswith("    "):
                skip_next = False
                continue
            skip_next = False
            filtered.append(line)
        err_out = "".join(filtered) if len(filtered) > 1 else tb_text
        sys.stderr.write(err_out)
        return json.dumps({"ok": False, "traceback": err_out})

def _pylab_eval_repl(code):
    _pylab_patch_matplotlib()
    try:
        try:
            compiled = compile(code, "<repl>", "eval")
            res = eval(compiled, _pylab_user_ns)
            if res is not None:
                sys.stdout.write(repr(res) + "\\n")
        except SyntaxError:
            compiled = compile(code, "<repl>", "exec")
            exec(compiled, _pylab_user_ns)
        if "matplotlib.pyplot" in sys.modules:
            import matplotlib.pyplot as plt
            if hasattr(plt, "_pylab_capture_open_figures"):
                plt._pylab_capture_open_figures()
        return json.dumps({"ok": True})
    except BaseException:
        tb_text = traceback.format_exc()
        sys.stderr.write(tb_text)
        return json.dumps({"ok": False})
`;

async function initPyodide() {
  let lastErr = null;
  for (const baseUrl of PYODIDE_URLS) {
    try {
      importScripts(`${baseUrl}pyodide.js`);
      pyodide = await loadPyodide({ indexURL: baseUrl });
      break;
    } catch (err) {
      lastErr = err;
    }
  }
  if (!pyodide) {
    throw lastErr || new Error('Pyodide yüklenemedi');
  }

  pyodide.runPython(BOOTSTRAP_PYTHON);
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
    // Already exists
  }

  try {
    const existing = FS.readdir(root).filter((n) => n !== '.' && n !== '..');
    for (const name of existing) {
      if (!(name in files)) {
        const full = `${root}/${name}`;
        try {
          const stat = FS.stat(full);
          if (FS.isFile(stat.mode)) FS.unlink(full);
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // ignore
  }

  for (const [name, content] of Object.entries(files)) {
    const safeName = name.replace(/^\/+/, '');
    const parts = safeName.split('/');
    let dir = root;
    for (let i = 0; i < parts.length - 1; i++) {
      dir += '/' + parts[i];
      try {
        FS.mkdir(dir);
      } catch {
        // exists
      }
    }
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
    // Unknown/local imports are ignored cleanly
  }
}

async function handleRun(msg) {
  if (!pyodide) {
    self.postMessage({ type: 'stderr', text: 'Python motoru henüz hazır değil.\n' });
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
    const varsJson = pyodide.runPython('_pylab_inspect_vars()');
    const fsJson = pyodide.runPython('_pylab_read_workspace_files()');

    self.postMessage({ type: 'variables', items: JSON.parse(varsJson) });
    self.postMessage({ type: 'fs_sync', files: JSON.parse(fsJson) });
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

async function handleRepl(msg) {
  if (!pyodide) return;
  try {
    await pyodide.loadPackagesFromImports(msg.code).catch(() => {});
    const evalFn = pyodide.globals.get('_pylab_eval_repl');
    evalFn(msg.code);
    evalFn.destroy();
    flushOutput();

    const varsJson = pyodide.runPython('_pylab_inspect_vars()');
    const fsJson = pyodide.runPython('_pylab_read_workspace_files()');
    self.postMessage({ type: 'variables', items: JSON.parse(varsJson) });
    self.postMessage({ type: 'fs_sync', files: JSON.parse(fsJson) });
    self.postMessage({ type: 'repl_done' });
  } catch (err) {
    flushOutput();
    self.postMessage({ type: 'stderr', text: `${err?.message || err}\n` });
    self.postMessage({ type: 'repl_done' });
  }
}

async function handleInstallPackage(msg) {
  const pkgName = (msg.packageName || '').trim();
  if (!pyodide || !pkgName) {
    self.postMessage({ type: 'pkg_result', packageName: pkgName, ok: false, error: 'Motor hazır değil' });
    return;
  }
  try {
    self.postMessage({ type: 'pkg_progress', text: `micropip hazırlanıyor ve "${pkgName}" kuruluyor…` });
    await pyodide.loadPackage('micropip');
    const micropip = pyodide.pyimport('micropip');
    await micropip.install(pkgName);
    micropip.destroy();
    pyodide.runPython('_pylab_patch_matplotlib()');
    self.postMessage({ type: 'pkg_result', packageName: pkgName, ok: true });
  } catch (err) {
    self.postMessage({
      type: 'pkg_result',
      packageName: pkgName,
      ok: false,
      error: err?.message || String(err)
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
    if (msg.signalBuffer && msg.dataBuffer) {
      signalView = new Int32Array(msg.signalBuffer);
      dataLenView = new Int32Array(msg.dataBuffer, 0, 1);
      dataBytes = new Uint8Array(msg.dataBuffer);
    }
    try {
      await initPyodide();
    } catch (err) {
      self.postMessage({ type: 'error', message: err?.message || String(err) });
    }
  } else if (msg.type === 'run') {
    await handleRun(msg);
  } else if (msg.type === 'repl') {
    await handleRepl(msg);
  } else if (msg.type === 'install_pkg') {
    await handleInstallPackage(msg);
  }
};
