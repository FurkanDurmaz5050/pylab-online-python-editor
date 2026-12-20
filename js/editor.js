// Code editor controller: Monaco Editor (CDN) with automatic offline fallback editor

const MONACO_VERSION = '0.52.2';
const MONACO_BASE = `https://cdn.jsdelivr.net/npm/monaco-editor@${MONACO_VERSION}/min`;

function detectLanguage(filename) {
  const ext = filename.split('.').pop().toLowerCase();
  const map = {
    py: 'python',
    json: 'json',
    md: 'markdown',
    txt: 'plaintext',
    csv: 'plaintext',
    js: 'javascript',
    html: 'html',
    css: 'css',
  };
  return map[ext] || 'plaintext';
}

function loadMonacoScript(timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    if (window.monaco && window.monaco.editor) {
      resolve(window.monaco);
      return;
    }

    // Configure blob worker proxy so Monaco works seamlessly under COOP/COEP
    if (!window.MonacoEnvironment) {
      const workerCode = `
        self.MonacoEnvironment = { baseUrl: '${MONACO_BASE}/' };
        importScripts('${MONACO_BASE}/vs/base/worker/workerMain.js');
      `;
      const blob = new Blob([workerCode], { type: 'application/javascript' });
      const blobUrl = URL.createObjectURL(blob);
      window.MonacoEnvironment = {
        getWorkerUrl: () => blobUrl
      };
    }

    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('Monaco loader timed out'));
      }
    }, timeoutMs);

    const script = document.createElement('script');
    script.src = `${MONACO_BASE}/vs/loader.js`;
    script.crossOrigin = 'anonymous';
    script.onload = () => {
      try {
        window.require.config({ paths: { vs: `${MONACO_BASE}/vs` } });
        window.require(
          ['vs/editor/editor.main'],
          () => {
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              resolve(window.monaco);
            }
          },
          (err) => {
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              reject(err);
            }
          }
        );
      } catch (err) {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(err);
        }
      }
    };
    script.onerror = (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    };
    document.head.appendChild(script);
  });
}

const PYTHON_BUILTINS = [
  'abs', 'all', 'any', 'bin', 'bool', 'bytes', 'callable', 'chr', 'dict', 'dir',
  'divmod', 'enumerate', 'eval', 'filter', 'float', 'format', 'frozenset', 'getattr',
  'globals', 'hasattr', 'hash', 'help', 'hex', 'id', 'input', 'int', 'isinstance',
  'issubclass', 'iter', 'len', 'list', 'locals', 'map', 'max', 'min', 'next', 'object',
  'oct', 'open', 'ord', 'pow', 'print', 'property', 'range', 'repr', 'reversed', 'round',
  'set', 'setattr', 'slice', 'sorted', 'staticmethod', 'str', 'sum', 'super', 'tuple',
  'type', 'vars', 'zip'
];

const PYTHON_KEYWORDS = [
  'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def', 'del',
  'elif', 'else', 'except', 'False', 'finally', 'for', 'from', 'global', 'if', 'import',
  'in', 'is', 'lambda', 'None', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return',
  'True', 'try', 'while', 'with', 'yield', 'match', 'case'
];

const PYTHON_SNIPPETS = [
  {
    label: 'def',
    detail: 'Fonksiyon tanımı',
    insertText: 'def ${1:fonksiyon_adi}(${2:parametre}):\n    ${3:pass}'
  },
  {
    label: 'class',
    detail: 'Sınıf tanımı',
    insertText: 'class ${1:SinifAdi}:\n    def __init__(self, ${2:param}):\n        self.${2:param} = ${2:param}'
  },
  {
    label: 'ifmain',
    detail: 'Ana giriş bloğu',
    insertText: 'if __name__ == "__main__":\n    ${1:main()}'
  },
  {
    label: 'fori',
    detail: 'range döngüsü',
    insertText: 'for ${1:i} in range(${2:10}):\n    ${3:print(i)}'
  },
  {
    label: 'withopen',
    detail: 'Dosya açma bloğu',
    insertText: 'with open("${1:dosya.txt}", "${2:r}", encoding="utf-8") as f:\n    ${3:icerik = f.read()}'
  },
  {
    label: 'pltplot',
    detail: 'Matplotlib grafik şablonu',
    insertText: 'import matplotlib.pyplot as plt\n\nplt.figure(figsize=(7, 4))\nplt.plot(${1:x}, ${2:y})\nplt.title("${3:Başlık}")\nplt.grid(True)\nplt.show()'
  },
  {
    label: 'tryexcept',
    detail: 'Hata yakalama bloğu',
    insertText: 'try:\n    ${1:pass}\nexcept ${2:Exception} as e:\n    print(f"Hata: {e}")'
  }
];

function defineCustomThemes(monaco) {
  monaco.editor.defineTheme('pylab-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '627292', fontStyle: 'italic' },
      { token: 'keyword', foreground: 'c084fc', fontStyle: 'bold' },
      { token: 'string', foreground: '86efac' },
      { token: 'number', foreground: 'fbbf24' },
      { token: 'type', foreground: '38bdf8' },
      { token: 'identifier', foreground: 'e2e8f0' },
      { token: 'delimiter', foreground: '94a3b8' },
    ],
    colors: {
      'editor.background': '#0e131d',
      'editor.foreground': '#e6edf7',
      'editorLineNumber.foreground': '#475569',
      'editorLineNumber.activeForeground': '#94a3b8',
      'editor.lineHighlightBackground': '#151c2c',
      'editor.selectionBackground': '#2563eb44',
      'editorCursor.foreground': '#38bdf8',
      'editorIndentGuide.background': '#1e2636',
      'editorIndentGuide.activeBackground': '#334155',
      'editorGutter.background': '#0e131d',
      'editorWidget.background': '#131926',
      'editorWidget.border': '#293448',
    }
  });

  monaco.editor.defineTheme('pylab-light', {
    base: 'vs',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '94a3b8', fontStyle: 'italic' },
      { token: 'keyword', foreground: '7c3aed', fontStyle: 'bold' },
      { token: 'string', foreground: '15803d' },
      { token: 'number', foreground: 'b45309' },
      { token: 'type', foreground: '0284c7' },
    ],
    colors: {
      'editor.background': '#ffffff',
      'editor.foreground': '#0f172a',
      'editorLineNumber.foreground': '#94a3b8',
      'editorLineNumber.activeForeground': '#334155',
      'editor.lineHighlightBackground': '#f8fafc',
      'editor.selectionBackground': '#3b82f62b',
      'editorCursor.foreground': '#2563eb',
      'editorIndentGuide.background': '#e2e8f0',
    }
  });
}

function registerPythonCompletions(monaco, getFiles) {
  monaco.languages.registerCompletionItemProvider('python', {
    provideCompletionItems(model, position) {
      const word = model.getWordUntilPosition(position);
      const range = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn
      };

      const suggestions = [];

      for (const snip of PYTHON_SNIPPETS) {
        suggestions.push({
          label: snip.label,
          kind: monaco.languages.CompletionItemKind.Snippet,
          insertText: snip.insertText,
          insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          detail: snip.detail,
          range
        });
      }

      for (const kw of PYTHON_KEYWORDS) {
        suggestions.push({
          label: kw,
          kind: monaco.languages.CompletionItemKind.Keyword,
          insertText: kw,
          range
        });
      }

      for (const fn of PYTHON_BUILTINS) {
        suggestions.push({
          label: fn,
          kind: monaco.languages.CompletionItemKind.Function,
          insertText: `${fn}($0)`,
          insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          detail: 'Python built-in',
          range
        });
      }

      // Extract user-defined functions, classes, and variables from workspace files
      const seen = new Set([...PYTHON_BUILTINS, ...PYTHON_KEYWORDS]);
      const files = getFiles ? getFiles() : {};
      for (const [fname, content] of Object.entries(files)) {
        if (!fname.endsWith('.py')) continue;
        const defRe = /^(?:async\s+)?def\s+([a-zA-Z_]\w*)\s*\(([^)]*)\)/gm;
        let m;
        while ((m = defRe.exec(content))) {
          if (!seen.has(m[1])) {
            seen.add(m[1]);
            suggestions.push({
              label: m[1],
              kind: monaco.languages.CompletionItemKind.Function,
              insertText: `${m[1]}($0)`,
              insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
              detail: `${fname} — def ${m[1]}(${m[2]})`,
              range
            });
          }
        }
        const classRe = /^class\s+([a-zA-Z_]\w*)/gm;
        while ((m = classRe.exec(content))) {
          if (!seen.has(m[1])) {
            seen.add(m[1]);
            suggestions.push({
              label: m[1],
              kind: monaco.languages.CompletionItemKind.Class,
              insertText: m[1],
              detail: `${fname} — class`,
              range
            });
          }
        }
      }

      return { suggestions };
    }
  });
}

// Offline Fallback Editor (pure DOM with line numbers, Tab indent, Ctrl+Enter)
function createFallbackEditor(host, options) {
  host.innerHTML = '';
  const wrapper = document.createElement('div');
  wrapper.className = 'fallback-editor';
  wrapper.style.fontSize = `${options.fontSize}px`;

  const gutter = document.createElement('div');
  gutter.className = 'fallback-gutter';

  const textarea = document.createElement('textarea');
  textarea.className = 'fallback-textarea';
  textarea.spellcheck = false;
  textarea.autocomplete = 'off';
  textarea.autocapitalize = 'off';

  wrapper.append(gutter, textarea);
  host.appendChild(wrapper);

  let currentFile = null;
  const buffers = new Map();

  function updateGutter() {
    const lines = textarea.value.split('\n').length;
    let html = '';
    for (let i = 1; i <= lines; i++) html += `${i}\n`;
    gutter.textContent = html;
  }

  function emitCursor() {
    const before = textarea.value.slice(0, textarea.selectionStart);
    const parts = before.split('\n');
    options.onCursorChange?.(parts.length, parts[parts.length - 1].length + 1);
  }

  textarea.addEventListener('input', () => {
    if (currentFile) {
      buffers.set(currentFile, textarea.value);
      options.onChange?.(currentFile, textarea.value);
    }
    updateGutter();
    emitCursor();
  });

  textarea.addEventListener('scroll', () => {
    gutter.scrollTop = textarea.scrollTop;
  });

  textarea.addEventListener('keyup', emitCursor);
  textarea.addEventListener('click', emitCursor);

  textarea.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      options.onRunShortcut?.();
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      textarea.value = textarea.value.slice(0, start) + '    ' + textarea.value.slice(end);
      textarea.selectionStart = textarea.selectionEnd = start + 4;
      textarea.dispatchEvent(new Event('input'));
    }
  });

  return {
    isFallback: true,
    syncFiles(files, activeFile) {
      buffers.clear();
      for (const [k, v] of Object.entries(files)) buffers.set(k, v);
      this.openFile(activeFile, files[activeFile] ?? '');
    },
    openFile(name, content) {
      currentFile = name;
      if (!buffers.has(name)) buffers.set(name, content ?? '');
      textarea.value = buffers.get(name);
      updateGutter();
      emitCursor();
    },
    setFileContent(name, content) {
      buffers.set(name, content);
      if (currentFile === name && textarea.value !== content) {
        textarea.value = content;
        updateGutter();
      }
    },
    deleteFile(name) {
      buffers.delete(name);
    },
    renameFile(oldName, newName) {
      const val = buffers.get(oldName) ?? '';
      buffers.delete(oldName);
      buffers.set(newName, val);
      if (currentFile === oldName) currentFile = newName;
    },
    setTheme() {},
    setFontSize(size) {
      wrapper.style.fontSize = `${size}px`;
    },
    setWordWrap(wrap) {
      textarea.style.whiteSpace = wrap ? 'pre-wrap' : 'pre';
    },
    setErrors() {},
    clearErrors() {},
    revealLine(line) {
      const lines = textarea.value.split('\n');
      let pos = 0;
      for (let i = 0; i < Math.min(line - 1, lines.length); i++) pos += lines[i].length + 1;
      textarea.focus();
      textarea.setSelectionRange(pos, pos + (lines[line - 1]?.length || 0));
    },
    layout() {},
    focus() {
      textarea.focus();
    }
  };
}

export async function createCodeEditor(host, options) {
  try {
    const monaco = await loadMonacoScript(10000);
    defineCustomThemes(monaco);
    registerPythonCompletions(monaco, options.getFiles);

    host.innerHTML = '';
    const editor = monaco.editor.create(host, {
      value: '',
      language: 'python',
      theme: options.theme === 'light' ? 'pylab-light' : 'pylab-dark',
      fontSize: options.fontSize || 14,
      fontFamily: "'JetBrains Mono', 'SF Mono', 'Fira Code', ui-monospace, Menlo, Consolas, monospace",
      fontLigatures: true,
      lineHeight: 22,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      automaticLayout: true,
      tabSize: 4,
      insertSpaces: true,
      wordWrap: options.wordWrap ? 'on' : 'off',
      padding: { top: 12, bottom: 12 },
      smoothScrolling: true,
      cursorBlinking: 'smooth',
      cursorSmoothCaretAnimation: 'on',
      renderWhitespace: 'selection',
      bracketPairColorization: { enabled: true },
      guides: { indentation: true, bracketPairs: true },
      glyphMargin: true,
      roundedSelection: true,
      overviewRulerBorder: false,
      unicodeHighlight: {
        ambiguousCharacters: false,
        invisibleCharacters: true,
        nonBasicASCII: false,
      },
    });

    const models = new Map();
    const viewStates = new Map();
    let currentFile = null;
    let errorDecorations = [];
    let suppressChange = false;

    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
      options.onRunShortcut?.();
    });

    editor.onDidChangeModelContent(() => {
      if (suppressChange || !currentFile) return;
      const model = editor.getModel();
      if (!model) return;
      options.onChange?.(currentFile, model.getValue());
      // Clear error line highlights when the user edits
      if (errorDecorations.length) {
        errorDecorations = editor.deltaDecorations(errorDecorations, []);
        monaco.editor.setModelMarkers(model, 'pylab', []);
      }
    });

    editor.onDidChangeCursorPosition((e) => {
      options.onCursorChange?.(e.position.lineNumber, e.position.column);
    });

    function getOrCreateModel(name, content = '') {
      if (models.has(name)) return models.get(name);
      const uri = monaco.Uri.parse(`file:///workspace/${encodeURIComponent(name)}`);
      let model = monaco.editor.getModel(uri);
      if (!model) {
        model = monaco.editor.createModel(content, detectLanguage(name), uri);
      } else {
        model.setValue(content);
      }
      models.set(name, model);
      return model;
    }

    return {
      isFallback: false,
      syncFiles(files, activeFile) {
        // Dispose removed models
        for (const [name, model] of models.entries()) {
          if (!(name in files)) {
            if (editor.getModel() === model) editor.setModel(null);
            model.dispose();
            models.delete(name);
            viewStates.delete(name);
          }
        }
        suppressChange = true;
        try {
          for (const [name, content] of Object.entries(files)) {
            const model = getOrCreateModel(name, content);
            if (model.getValue() !== content) model.setValue(content);
          }
        } finally {
          suppressChange = false;
        }
        this.openFile(activeFile, files[activeFile] ?? '');
      },
      openFile(name, content = '') {
        if (currentFile && currentFile !== name) {
          viewStates.set(currentFile, editor.saveViewState());
        }
        const model = getOrCreateModel(name, content);
        currentFile = name;
        editor.setModel(model);
        const saved = viewStates.get(name);
        if (saved) editor.restoreViewState(saved);
        const pos = editor.getPosition();
        if (pos) options.onCursorChange?.(pos.lineNumber, pos.column);
        editor.focus();
      },
      setFileContent(name, content) {
        suppressChange = true;
        try {
          const model = getOrCreateModel(name, content);
          if (model.getValue() !== content) model.setValue(content);
        } finally {
          suppressChange = false;
        }
      },
      deleteFile(name) {
        const model = models.get(name);
        if (model) {
          if (editor.getModel() === model) editor.setModel(null);
          model.dispose();
          models.delete(name);
          viewStates.delete(name);
        }
        if (currentFile === name) currentFile = null;
      },
      renameFile(oldName, newName) {
        const oldModel = models.get(oldName);
        const content = oldModel ? oldModel.getValue() : '';
        const vs = viewStates.get(oldName);
        this.deleteFile(oldName);
        getOrCreateModel(newName, content);
        if (vs) viewStates.set(newName, vs);
        if (currentFile === oldName || !currentFile) {
          this.openFile(newName, content);
        }
      },
      setTheme(theme) {
        monaco.editor.setTheme(theme === 'light' ? 'pylab-light' : 'pylab-dark');
      },
      setFontSize(size) {
        editor.updateOptions({ fontSize: size, lineHeight: Math.round(size * 1.55) });
      },
      setWordWrap(wrap) {
        editor.updateOptions({ wordWrap: wrap ? 'on' : 'off' });
      },
      setErrors(fileName, errors) {
        const model = models.get(fileName);
        if (!model) return;
        const markers = errors.map((err) => {
          const line = Math.max(1, Math.min(err.line || 1, model.getLineCount()));
          return {
            severity: monaco.MarkerSeverity.Error,
            message: err.message || 'Python Error',
            startLineNumber: line,
            startColumn: err.col || 1,
            endLineNumber: line,
            endColumn: model.getLineMaxColumn(line)
          };
        });
        monaco.editor.setModelMarkers(model, 'pylab', markers);
        if (currentFile === fileName) {
          errorDecorations = editor.deltaDecorations(
            errorDecorations,
            markers.map((m) => ({
              range: new monaco.Range(m.startLineNumber, 1, m.startLineNumber, 1),
              options: {
                isWholeLine: true,
                className: 'pylab-error-line',
                glyphMarginClassName: 'pylab-error-glyph'
              }
            }))
          );
        }
      },
      clearErrors() {
        for (const model of models.values()) {
          monaco.editor.setModelMarkers(model, 'pylab', []);
        }
        errorDecorations = editor.deltaDecorations(errorDecorations, []);
      },
      revealLine(line, col = 1) {
        const model = editor.getModel();
        if (!model) return;
        const safeLine = Math.max(1, Math.min(line, model.getLineCount()));
        editor.revealLineInCenter(safeLine);
        editor.setPosition({ lineNumber: safeLine, column: col });
        editor.focus();
      },
      layout() {
        editor.layout();
      },
      focus() {
        editor.focus();
      }
    };
  } catch (err) {
    console.warn('Monaco CDN unavailable, using fallback editor:', err);
    options.onFallback?.();
    return createFallbackEditor(host, options);
  }
}
