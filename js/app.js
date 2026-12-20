import { EXAMPLES } from './examples.js?v=4';
import { createSimpleEditor } from './editor.js?v=4';
import { PythonRunner } from './runner.js?v=4';

const STORAGE_CODE_KEY = 'pylab_kids_code_v2';
const STORAGE_THEME_KEY = 'pylab_kids_theme_v2';

const $ = (id) => document.getElementById(id);

const els = {
  statusPill: $('status-pill'),
  statusText: $('status-text'),
  btnExamples: $('btn-examples'),
  btnTheme: $('btn-theme'),
  iconMoon: $('icon-moon'),
  iconSun: $('icon-sun'),

  tabCode: $('tab-code'),
  tabOutput: $('tab-output'),
  outputDot: $('output-dot'),
  stage: $('stage'),

  btnClearCode: $('btn-clear-code'),
  helperBar: $('helper-bar'),
  codeInput: $('code-input'),
  codeHighlight: $('code-highlight'),
  lineNumbers: $('line-numbers'),
  btnRun: $('btn-run'),
  runBtnLabel: $('run-btn-label'),
  btnStop: $('btn-stop'),

  btnBackCode: $('btn-back-code'),
  btnStopOutput: $('btn-stop-output'),
  btnClearOutput: $('btn-clear-output'),
  outputBody: $('output-body'),
  emptyOutput: $('empty-output'),
  outputStream: $('output-stream'),
  outputPlots: $('output-plots'),
  errorTip: $('error-tip'),

  stdinForm: $('stdin-form'),
  stdinPromptLabel: $('stdin-prompt-label'),
  stdinInput: $('stdin-input'),

  examplesModal: $('examples-modal'),
  btnCloseExamples: $('btn-close-examples'),
  examplesList: $('examples-list'),
};

let editor = null;
let runner = null;
let saveTimer = null;

function isMobileView() {
  return window.innerWidth <= 820;
}

function setMobileView(view) {
  els.stage.dataset.view = view;
  els.tabCode.classList.toggle('active', view === 'code');
  els.tabOutput.classList.toggle('active', view === 'output');
  if (view === 'output') {
    els.outputDot.classList.add('hidden');
  }
}

function setTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  const isDark = theme === 'dark';
  els.iconMoon.classList.toggle('hidden', isDark);
  els.iconSun.classList.toggle('hidden', !isDark);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', isDark ? '#0d121d' : '#f3f6fb');
  try {
    localStorage.setItem(STORAGE_THEME_KEY, theme);
  } catch {
    // ignore
  }
}

function updateStatus(status) {
  els.statusPill.className = `status-pill ${status}`;
  if (status === 'loading') {
    els.statusText.textContent = 'Hazırlanıyor…';
    els.btnRun.disabled = true;
    els.btnRun.classList.remove('hidden');
    els.btnStop.classList.add('hidden');
    els.btnStopOutput.classList.add('hidden');
    els.runBtnLabel.textContent = 'Hazırlanıyor…';
  } else if (status === 'ready') {
    els.statusText.textContent = 'Hazır';
    els.btnRun.disabled = false;
    els.btnRun.classList.remove('hidden');
    els.btnStop.classList.add('hidden');
    els.btnStopOutput.classList.add('hidden');
    els.runBtnLabel.textContent = 'Çalıştır';
  } else if (status === 'running') {
    els.statusText.textContent = 'Çalışıyor…';
    els.btnRun.classList.add('hidden');
    els.btnStop.classList.remove('hidden');
    els.btnStopOutput.classList.remove('hidden');
  } else {
    els.statusText.textContent = 'Tekrar dene';
    els.btnRun.disabled = true;
    els.btnRun.classList.remove('hidden');
    els.btnStop.classList.add('hidden');
    els.btnStopOutput.classList.add('hidden');
  }
}

function clearOutput() {
  els.outputStream.innerHTML = '';
  els.outputPlots.innerHTML = '';
  els.errorTip.classList.add('hidden');
  els.errorTip.textContent = '';
  els.stdinForm.classList.add('hidden');
  els.emptyOutput.classList.remove('hidden');
}

function appendOutput(kind, text) {
  if (!text) return;
  els.emptyOutput.classList.add('hidden');
  const span = document.createElement('span');
  span.className = `out-${kind}`;
  span.textContent = text;
  els.outputStream.appendChild(span);
  els.outputBody.scrollTop = els.outputBody.scrollHeight;

  if (isMobileView() && els.stage.dataset.view !== 'output') {
    els.outputDot.classList.remove('hidden');
  }
}

function appendPlot(dataUrl, title) {
  els.emptyOutput.classList.add('hidden');
  const card = document.createElement('div');
  card.className = 'plot-item';
  const img = document.createElement('img');
  img.src = dataUrl;
  img.alt = title || 'Python Grafiği';
  card.appendChild(img);
  els.outputPlots.appendChild(card);
  els.outputBody.scrollTop = els.outputBody.scrollHeight;
}

// Çocuklar için anlaşılır Türkçe hata ipuçları
function buildFriendlyTip(tb) {
  if (!tb) return '';
  if (tb.includes('IndentationError')) {
    return '💡 İpucu: Satır başındaki boşlukları kontrol et! İki nokta (:) işaretinden sonraki satırda 4 boşluk bırakmalısın.';
  }
  if (tb.includes('SyntaxError')) {
    return '💡 İpucu: Yazım hatası var! Tırnak işaretini ("), parantezi ) veya iki noktayı (:) kapatmayı unutmuş olabilirsin.';
  }
  if (tb.includes('NameError')) {
    return '💡 İpucu: Python bu kelimeyi tanıyamadı. Değişken veya komut adını doğru yazdığından emin ol!';
  }
  if (tb.includes('ZeroDivisionError')) {
    return '💡 İpucu: Bir sayıyı 0’a bölemezsin!';
  }
  if (tb.includes('TypeError')) {
    return '💡 İpucu: Yazı ile sayıyı doğrudan toplamaya çalışmış olabilirsin. Sayıyı str() ile yazıya çevirebilirsin.';
  }
  if (tb.includes('ValueError')) {
    return '💡 İpucu: Girdiğin değer beklenen türde değil (örneğin sayı istenen yere harf yazılmış olabilir).';
  }
  return '💡 İpucu: Kodundaki satırları kontrol edip tekrar dene!';
}

function runCode() {
  if (!runner || !runner.isReady() || runner.isRunning) return;
  const code = editor.getValue();
  clearOutput();

  if (!code.trim()) {
    appendOutput('system', 'Önce birkaç satır Python kodu yaz veya üstten "Örnekler" seç! ✨\n');
    if (isMobileView()) setMobileView('output');
    return;
  }

  if (isMobileView()) {
    setMobileView('output');
  }

  runner.run({ 'main.py': code }, 'main.py');
}

function renderExamples() {
  els.examplesList.innerHTML = '';
  for (const ex of EXAMPLES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'example-card';
    btn.innerHTML = `
      <span class="example-emoji" aria-hidden="true">${ex.emoji}</span>
      <span class="example-info">
        <span class="example-title">${ex.title}</span>
        <span class="example-desc">${ex.desc}</span>
      </span>
    `;
    btn.addEventListener('click', () => {
      editor.setValue(ex.code);
      saveCode(ex.code);
      clearOutput();
      els.examplesModal.classList.add('hidden');
      if (isMobileView()) setMobileView('code');
      editor.focus();
    });
    els.examplesList.appendChild(btn);
  }
}

function saveCode(code) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(STORAGE_CODE_KEY, code);
    } catch {
      // ignore
    }
  }, 250);
}

function bootstrap() {
  // Tema yükle (varsayılan: aydınlık, ferah tema)
  let initialTheme = 'light';
  try {
    const savedTheme = localStorage.getItem(STORAGE_THEME_KEY);
    if (savedTheme === 'dark' || savedTheme === 'light') initialTheme = savedTheme;
  } catch {
    // ignore
  }
  setTheme(initialTheme);

  // Kod editörünü başlat (0ms anında hazır)
  editor = createSimpleEditor({
    textarea: els.codeInput,
    highlightEl: els.codeHighlight,
    lineNumbersEl: els.lineNumbers,
    onChange: (val) => saveCode(val),
    onRunShortcut: () => runCode(),
  });

  let initialCode = EXAMPLES[0].code;
  try {
    const saved = localStorage.getItem(STORAGE_CODE_KEY);
    if (saved !== null && saved.trim().length > 0) {
      initialCode = saved;
    }
  } catch {
    // ignore
  }
  editor.setValue(initialCode);
  renderExamples();

  // Hızlı dokunmatik yardımcı tuşlar (klavyeyi kapatmadan ekler)
  els.helperBar.querySelectorAll('.helper-chip').forEach((chip) => {
    chip.addEventListener('pointerdown', (e) => {
      e.preventDefault();
    });
    chip.addEventListener('click', () => {
      const insertText = chip.dataset.insert || '';
      const offset = parseInt(chip.dataset.cursor || String(insertText.length), 10);
      editor.insert(insertText, offset);
    });
  });

  // Mobil sekme geçişleri
  els.tabCode.addEventListener('click', () => setMobileView('code'));
  els.tabOutput.addEventListener('click', () => setMobileView('output'));
  els.btnBackCode.addEventListener('click', () => {
    setMobileView('code');
    editor.focus();
  });

  // Çalıştır / Durdur / Temizle
  els.btnRun.addEventListener('click', runCode);
  els.btnStop.addEventListener('click', () => runner?.stop());
  els.btnStopOutput.addEventListener('click', () => runner?.stop());

  els.btnClearCode.addEventListener('click', () => {
    editor.setValue('');
    saveCode('');
    editor.focus();
  });

  els.btnClearOutput.addEventListener('click', clearOutput);

  // Örnekler penceresi
  els.btnExamples.addEventListener('click', () => {
    els.examplesModal.classList.remove('hidden');
  });
  els.btnCloseExamples.addEventListener('click', () => {
    els.examplesModal.classList.add('hidden');
  });
  els.examplesModal.addEventListener('click', (e) => {
    if (e.target === els.examplesModal) els.examplesModal.classList.add('hidden');
  });

  // Hata durumunda durum hapına tıklayınca motoru yeniden dene
  els.statusPill.addEventListener('click', () => {
    if (els.statusPill.classList.contains('error')) {
      runner?.init();
    }
  });

  // Tema değiştir
  els.btnTheme.addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    setTheme(next);
  });

  // Etkileşimli input() gönderme
  els.stdinForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = els.stdinInput.value;
    els.stdinInput.value = '';
    els.stdinForm.classList.add('hidden');
    appendOutput('stdin', `${val}\n`);
    runner.sendStdin(val);
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      els.examplesModal.classList.add('hidden');
    }
  });

  // Python motorunu (Pyodide WASM) başlat
  runner = new PythonRunner({
    onStatus: (status) => updateStatus(status),
    onStdout: (text) => appendOutput('stdout', text),
    onStderr: (text) => appendOutput('stderr', text),
    onSystem: (text) => appendOutput('system', text),
    onStdinRequest: (promptText) => {
      if (isMobileView()) setMobileView('output');
      els.stdinPromptLabel.textContent = promptText?.trim() || 'Cevabını yaz:';
      els.stdinForm.classList.remove('hidden');
      setTimeout(() => els.stdinInput.focus(), 30);
    },
    onPlot: (dataUrl, title) => appendPlot(dataUrl, title),
    onRunDone: (ok, _durationMs, traceback) => {
      els.stdinForm.classList.add('hidden');
      if (!ok && traceback) {
        els.errorTip.textContent = buildFriendlyTip(traceback);
        els.errorTip.classList.remove('hidden');
        els.outputBody.scrollTop = els.outputBody.scrollHeight;
      }
    },
    onStopped: () => {
      els.stdinForm.classList.add('hidden');
      appendOutput('system', '\n⏹ Kod durduruldu.\n');
    },
  });

  runner.init();
}

bootstrap();
