import { EXAMPLES } from './examples.js?v=5';
import { createSimpleEditor } from './editor.js?v=5';
import { PythonRunner } from './runner.js?v=5';
import { LiveSync, generateRoomCode, sanitizeRoomCode } from './live-sync.js?v=5';

const STORAGE_CODE_KEY = 'pylab_kids_code_v2';
const STORAGE_THEME_KEY = 'pylab_kids_theme_v2';
const QRCODE_CDN = 'https://cdn.jsdelivr.net/npm/qrcode-generator@2.0.4/dist/qrcode.min.js';

const $ = (id) => document.getElementById(id);

const els = {
  studentModeChip: $('student-mode-chip'),
  statusPill: $('status-pill'),
  statusText: $('status-text'),
  btnLive: $('btn-live'),
  liveBtnDot: $('live-btn-dot'),
  liveBtnText: $('live-btn-text'),
  btnExamples: $('btn-examples'),
  btnTheme: $('btn-theme'),
  iconMoon: $('icon-moon'),
  iconSun: $('icon-sun'),

  tabCode: $('tab-code'),
  tabOutput: $('tab-output'),
  outputDot: $('output-dot'),
  stage: $('stage'),

  codeCard: $('code-card'),
  codeCardTitle: $('code-card-title'),
  liveTypingBadge: $('live-typing-badge'),
  studentBanner: $('student-banner'),
  studentBannerText: $('student-banner-text'),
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

  liveModal: $('live-modal'),
  btnCloseLive: $('btn-close-live'),
  liveModalStatus: $('live-modal-status'),
  liveModalStatusText: $('live-modal-status-text'),
  liveQr: $('live-qr'),
  liveRoomCode: $('live-room-code'),
  liveShareUrl: $('live-share-url'),
  btnCopyLiveUrl: $('btn-copy-live-url'),
  btnNewLiveRoom: $('btn-new-live-room'),
  btnStopLive: $('btn-stop-live'),

  examplesModal: $('examples-modal'),
  btnCloseExamples: $('btn-close-examples'),
  examplesList: $('examples-list'),
};

let editor = null;
let runner = null;
let liveSync = null;
let saveTimer = null;
let typingBadgeTimer = null;
let studentBannerTimer = null;
let isApplyingRemote = false;
let studentHasTyped = false;

const urlParams = new URLSearchParams(window.location.search);
const studentRoomParam = sanitizeRoomCode(urlParams.get('klavye') || urlParams.get('keyboard') || '');
const isStudentMode = studentRoomParam.length >= 4;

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
  if (isStudentMode) {
    if (status === 'connected') {
      els.statusText.textContent = 'Öğretmene Bağlı';
      els.statusPill.className = 'status-pill ready';
    } else {
      els.statusText.textContent = 'Bağlanıyor…';
      els.statusPill.className = 'status-pill loading';
    }
    return;
  }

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
  if (isStudentMode || !runner || !runner.isReady() || runner.isRunning) return;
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

  liveSync?.notifyTeacherRan();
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
      liveSync?.sendCode(ex.code);
      clearOutput();
      els.examplesModal.classList.add('hidden');
      if (isMobileView()) setMobileView('code');
      editor.focus();
    });
    els.examplesList.appendChild(btn);
  }
}

function saveCode(code) {
  if (isStudentMode) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(STORAGE_CODE_KEY, code);
    } catch {
      // ignore
    }
  }, 250);
}

// --- Canlı Klavye (Öğretmen <-> Öğrenci) ---

function buildStudentShareUrl(roomCode) {
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}?klavye=${roomCode}`;
}

async function renderQrCode(url) {
  els.liveQr.innerHTML = '<span style="font-size:12px;color:#64748b">QR hazırlanıyor…</span>';
  try {
    if (typeof window.qrcode !== 'function') {
      await new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = QRCODE_CDN;
        script.async = true;
        script.onload = resolve;
        script.onerror = reject;
        document.head.appendChild(script);
      });
    }
    const qr = window.qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    els.liveQr.innerHTML = qr.createSvgTag({ scalable: true, margin: 1 });
  } catch {
    els.liveQr.innerHTML = '<span style="font-size:12px;color:#64748b">Linki kopyalayabilirsiniz</span>';
  }
}

function updateTeacherLiveUi(status) {
  els.btnLive.classList.remove('waiting', 'connected');
  els.codeCard.classList.remove('live-connected');

  if (!liveSync) {
    els.liveBtnDot.textContent = '📡';
    els.liveBtnText.textContent = 'Canlı Klavye';
    els.liveTypingBadge.classList.add('hidden');
    return;
  }

  if (status === 'connected') {
    els.btnLive.classList.add('connected');
    els.codeCard.classList.add('live-connected');
    els.liveBtnDot.textContent = '🟢';
    els.liveBtnText.textContent = 'Öğrenci Bağlı';
    els.liveModalStatus.className = 'live-status-card connected';
    els.liveModalStatusText.textContent = 'Öğrenci bağlandı! Yazdıkları anlık editörüne geliyor.';
  } else {
    els.btnLive.classList.add('waiting');
    els.liveBtnDot.textContent = '🟡';
    els.liveBtnText.textContent = 'Bekleniyor…';
    els.liveModalStatus.className = 'live-status-card waiting';
    els.liveModalStatusText.textContent = 'Öğrenci bağlantısı bekleniyor…';
  }
}

function showStudentTypingPulse() {
  els.liveTypingBadge.classList.remove('hidden');
  clearTimeout(typingBadgeTimer);
  typingBadgeTimer = setTimeout(() => {
    els.liveTypingBadge.classList.add('hidden');
  }, 1500);
}

function startTeacherLiveSession(forceNew = false) {
  if (liveSync && !forceNew) {
    els.liveModal.classList.remove('hidden');
    return;
  }

  if (liveSync) {
    liveSync.destroy();
    liveSync = null;
  }

  const roomCode = generateRoomCode(8);
  const shareUrl = buildStudentShareUrl(roomCode);
  els.liveRoomCode.textContent = roomCode;
  els.liveShareUrl.value = shareUrl;
  els.btnCopyLiveUrl.textContent = 'Kopyala';
  els.btnCopyLiveUrl.classList.remove('copied');

  renderQrCode(shareUrl);

  liveSync = new LiveSync({
    role: 'teacher',
    roomCode,
    getCode: () => editor.getValue(),
    onStatus: (status) => updateTeacherLiveUi(status),
    onRemoteCode: (remoteCode, fromStudent) => {
      if (fromStudent && !els.liveModal.classList.contains('hidden')) {
        els.liveModal.classList.add('hidden');
      }
      if (editor.getValue() === remoteCode) return;
      isApplyingRemote = true;
      try {
        editor.setValue(remoteCode);
      } finally {
        isApplyingRemote = false;
      }
      saveCode(remoteCode);
      if (fromStudent) showStudentTypingPulse();
    }
  });

  updateTeacherLiveUi('waiting');
  liveSync.start();
  els.liveModal.classList.remove('hidden');
}

function stopTeacherLiveSession() {
  if (liveSync) {
    liveSync.destroy();
    liveSync = null;
  }
  updateTeacherLiveUi('off');
  els.liveModal.classList.add('hidden');
}

function startStudentLiveMode(roomCode) {
  document.body.classList.add('student-mode');
  document.title = 'PyLab — Canlı Klavye';
  els.studentModeChip.classList.remove('hidden');
  els.studentBanner.classList.remove('hidden');
  els.codeCardTitle.textContent = `Klavyen (${roomCode})`;
  updateStatus('connecting');

  liveSync = new LiveSync({
    role: 'student',
    roomCode,
    getCode: () => editor.getValue(),
    onStatus: (status) => updateStatus(status),
    onRemoteCode: (remoteCode, meta) => {
      // If student already started typing before teacher's welcome arrived, send student's code to teacher instead
      if (meta?.isWelcome && studentHasTyped) {
        liveSync?.sendCode(editor.getValue());
        return;
      }
      if (editor.getValue() === remoteCode) return;
      isApplyingRemote = true;
      try {
        editor.setValue(remoteCode);
      } finally {
        isApplyingRemote = false;
      }
    },
    onRemoteRan: () => {
      els.studentBannerText.textContent = '▶ Öğretmen kodunu çalıştırdı! 🎉';
      els.studentBanner.classList.add('ran-flash');
      clearTimeout(studentBannerTimer);
      studentBannerTimer = setTimeout(() => {
        els.studentBanner.classList.remove('ran-flash');
        els.studentBannerText.textContent = 'Yazdıkların anlık olarak öğretmenin Python editöründe görünür ✨';
      }, 3000);
    }
  });

  liveSync.start();
  setTimeout(() => editor.focus(), 100);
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
    onChange: (val) => {
      if (isApplyingRemote) return;
      if (isStudentMode) studentHasTyped = true;
      saveCode(val);
      liveSync?.sendCode(val);
    },
    onRunShortcut: () => runCode(),
  });

  if (isStudentMode) {
    editor.setValue('');
  } else {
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
  }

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

  // Temizle butonu
  els.btnClearCode.addEventListener('click', () => {
    editor.setValue('');
    saveCode('');
    if (isStudentMode) studentHasTyped = true;
    liveSync?.sendCode('');
    editor.focus();
  });

  // Tema değiştir
  els.btnTheme.addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    setTheme(next);
  });

  // Öğrenci otomatik Canlı Klavye modundaysa Pyodide indirmeden anında bağlan!
  if (isStudentMode) {
    startStudentLiveMode(studentRoomParam);
    return;
  }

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
  els.btnClearOutput.addEventListener('click', clearOutput);

  // Canlı Klavye penceresi
  els.btnLive.addEventListener('click', () => startTeacherLiveSession(false));
  els.btnCloseLive.addEventListener('click', () => els.liveModal.classList.add('hidden'));
  els.liveModal.addEventListener('click', (e) => {
    if (e.target === els.liveModal) els.liveModal.classList.add('hidden');
  });
  els.btnNewLiveRoom.addEventListener('click', () => startTeacherLiveSession(true));
  els.btnStopLive.addEventListener('click', stopTeacherLiveSession);
  els.btnCopyLiveUrl.addEventListener('click', async () => {
    const url = els.liveShareUrl.value;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      els.liveShareUrl.select();
      document.execCommand('copy');
    }
    els.btnCopyLiveUrl.textContent = '✓ Kopyalandı';
    els.btnCopyLiveUrl.classList.add('copied');
    setTimeout(() => {
      els.btnCopyLiveUrl.textContent = 'Kopyala';
      els.btnCopyLiveUrl.classList.remove('copied');
    }, 2000);
  });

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
      els.liveModal.classList.add('hidden');
    }
  });

  // Python motorunu (Pyodide v0.26.4) başlat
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
