/* Shared Python runtime bootstrap (loaded via importScripts in Worker or <script> on Main Thread) */
globalThis.__PYLAB_BOOTSTRAP_PYTHON__ = `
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

# Always force non-interactive Agg backend so Matplotlib works without DOM canvas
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
`;
