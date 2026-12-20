// Hızlı, sıfır gecikmeli, telefon ve masaüstü uyumlu renkli Python kod editörü

const TOKEN_RE =
  /(#[^\n]*)|([fFrRbBuU]?(?:"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'))|\b(and|as|assert|async|await|break|class|continue|def|del|elif|else|except|False|finally|for|from|global|if|import|in|is|lambda|None|nonlocal|not|or|pass|raise|return|True|try|while|with|yield)\b|\b(print|input|range|len|int|str|float|list|dict|set|tuple|bool|sum|min|max|abs|round|sorted|enumerate|type)\b|\b(\d+(?:\.\d+)?)\b/g;

function escapeHtml(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function highlightPython(code) {
  let out = '';
  let lastIndex = 0;
  TOKEN_RE.lastIndex = 0;

  let m;
  while ((m = TOKEN_RE.exec(code)) !== null) {
    if (m.index > lastIndex) {
      out += escapeHtml(code.slice(lastIndex, m.index));
    }
    const raw = escapeHtml(m[0]);
    if (m[1]) {
      out += `<span class="tok-comment">${raw}</span>`;
    } else if (m[2]) {
      out += `<span class="tok-string">${raw}</span>`;
    } else if (m[3]) {
      out += `<span class="tok-keyword">${raw}</span>`;
    } else if (m[4]) {
      out += `<span class="tok-builtin">${raw}</span>`;
    } else if (m[5]) {
      out += `<span class="tok-number">${raw}</span>`;
    } else {
      out += raw;
    }
    lastIndex = TOKEN_RE.lastIndex;
  }

  if (lastIndex < code.length) {
    out += escapeHtml(code.slice(lastIndex));
  }

  // Son satır boşsa yüksekliğin textarea ile birebir eşleşmesi için boşluk ekle
  if (code.endsWith('\n') || code.length === 0) {
    out += ' ';
  }
  return out;
}

export function createSimpleEditor({ textarea, highlightEl, lineNumbersEl, onChange, onRunShortcut }) {
  function render() {
    const val = textarea.value;
    highlightEl.innerHTML = highlightPython(val);

    const lineCount = val.split('\n').length;
    let nums = '';
    for (let i = 1; i <= lineCount; i++) {
      nums += i === lineCount ? `${i}` : `${i}\n`;
    }
    lineNumbersEl.textContent = nums;
    syncScroll();
  }

  function syncScroll() {
    highlightEl.scrollTop = textarea.scrollTop;
    highlightEl.scrollLeft = textarea.scrollLeft;
    lineNumbersEl.scrollTop = textarea.scrollTop;
  }

  textarea.addEventListener('input', () => {
    render();
    onChange?.(textarea.value);
  });

  textarea.addEventListener('scroll', syncScroll, { passive: true });

  textarea.addEventListener('keydown', (e) => {
    // Ctrl+Enter veya Cmd+Enter ile çalıştır
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      onRunShortcut?.();
      return;
    }

    // Tab tuşu -> 4 boşluk ekle
    if (e.key === 'Tab') {
      e.preventDefault();
      insertAtCursor('    ', 4);
      return;
    }

    // Enter tuşunda otomatik girinti (satır ":" ile bitiyorsa +4 boşluk)
    if (e.key === 'Enter') {
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const val = textarea.value;
      const lineStart = val.lastIndexOf('\n', start - 1) + 1;
      const currentLine = val.slice(lineStart, start);
      const indentMatch = currentLine.match(/^\s*/);
      let indent = indentMatch ? indentMatch[0] : '';

      if (currentLine.trimEnd().endsWith(':')) {
        indent += '    ';
      }

      if (indent.length > 0) {
        e.preventDefault();
        const insert = '\n' + indent;
        textarea.value = val.slice(0, start) + insert + val.slice(end);
        const nextPos = start + insert.length;
        textarea.selectionStart = textarea.selectionEnd = nextPos;
        render();
        onChange?.(textarea.value);
      }
    }
  });

  function insertAtCursor(text, cursorOffset = text.length) {
    const start = textarea.selectionStart ?? textarea.value.length;
    const end = textarea.selectionEnd ?? textarea.value.length;
    const val = textarea.value;
    textarea.value = val.slice(0, start) + text + val.slice(end);
    const pos = start + cursorOffset;
    textarea.focus();
    textarea.selectionStart = textarea.selectionEnd = pos;
    render();
    onChange?.(textarea.value);
  }

  return {
    getValue() {
      return textarea.value;
    },
    setValue(code) {
      textarea.value = code;
      render();
    },
    insert(text, cursorOffset) {
      insertAtCursor(text, cursorOffset);
    },
    focus() {
      textarea.focus();
    }
  };
}
