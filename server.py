#!/usr/bin/env python3
"""
PyLab Studio — Local development & optional local Python 3 execution server.

Features:
- Serves static files with Cross-Origin-Opener-Policy & Cross-Origin-Embedder-Policy
  headers so Pyodide's Web Worker can use SharedArrayBuffer for live interactive input().
- Provides a localhost-only optional Python 3 runner API (/api/health, /api/run, /api/stdin,
  /api/stop, /api/repl) for zero-latency local execution & offline fallback.
"""

from __future__ import annotations

import base64
import json
import mimetypes
import os
import queue
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import uuid
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent
HOST = os.environ.get("PYLAB_HOST", "127.0.0.1")
PORT = int(os.environ.get("PYLAB_PORT", "8765"))

# Active local execution sessions
SESSIONS_LOCK = threading.Lock()
SESSIONS: dict[str, dict] = {}
LAST_WORKSPACE_DIR: Path | None = None

LOCAL_HARNESS = r'''
import base64
import builtins
import io
import json
import os
import sys
import traceback
import types

MARKER = "__PYLAB_EVENT__:"
ENTRY_FILE = sys.argv[1]
WORK_DIR = os.getcwd()
if WORK_DIR not in sys.path:
    sys.path.insert(0, WORK_DIR)

_orig_stdout = sys.stdout
_orig_stderr = sys.stderr

def _emit(event_dict):
    _orig_stdout.write("\n" + MARKER + json.dumps(event_dict, ensure_ascii=False) + "\n")
    _orig_stdout.flush()

def _pylab_input(prompt=""):
    if prompt:
        sys.stdout.write(str(prompt))
        sys.stdout.flush()
    _emit({"type": "stdin_request", "prompt": str(prompt)})
    line = sys.stdin.readline()
    if line == "":
        raise EOFError("Girdi sonlandırıldı")
    return line.rstrip("\r\n")

builtins.input = _pylab_input

# Patch matplotlib if installed so plt.show() emits inline PNGs
try:
    import matplotlib
    matplotlib.use("Agg", force=True)
    import matplotlib.pyplot as plt

    def _capture_figs():
        for num in plt.get_fignums():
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
            _emit({"type": "plot", "dataUrl": "data:image/png;base64," + b64, "title": title})
        if plt.get_fignums():
            plt.close("all")

    plt.show = lambda *a, **kw: _capture_figs()
except Exception:
    _capture_figs = None

user_ns = {
    "__name__": "__main__",
    "__file__": os.path.join(WORK_DIR, ENTRY_FILE),
    "__builtins__": builtins,
}

ok = True
try:
    with open(ENTRY_FILE, "r", encoding="utf-8") as f:
        src = f.read()
    exec(compile(src, ENTRY_FILE, "exec"), user_ns)
    if _capture_figs is not None:
        _capture_figs()
except SystemExit as exc:
    if exc.code not in (None, 0):
        sys.stderr.write(f"SystemExit: {exc.code}\n")
except BaseException:
    ok = False
    tb = traceback.format_exc()
    sys.stderr.write(tb)
    sys.stderr.flush()

# Collect variables
items = []
for k, v in user_ns.items():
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
_emit({"type": "variables", "items": items[:80]})

# Sync created/updated workspace files
fs_files = {}
allowed_ext = (".py", ".txt", ".json", ".csv", ".md")
for entry in sorted(os.listdir(WORK_DIR)):
    if entry.startswith("__pylab_"):
        continue
    full = os.path.join(WORK_DIR, entry)
    if os.path.isfile(full) and entry.lower().endswith(allowed_ext) and os.path.getsize(full) <= 262144:
        try:
            with open(full, "r", encoding="utf-8") as f:
                fs_files[entry] = f.read()
        except Exception:
            pass
_emit({"type": "fs_sync", "files": fs_files})
_emit({"type": "done", "ok": ok})
'''

REPL_NS: dict = {}


class PyLabHandler(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT_DIR), **kwargs)

    def end_headers(self):
        # Enable SharedArrayBuffer for synchronous input() in Pyodide Web Worker
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "credentialless")
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, format, *args):
        # Keep console output concise
        pass

    def _read_json(self) -> dict:
        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length) if length > 0 else b"{}"
        return json.loads(raw.decode("utf-8"))

    def _send_json(self, data: dict, status: int = 200):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path.split("?")[0] == "/api/health":
            ver = f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}"
            self._send_json({"ok": True, "pythonVersion": ver})
            return
        super().do_GET()

    def do_POST(self):
        path = self.path.split("?")[0]
        if path == "/api/run":
            self._handle_run()
        elif path == "/api/stdin":
            self._handle_stdin()
        elif path == "/api/stop":
            self._handle_stop()
        elif path == "/api/repl":
            self._handle_repl()
        else:
            self.send_error(HTTPStatus.NOT_FOUND)

    def _handle_run(self):
        try:
            payload = self._read_json()
        except Exception:
            self._send_json({"error": "Invalid JSON"}, status=400)
            return

        files = payload.get("files") or {}
        entry_file = payload.get("entryFile") or "main.py"
        if not isinstance(files, dict) or entry_file not in files:
            self._send_json({"error": "Entry file missing"}, status=400)
            return

        run_id = uuid.uuid4().hex
        work_dir = Path(tempfile.mkdtemp(prefix="pylab_run_"))

        try:
            for name, content in files.items():
                safe = Path(name).name
                if not safe:
                    continue
                (work_dir / safe).write_text(str(content), encoding="utf-8")

            harness_path = work_dir / "__pylab_harness__.py"
            harness_path.write_text(LOCAL_HARNESS, encoding="utf-8")

            env = os.environ.copy()
            env["PYTHONUNBUFFERED"] = "1"
            env["PYTHONIOENCODING"] = "utf-8"

            proc = subprocess.Popen(
                [sys.executable, "-u", str(harness_path), Path(entry_file).name],
                cwd=str(work_dir),
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                encoding="utf-8",
                errors="replace",
                bufsize=1,
                env=env,
                start_new_session=True,
            )

            ev_queue: queue.Queue = queue.Queue()
            with SESSIONS_LOCK:
                SESSIONS[run_id] = {"proc": proc, "work_dir": work_dir}

            def read_stdout():
                marker = "__PYLAB_EVENT__:"
                try:
                    for line in iter(proc.stdout.readline, ""):
                        stripped = line.strip()
                        if stripped.startswith(marker):
                            try:
                                ev_queue.put(json.loads(stripped[len(marker):]))
                                continue
                            except Exception:
                                pass
                        ev_queue.put({"type": "stdout", "text": line})
                finally:
                    ev_queue.put({"type": "_eof_stdout"})

            def read_stderr():
                try:
                    for line in iter(proc.stderr.readline, ""):
                        ev_queue.put({"type": "stderr", "text": line})
                finally:
                    ev_queue.put({"type": "_eof_stderr"})

            t_out = threading.Thread(target=read_stdout, daemon=True)
            t_err = threading.Thread(target=read_stderr, daemon=True)
            t_out.start()
            t_err.start()

            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "text/event-stream; charset=utf-8")
            self.send_header("Connection", "close")
            self.end_headers()

            def write_sse(obj: dict):
                data = f"data: {json.dumps(obj, ensure_ascii=False)}\n\n".encode("utf-8")
                self.wfile.write(data)
                self.wfile.flush()

            write_sse({"type": "session", "runId": run_id})

            eof_count = 0
            saw_done = False
            while eof_count < 2:
                try:
                    ev = ev_queue.get(timeout=0.5)
                except queue.Empty:
                    if proc.poll() is not None and not t_out.is_alive() and not t_err.is_alive():
                        break
                    continue

                if ev["type"] in ("_eof_stdout", "_eof_stderr"):
                    eof_count += 1
                    continue
                if ev["type"] == "done":
                    saw_done = True
                try:
                    write_sse(ev)
                except (BrokenPipeError, ConnectionResetError):
                    break

            proc.wait(timeout=2)
            if not saw_done:
                try:
                    write_sse({"type": "done", "ok": proc.returncode == 0})
                except Exception:
                    pass
        finally:
            with SESSIONS_LOCK:
                sess = SESSIONS.pop(run_id, None)
            if sess:
                try:
                    if sess["proc"].poll() is None:
                        os.killpg(os.getpgid(sess["proc"].pid), signal.SIGKILL)
                except Exception:
                    pass
            shutil.rmtree(work_dir, ignore_errors=True)

    def _handle_stdin(self):
        try:
            payload = self._read_json()
            run_id = payload.get("runId")
            text = str(payload.get("text", ""))
        except Exception:
            self._send_json({"ok": False}, status=400)
            return

        with SESSIONS_LOCK:
            sess = SESSIONS.get(run_id)
        if not sess or not sess["proc"].stdin:
            self._send_json({"ok": False, "error": "Session not found"}, status=404)
            return
        try:
            sess["proc"].stdin.write(text + "\n")
            sess["proc"].stdin.flush()
            self._send_json({"ok": True})
        except Exception as exc:
            self._send_json({"ok": False, "error": str(exc)}, status=500)

    def _handle_stop(self):
        try:
            payload = self._read_json()
            run_id = payload.get("runId")
        except Exception:
            self._send_json({"ok": False}, status=400)
            return

        with SESSIONS_LOCK:
            sess = SESSIONS.get(run_id)
        if sess:
            try:
                os.killpg(os.getpgid(sess["proc"].pid), signal.SIGKILL)
            except Exception:
                try:
                    sess["proc"].kill()
                except Exception:
                    pass
        self._send_json({"ok": True})

    def _handle_repl(self):
        import contextlib
        import io as _io
        import traceback as _tb
        import types as _types

        try:
            payload = self._read_json()
            code = str(payload.get("code", ""))
        except Exception:
            self._send_json({"stderr": "Geçersiz istek\n"}, status=400)
            return

        out_buf = _io.StringIO()
        err_buf = _io.StringIO()
        with contextlib.redirect_stdout(out_buf), contextlib.redirect_stderr(err_buf):
            try:
                try:
                    val = eval(compile(code, "<repl>", "eval"), REPL_NS)
                    if val is not None:
                        print(repr(val))
                except SyntaxError:
                    exec(compile(code, "<repl>", "exec"), REPL_NS)
            except BaseException:
                err_buf.write(_tb.format_exc())

        items = []
        for k, v in REPL_NS.items():
            if k.startswith("_") or isinstance(v, _types.ModuleType):
                continue
            val_s = repr(v)
            if len(val_s) > 180:
                val_s = val_s[:177] + "..."
            items.append({"name": k, "type": type(v).__name__, "value": val_s})
        items.sort(key=lambda x: x["name"].lower())

        self._send_json({
            "stdout": out_buf.getvalue(),
            "stderr": err_buf.getvalue(),
            "variables": items[:80],
        })


def main():
    mimetypes.add_type("application/javascript", ".js")
    mimetypes.add_type("application/javascript", ".mjs")
    mimetypes.add_type("text/css", ".css")

    server = ThreadingHTTPServer((HOST, PORT), PyLabHandler)
    print(f"PyLab Studio hazır: http://{HOST}:{PORT}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nSunucu kapatılıyor…")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
