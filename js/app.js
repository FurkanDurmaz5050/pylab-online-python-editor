import { EXAMPLES, POPULAR_PACKAGES } from './examples.js';
import { createI18n } from './i18n.js';
import {
  loadSavedState,
  saveState,
  encodeShareHash,
  decodeShareHash,
  downloadTextFile,
  downloadDataUrl
} from './storage.js';
import { createCodeEditor } from './editor.js';
import { PythonRunner } from './runner.js';

const DEFAULT_EXAMPLE = EXAMPLES[0];

const state = {
  files: { ...DEFAULT_EXAMPLE.files },
  activeFile: DEFAULT_EXAMPLE.entry,
  openTabs: Object.keys(DEFAULT_EXAMPLE.files),
  theme: 'dark',
  fontSize: 14,
  layout: 'horizontal', // 'horizontal' | 'vertical'
  wordWrap: false,
  lang: 'tr',
  splitRatio: 56,
  plots: [],
  variables: [],
  replHistory: [],
  replHistoryIdx: -1,
  switchedToPlotThisRun: false,
  fileModalMode: 'new', // 'new' | 'rename'
  fileModalTarget: null,
};

let i18n = createI18n('tr');
let editor = null;
let runner = null;
let saveDebounce = null;
let lastRuntimeStatus = 'loading';
let lastRuntimeVersion = '';
let lastRuntimeEngine = 'pyodide';

// DOM Elements
const $ = (id) => document.getElementById(id);

const els = {
  sidebar: $('sidebar'),
  btnToggleSidebar: $('btn-toggle-sidebar'),
  btnRun: $('btn-run'),
  btnStop: $('btn-stop'),
  runShortcutHint: $('run-shortcut-hint'),
  examplesDropdown: $('examples-dropdown'),
  btnExamples: $('btn-examples'),
  examplesMenu: $('examples-menu'),
  runtimeBadge: $('runtime-badge'),
  runtimeLabel: $('runtime-label'),
  engineSwitcher: $('engine-switcher'),
  btnPackages: $('btn-packages'),
  btnShare: $('btn-share'),
  btnDownload: $('btn-download'),
  btnFontDec: $('btn-font-dec'),
  btnFontInc: $('btn-font-inc'),
  btnLayout: $('btn-layout'),
  iconLayout: $('icon-layout'),
  btnTheme: $('btn-theme'),
  iconSun: $('icon-sun'),
  iconMoon: $('icon-moon'),
  btnLang: $('btn-lang'),

  fileList: $('file-list'),
  btnNewFile: $('btn-new-file'),
  btnUploadFile: $('btn-upload-file'),
  fileUploadInput: $('file-upload-input'),
  btnResetWorkspace: $('btn-reset-workspace'),

  splitContainer: $('split-container'),
  editorPane: $('editor-pane'),
  outputPane: $('output-pane'),
  splitGutter: $('split-gutter'),

  tabsList: $('tabs-list'),
  btnWordWrap: $('btn-word-wrap'),
  btnCopyCode: $('btn-copy-code'),
  editorHost: $('editor-host'),
  statusFile: $('status-file'),
  statusCursor: $('status-cursor'),
  statusExecTime: $('status-exec-time'),

  outputTabs: document.querySelectorAll('.output-tab'),
  btnCopyOutput: $('btn-copy-output'),
  btnClearOutput: $('btn-clear-output'),
  terminalOutput: $('terminal-output'),
  terminalWelcome: $('terminal-welcome'),
  stdinBar: $('stdin-bar'),
  stdinInput: $('stdin-input'),
  replBar: $('repl-bar'),
  replInput: $('repl-input'),

  plotsContainer: $('plots-container'),
  plotsEmpty: $('plots-empty'),
  plotsCount: $('plots-count'),

  varsEmpty: $('vars-empty'),
  varsTable: $('vars-table'),
  varsTbody: $('vars-tbody'),
  varsCount: $('vars-count'),

  packagesModal: $('packages-modal'),
  btnClosePackages: $('btn-close-packages'),
  pkgInstallForm: $('pkg-install-form'),
  pkgInput: $('pkg-input'),
  btnPkgInstall: $('btn-pkg-install'),
  pkgChips: $('pkg-chips'),
  pkgInstalledList: $('pkg-installed-list'),
  pkgLog: $('pkg-log'),

  fileModal: $('file-modal'),
  fileModalTitle: $('file-modal-title'),
  btnCloseFileModal: $('btn-close-file-modal'),
  btnCancelFileModal: $('btn-cancel-file-modal'),
  btnConfirmFileModal: $('btn-confirm-file-modal'),
  fileModalForm: $('file-modal-form'),
  fileNameInput: $('file-name-input'),
  fileNameError: $('file-name-error'),

  plotLightbox: $('plot-lightbox'),
  lightboxImg: $('lightbox-img'),
  btnCloseLightbox: $('btn-close-lightbox'),

  toastContainer: $('toast-container'),
};

function scheduleSave() {
  clearTimeout(saveDebounce);
  saveDebounce = setTimeout(() => saveState(state), 250);
}

function showToast(message, type = 'info') {
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  els.toastContainer.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(6px)';
    toast.style.transition = 'opacity 180ms ease, transform 180ms ease';
    setTimeout(() => toast.remove(), 200);
  }, 2800);
}

function fileIconInfo(filename) {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.py')) return { cls: 'py', label: 'py' };
  if (lower.endsWith('.json') || lower.endsWith('.csv')) return { cls: 'data', label: '{}' };
  return { cls: 'text', label: '≡' };
}

function applyTheme() {
  document.documentElement.setAttribute('data-theme', state.theme);
  const isDark = state.theme === 'dark';
  els.iconSun.classList.toggle('hidden', !isDark);
  els.iconMoon.classList.toggle('hidden', isDark);
  editor?.setTheme(state.theme);
}

function applyLayout() {
  els.splitContainer.classList.remove('horizontal', 'vertical');
  els.splitContainer.classList.add(state.layout);
  els.editorPane.style.flex = `0 0 ${state.splitRatio}%`;
  els.outputPane.style.flex = `1 1 ${100 - state.splitRatio}%`;

  if (state.layout === 'vertical') {
    els.iconLayout.innerHTML = '<rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="12" x2="21" y2="12"/>';
  } else {
    els.iconLayout.innerHTML = '<rect x="3" y="3" width="18" height="18" rx="2"/><line x1="12" y1="3" x2="12" y2="21"/>';
  }
  requestAnimationFrame(() => editor?.layout());
}

function updateRuntimeBadge(status, version = '', engine = '') {
  lastRuntimeStatus = status;
  if (version) lastRuntimeVersion = version;
  if (engine) lastRuntimeEngine = engine;

  els.runtimeBadge.className = `runtime-badge ${status}`;
  if (status === 'loading') {
    els.runtimeLabel.textContent = i18n.t('runtimeLoading');
  } else if (status === 'running') {
    els.runtimeLabel.textContent = i18n.t('runtimeRunning');
  } else if (status === 'ready') {
    els.runtimeLabel.textContent =
      lastRuntimeEngine === 'local'
        ? i18n.t('runtimeReadyLocal', lastRuntimeVersion || '3')
        : i18n.t('runtimeReadyWasm', lastRuntimeVersion || '3.13');
  } else {
    els.runtimeLabel.textContent = i18n.t('runtimeError');
  }

  const running = status === 'running';
  els.btnRun.disabled = running || status === 'loading';
  els.btnRun.classList.toggle('running', running);
  els.btnRun.querySelector('span').textContent = running ? i18n.t('running') : i18n.t('run');
  els.btnStop.disabled = !running;
}

function renderExamplesMenu() {
  els.examplesMenu.innerHTML = '';
  for (const ex of EXAMPLES) {
    const btn = document.createElement('button');
    btn.className = 'dropdown-item';
    btn.type = 'button';
    btn.setAttribute('role', 'menuitem');

    const title = ex.title[i18n.lang] || ex.title.tr;
    const desc = ex.desc[i18n.lang] || ex.desc.tr;

    btn.innerHTML = `
      <span class="dropdown-item-title">
        <span>${title}</span>
        <span class="dropdown-badge">${ex.badge}</span>
      </span>
      <span class="dropdown-item-desc">${desc}</span>
    `;
    btn.addEventListener('click', () => {
      els.examplesDropdown.classList.remove('open');
      loadProjectFiles({ ...ex.files }, ex.entry);
      clearOutput();
      showToast(i18n.t('exampleLoaded', title), 'success');
    });
    els.examplesMenu.appendChild(btn);
  }
}

function renderFileList() {
  els.fileList.innerHTML = '';
  const names = Object.keys(state.files).sort((a, b) => {
    if (a === 'main.py') return -1;
    if (b === 'main.py') return 1;
    return a.localeCompare(b);
  });

  for (const name of names) {
    const li = document.createElement('li');
    li.className = `file-item${name === state.activeFile ? ' active' : ''}`;
    li.setAttribute('role', 'option');
    li.setAttribute('aria-selected', String(name === state.activeFile));

    const icon = fileIconInfo(name);
    li.innerHTML = `
      <div class="file-item-left">
        <span class="file-icon ${icon.cls}">${icon.label}</span>
        <span class="file-name" title="${name}">${name}</span>
      </div>
      <div class="file-item-actions">
        <button class="file-action-btn rename" title="Yeniden adlandır" aria-label="Yeniden adlandır">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
        </button>
        <button class="file-action-btn delete" title="Sil" aria-label="Sil">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
    `;

    li.addEventListener('click', (e) => {
      if (e.target.closest('.file-action-btn')) return;
      selectFile(name);
    });

    li.querySelector('.rename').addEventListener('click', (e) => {
      e.stopPropagation();
      openFileModal('rename', name);
    });

    li.querySelector('.delete').addEventListener('click', (e) => {
      e.stopPropagation();
      deleteFile(name);
    });

    els.fileList.appendChild(li);
  }
}

function renderTabs() {
  els.tabsList.innerHTML = '';
  // Ensure openTabs only contains existing files
  state.openTabs = state.openTabs.filter((name) => name in state.files);
  if (!state.openTabs.includes(state.activeFile) && state.activeFile in state.files) {
    state.openTabs.push(state.activeFile);
  }

  for (const name of state.openTabs) {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.className = `tab${name === state.activeFile ? ' active' : ''}`;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', String(name === state.activeFile));

    const icon = fileIconInfo(name);
    tab.innerHTML = `
      <span class="file-icon ${icon.cls}">${icon.label}</span>
      <span>${name}</span>
      ${state.openTabs.length > 1 ? '<span class="tab-close" title="Sekmeyi kapat">×</span>' : ''}
    `;

    tab.addEventListener('click', (e) => {
      if (e.target.closest('.tab-close')) {
        e.stopPropagation();
        closeTab(name);
        return;
      }
      selectFile(name);
    });

    els.tabsList.appendChild(tab);
  }
}

function selectFile(name) {
  if (!(name in state.files)) return;
  state.activeFile = name;
  if (!state.openTabs.includes(name)) state.openTabs.push(name);
  els.statusFile.textContent = name;
  editor?.openFile(name, state.files[name]);
  renderFileList();
  renderTabs();
  scheduleSave();
}

function closeTab(name) {
  if (state.openTabs.length <= 1) return;
  const idx = state.openTabs.indexOf(name);
  if (idx === -1) return;
  state.openTabs.splice(idx, 1);
  if (state.activeFile === name) {
    const next = state.openTabs[Math.max(0, idx - 1)];
    selectFile(next);
  } else {
    renderTabs();
    scheduleSave();
  }
}

function deleteFile(name) {
  const all = Object.keys(state.files);
  if (all.length <= 1) {
    showToast(i18n.t('cannotDeleteLast'), 'error');
    return;
  }
  if (!window.confirm(i18n.t('confirmDelete', name))) return;
  delete state.files[name];
  editor?.deleteFile(name);
  state.openTabs = state.openTabs.filter((n) => n !== name);
  if (state.activeFile === name) {
    const remaining = Object.keys(state.files);
    state.activeFile = state.openTabs[0] || remaining[0];
    if (!state.openTabs.includes(state.activeFile)) state.openTabs.push(state.activeFile);
    editor?.openFile(state.activeFile, state.files[state.activeFile]);
    els.statusFile.textContent = state.activeFile;
  }
  renderFileList();
  renderTabs();
  scheduleSave();
}

function loadProjectFiles(files, entryFile) {
  state.files = files;
  const names = Object.keys(files);
  state.activeFile = entryFile && files[entryFile] !== undefined ? entryFile : names[0];
  state.openTabs = names.slice(0, 6);
  if (!state.openTabs.includes(state.activeFile)) state.openTabs.unshift(state.activeFile);
  els.statusFile.textContent = state.activeFile;
  editor?.syncFiles(state.files, state.activeFile);
  renderFileList();
  renderTabs();
  scheduleSave();
}

// File Create / Rename Modal
function openFileModal(mode, targetName = null) {
  state.fileModalMode = mode;
  state.fileModalTarget = targetName;
  els.fileNameError.classList.add('hidden');
  els.fileModalTitle.textContent = mode === 'new' ? i18n.t('newFile') : i18n.t('renameFile');
  els.btnConfirmFileModal.textContent = mode === 'new' ? i18n.t('create') : i18n.t('save');
  els.fileNameInput.value = mode === 'rename' && targetName ? targetName : '';
  els.fileModal.classList.remove('hidden');
  setTimeout(() => {
    els.fileNameInput.focus();
    els.fileNameInput.select();
  }, 20);
}

function closeFileModal() {
  els.fileModal.classList.add('hidden');
}

function handleFileModalSubmit(e) {
  e.preventDefault();
  const raw = els.fileNameInput.value.trim();
  if (!raw || /[\\/:*?"<>|]/.test(raw) || raw === '.' || raw === '..') {
    els.fileNameError.textContent = i18n.t('invalidFileName');
    els.fileNameError.classList.remove('hidden');
    return;
  }
  const name = raw.includes('.') ? raw : `${raw}.py`;

  if (state.fileModalMode === 'new') {
    if (name in state.files) {
      els.fileNameError.textContent = i18n.t('fileExists');
      els.fileNameError.classList.remove('hidden');
      return;
    }
    state.files[name] = name.endsWith('.py') ? `# ${name}\n\n` : '';
    closeFileModal();
    selectFile(name);
  } else {
    const oldName = state.fileModalTarget;
    if (name !== oldName && name in state.files) {
      els.fileNameError.textContent = i18n.t('fileExists');
      els.fileNameError.classList.remove('hidden');
      return;
    }
    if (name !== oldName) {
      state.files[name] = state.files[oldName];
      delete state.files[oldName];
      state.openTabs = state.openTabs.map((n) => (n === oldName ? name : n));
      if (state.activeFile === oldName) state.activeFile = name;
      editor?.renameFile(oldName, name);
      els.statusFile.textContent = state.activeFile;
      renderFileList();
      renderTabs();
      scheduleSave();
    }
    closeFileModal();
  }
}

// Terminal & Output helpers
function hideWelcome() {
  if (els.terminalWelcome) els.terminalWelcome.classList.add('hidden');
}

function appendTerminalDivider(label) {
  hideWelcome();
  const div = document.createElement('div');
  div.className = 'term-run-divider';
  div.textContent = label;
  els.terminalOutput.appendChild(div);
  scrollTerminalToBottom();
}

function appendTerminal(kind, text) {
  if (!text) return;
  hideWelcome();

  if (kind === 'stderr') {
    // Turn traceback File "...", line N references into clickable links
    const frag = document.createDocumentFragment();
    const re = /File "(?:\/workspace\/)?([^"]+)", line (\d+)/g;
    let lastIndex = 0;
    let match;

    while ((match = re.exec(text)) !== null) {
      if (match.index > lastIndex) {
        const span = document.createElement('span');
        span.className = 'term-line term-stderr';
        span.textContent = text.slice(lastIndex, match.index);
        frag.appendChild(span);
      }
      const fname = match[1].split('/').pop();
      const lineNum = parseInt(match[2], 10);
      if (fname in state.files) {
        const link = document.createElement('span');
        link.className = 'term-line term-link';
        link.textContent = match[0];
        link.title = `${fname}:${lineNum}`;
        link.addEventListener('click', () => {
          selectFile(fname);
          editor?.revealLine(lineNum);
        });
        frag.appendChild(link);
      } else {
        const span = document.createElement('span');
        span.className = 'term-line term-stderr';
        span.textContent = match[0];
        frag.appendChild(span);
      }
      lastIndex = re.lastIndex;
    }

    if (lastIndex < text.length) {
      const span = document.createElement('span');
      span.className = 'term-line term-stderr';
      span.textContent = text.slice(lastIndex);
      frag.appendChild(span);
    }

    els.terminalOutput.appendChild(frag);
  } else {
    const span = document.createElement('span');
    span.className = `term-line term-${kind}`;
    span.textContent = text;
    els.terminalOutput.appendChild(span);
  }
  scrollTerminalToBottom();
}

function scrollTerminalToBottom() {
  els.terminalOutput.scrollTop = els.terminalOutput.scrollHeight;
}

function clearOutput() {
  els.terminalOutput.innerHTML = '';
  els.terminalOutput.appendChild(els.terminalWelcome);
  els.terminalWelcome.classList.remove('hidden');
  els.statusExecTime.textContent = '';
  clearPlots();
  renderVariables([]);
  editor?.clearErrors();
}

function switchOutputPanel(panelName) {
  els.outputTabs.forEach((btn) => {
    const active = btn.dataset.panel === panelName;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.output-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `panel-${panelName}`);
  });
}

function clearPlots() {
  state.plots = [];
  els.plotsContainer.innerHTML = '';
  els.plotsContainer.appendChild(els.plotsEmpty);
  els.plotsEmpty.classList.remove('hidden');
  els.plotsCount.textContent = '0';
  els.plotsCount.classList.add('hidden');
}

function addPlot(dataUrl, title) {
  state.plots.push({ dataUrl, title });
  els.plotsEmpty.classList.add('hidden');
  els.plotsCount.textContent = String(state.plots.length);
  els.plotsCount.classList.remove('hidden');

  const idx = state.plots.length;
  const card = document.createElement('div');
  card.className = 'plot-card';
  const displayTitle = title || i18n.t('figureTitle', idx);

  card.innerHTML = `
    <div class="plot-card-header">
      <span>${displayTitle}</span>
      <button class="btn btn-sm btn-ghost download-plot-btn">${i18n.t('downloadPlot')}</button>
    </div>
    <div class="plot-card-body">
      <img src="${dataUrl}" alt="${displayTitle}" />
    </div>
  `;

  card.querySelector('img').addEventListener('click', () => {
    els.lightboxImg.src = dataUrl;
    els.plotLightbox.classList.remove('hidden');
  });

  card.querySelector('.download-plot-btn').addEventListener('click', () => {
    downloadDataUrl(`pylab-grafik-${idx}.png`, dataUrl);
  });

  els.plotsContainer.appendChild(card);

  if (!state.switchedToPlotThisRun) {
    state.switchedToPlotThisRun = true;
    switchOutputPanel('plots');
  }
}

function renderVariables(items) {
  state.variables = items;
  if (!items || items.length === 0) {
    els.varsEmpty.classList.remove('hidden');
    els.varsTable.classList.add('hidden');
    els.varsCount.classList.add('hidden');
    els.varsTbody.innerHTML = '';
    return;
  }

  els.varsEmpty.classList.add('hidden');
  els.varsTable.classList.remove('hidden');
  els.varsCount.textContent = String(items.length);
  els.varsCount.classList.remove('hidden');
  els.varsTbody.innerHTML = '';

  for (const item of items) {
    const tr = document.createElement('tr');
    const tdName = document.createElement('td');
    tdName.className = 'var-name';
    tdName.textContent = item.name;

    const tdType = document.createElement('td');
    const typeSpan = document.createElement('span');
    typeSpan.className = 'var-type';
    typeSpan.textContent = item.type;
    tdType.appendChild(typeSpan);

    const tdVal = document.createElement('td');
    tdVal.className = 'var-value';
    tdVal.textContent = item.value;

    tr.append(tdName, tdType, tdVal);
    els.varsTbody.appendChild(tr);
  }
}

function applyTracebackMarkers(tracebackText) {
  if (!tracebackText) return;
  const re = /File "(?:\/workspace\/)?([^"]+)", line (\d+)/g;
  const lines = tracebackText.trim().split('\n');
  const errMsg = lines[lines.length - 1] || 'Python Error';

  const byFile = new Map();
  let match;
  while ((match = re.exec(tracebackText)) !== null) {
    const fname = match[1].split('/').pop();
    const lineNum = parseInt(match[2], 10);
    if (fname in state.files) {
      byFile.set(fname, [{ line: lineNum, message: errMsg }]);
    }
  }
  for (const [fname, errs] of byFile.entries()) {
    editor?.setErrors(fname, errs);
  }
}

function syncFsFromRuntime(runtimeFiles) {
  if (!runtimeFiles) return;
  let changed = false;
  for (const [name, content] of Object.entries(runtimeFiles)) {
    if (!(name in state.files)) {
      state.files[name] = content;
      changed = true;
    } else if (state.files[name] !== content) {
      state.files[name] = content;
      editor?.setFileContent(name, content);
      changed = true;
    }
  }
  if (changed) {
    renderFileList();
    scheduleSave();
  }
}

// Run Code
function runActiveCode() {
  if (!runner || runner.isRunning) return;
  if (!runner.isReady()) {
    showToast(i18n.t('runtimeLoading'), 'info');
    return;
  }

  editor?.clearErrors();
  clearPlots();
  state.switchedToPlotThisRun = false;
  switchOutputPanel('console');

  const entryFile = state.activeFile.endsWith('.py')
    ? state.activeFile
    : ('main.py' in state.files ? 'main.py' : Object.keys(state.files).find((f) => f.endsWith('.py')) || state.activeFile);

  const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  appendTerminalDivider(`▶ ${entryFile} • ${timeStr}`);
  els.statusExecTime.textContent = '';
  els.stdinBar.classList.add('hidden');

  runner.run({ ...state.files }, entryFile);
}

// Package Manager UI
function renderPackagesModal() {
  els.pkgChips.innerHTML = '';
  for (const pkg of POPULAR_PACKAGES) {
    const installed = runner?.installedPackages.has(pkg);
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = `pkg-chip${installed ? ' installed' : ''}`;
    chip.textContent = installed ? `✓ ${pkg}` : `+ ${pkg}`;
    chip.addEventListener('click', () => triggerPackageInstall(pkg));
    els.pkgChips.appendChild(chip);
  }

  els.pkgInstalledList.innerHTML = '';
  const installedList = Array.from(runner?.installedPackages || []);
  if (runner?.engine === 'local') {
    els.pkgInstalledList.textContent = i18n.t('localPkgNote');
  } else if (installedList.length === 0) {
    els.pkgInstalledList.textContent = i18n.t('noInstalledYet');
  } else {
    for (const pkg of installedList) {
      const pill = document.createElement('span');
      pill.className = 'pkg-pill';
      pill.textContent = pkg;
      els.pkgInstalledList.appendChild(pill);
    }
  }
}

function triggerPackageInstall(pkgName) {
  const cleaned = pkgName.trim();
  if (!cleaned) return;
  els.btnPkgInstall.disabled = true;
  els.btnPkgInstall.textContent = i18n.t('installing');
  els.pkgLog.classList.remove('hidden');
  els.pkgLog.textContent = `> micropip.install("${cleaned}")\n`;
  runner.installPackage(cleaned);
}

// Draggable Split Resizer
function setupSplitResizer() {
  let dragging = false;

  const onPointerMove = (e) => {
    if (!dragging) return;
    const rect = els.splitContainer.getBoundingClientRect();
    let ratio;
    if (state.layout === 'vertical') {
      ratio = ((e.clientY - rect.top) / rect.height) * 100;
    } else {
      ratio = ((e.clientX - rect.left) / rect.width) * 100;
    }
    state.splitRatio = Math.max(22, Math.min(78, Math.round(ratio * 10) / 10));
    els.editorPane.style.flex = `0 0 ${state.splitRatio}%`;
    els.outputPane.style.flex = `1 1 ${100 - state.splitRatio}%`;
    editor?.layout();
  };

  const onPointerUp = () => {
    if (!dragging) return;
    dragging = false;
    els.splitGutter.classList.remove('dragging');
    document.body.style.userSelect = '';
    document.body.style.cursor = '';
    scheduleSave();
  };

  els.splitGutter.addEventListener('pointerdown', (e) => {
    dragging = true;
    els.splitGutter.classList.add('dragging');
    document.body.style.userSelect = 'none';
    document.body.style.cursor = state.layout === 'vertical' ? 'row-resize' : 'col-resize';
    els.splitGutter.setPointerCapture?.(e.pointerId);
  });

  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
}

function bindEvents() {
  // Topbar actions
  els.btnToggleSidebar.addEventListener('click', () => {
    els.sidebar.classList.toggle('collapsed');
    setTimeout(() => editor?.layout(), 180);
  });

  els.btnRun.addEventListener('click', runActiveCode);
  els.btnStop.addEventListener('click', () => runner?.stop());

  // Examples dropdown
  els.btnExamples.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = els.examplesDropdown.classList.toggle('open');
    els.btnExamples.setAttribute('aria-expanded', String(open));
  });

  document.addEventListener('click', (e) => {
    if (!els.examplesDropdown.contains(e.target)) {
      els.examplesDropdown.classList.remove('open');
      els.btnExamples.setAttribute('aria-expanded', 'false');
    }
  });

  // Engine switcher
  els.engineSwitcher.querySelectorAll('.engine-opt').forEach((btn) => {
    btn.addEventListener('click', () => {
      const eng = btn.dataset.engine;
      els.engineSwitcher.querySelectorAll('.engine-opt').forEach((b) => b.classList.toggle('active', b === btn));
      runner.setEngine(eng);
    });
  });

  // Packages modal
  els.btnPackages.addEventListener('click', () => {
    renderPackagesModal();
    els.packagesModal.classList.remove('hidden');
    setTimeout(() => els.pkgInput.focus(), 20);
  });

  els.btnClosePackages.addEventListener('click', () => els.packagesModal.classList.add('hidden'));
  els.packagesModal.addEventListener('click', (e) => {
    if (e.target === els.packagesModal) els.packagesModal.classList.add('hidden');
  });

  els.pkgInstallForm.addEventListener('submit', (e) => {
    e.preventDefault();
    triggerPackageInstall(els.pkgInput.value);
  });

  // Share link
  els.btnShare.addEventListener('click', async () => {
    try {
      const hash = await encodeShareHash(state.files, state.activeFile);
      history.replaceState(null, '', hash);
      const url = window.location.href;
      await navigator.clipboard?.writeText(url);
      showToast(i18n.t('shareCopied'), 'success');
    } catch {
      showToast('URL güncellendi, adres çubuğundan kopyalayabilirsiniz.', 'info');
    }
  });

  // Download active file
  els.btnDownload.addEventListener('click', () => {
    downloadTextFile(state.activeFile, state.files[state.activeFile] ?? '');
  });

  // Font size
  els.btnFontDec.addEventListener('click', () => {
    state.fontSize = Math.max(11, state.fontSize - 1);
    editor?.setFontSize(state.fontSize);
    scheduleSave();
  });

  els.btnFontInc.addEventListener('click', () => {
    state.fontSize = Math.min(22, state.fontSize + 1);
    editor?.setFontSize(state.fontSize);
    scheduleSave();
  });

  // Layout toggle
  els.btnLayout.addEventListener('click', () => {
    state.layout = state.layout === 'horizontal' ? 'vertical' : 'horizontal';
    applyLayout();
    scheduleSave();
  });

  // Theme toggle
  els.btnTheme.addEventListener('click', () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    applyTheme();
    scheduleSave();
  });

  // Language toggle
  els.btnLang.addEventListener('click', () => {
    state.lang = state.lang === 'tr' ? 'en' : 'tr';
    i18n.setLang(state.lang);
    els.btnLang.textContent = state.lang.toUpperCase();
    i18n.applyDOM();
    renderExamplesMenu();
    updateRuntimeBadge(lastRuntimeStatus, lastRuntimeVersion, lastRuntimeEngine);
    scheduleSave();
  });

  // Sidebar file buttons
  els.btnNewFile.addEventListener('click', () => openFileModal('new'));
  els.btnUploadFile.addEventListener('click', () => els.fileUploadInput.click());
  els.fileUploadInput.addEventListener('change', async (e) => {
    const uploaded = Array.from(e.target.files || []);
    if (!uploaded.length) return;
    let lastLoaded = state.activeFile;
    for (const file of uploaded) {
      const content = await file.text();
      state.files[file.name] = content;
      lastLoaded = file.name;
    }
    els.fileUploadInput.value = '';
    editor?.syncFiles(state.files, lastLoaded);
    selectFile(lastLoaded);
    showToast(i18n.t('fileUploaded', uploaded.length), 'success');
  });

  els.btnResetWorkspace.addEventListener('click', () => {
    if (!window.confirm(i18n.t('confirmReset'))) return;
    loadProjectFiles({ ...DEFAULT_EXAMPLE.files }, DEFAULT_EXAMPLE.entry);
    clearOutput();
    history.replaceState(null, '', window.location.pathname);
  });

  // File modal
  els.btnCloseFileModal.addEventListener('click', closeFileModal);
  els.btnCancelFileModal.addEventListener('click', closeFileModal);
  els.fileModal.addEventListener('click', (e) => {
    if (e.target === els.fileModal) closeFileModal();
  });
  els.fileModalForm.addEventListener('submit', handleFileModalSubmit);

  // Editor toolbar
  els.btnWordWrap.addEventListener('click', () => {
    state.wordWrap = !state.wordWrap;
    els.btnWordWrap.classList.toggle('active', state.wordWrap);
    editor?.setWordWrap(state.wordWrap);
    scheduleSave();
  });

  els.btnCopyCode.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(state.files[state.activeFile] ?? '');
      showToast(i18n.t('copiedCode'), 'success');
    } catch {
      // ignore
    }
  });

  // Output tabs & actions
  els.outputTabs.forEach((btn) => {
    btn.addEventListener('click', () => switchOutputPanel(btn.dataset.panel));
  });

  els.btnClearOutput.addEventListener('click', clearOutput);
  els.btnCopyOutput.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(els.terminalOutput.innerText);
      showToast(i18n.t('copiedOutput'), 'success');
    } catch {
      // ignore
    }
  });

  // Stdin interactive submit
  els.stdinBar.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = els.stdinInput.value;
    els.stdinInput.value = '';
    els.stdinBar.classList.add('hidden');
    appendTerminal('stdin', `${val}\n`);
    runner.sendStdin(val);
  });

  // Interactive REPL
  els.replBar.addEventListener('submit', (e) => {
    e.preventDefault();
    const code = els.replInput.value.trim();
    if (!code) return;
    els.replInput.value = '';
    state.replHistory.push(code);
    state.replHistoryIdx = state.replHistory.length;
    switchOutputPanel('console');
    appendTerminal('repl-cmd', `>>> ${code}\n`);
    runner.evalRepl(code);
  });

  els.replInput.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp') {
      if (state.replHistory.length === 0) return;
      e.preventDefault();
      state.replHistoryIdx = Math.max(0, state.replHistoryIdx - 1);
      els.replInput.value = state.replHistory[state.replHistoryIdx] || '';
    } else if (e.key === 'ArrowDown') {
      if (state.replHistory.length === 0) return;
      e.preventDefault();
      state.replHistoryIdx = Math.min(state.replHistory.length, state.replHistoryIdx + 1);
      els.replInput.value = state.replHistory[state.replHistoryIdx] || '';
    }
  });

  // Lightbox close
  els.btnCloseLightbox.addEventListener('click', () => els.plotLightbox.classList.add('hidden'));
  els.plotLightbox.addEventListener('click', (e) => {
    if (e.target === els.plotLightbox) els.plotLightbox.classList.add('hidden');
  });

  // Global keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      if (document.activeElement !== els.stdinInput && document.activeElement !== els.replInput) {
        e.preventDefault();
        runActiveCode();
      }
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      saveState(state);
      showToast(state.lang === 'tr' ? 'Çalışma alanı kaydedildi.' : 'Workspace saved.', 'info');
    } else if (e.key === 'Escape') {
      els.packagesModal.classList.add('hidden');
      els.fileModal.classList.add('hidden');
      els.plotLightbox.classList.add('hidden');
      els.examplesDropdown.classList.remove('open');
    }
  });

  window.addEventListener('resize', () => editor?.layout());
}

async function bootstrap() {
  // Platform shortcut badge
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  els.runShortcutHint.textContent = isMac ? '⌘↵' : 'Ctrl↵';

  // Restore saved preferences & files
  const saved = loadSavedState();
  if (saved) {
    if (saved.theme) state.theme = saved.theme;
    if (saved.fontSize) state.fontSize = saved.fontSize;
    if (saved.layout) state.layout = saved.layout;
    if (typeof saved.wordWrap === 'boolean') state.wordWrap = saved.wordWrap;
    if (saved.lang) state.lang = saved.lang;
    if (saved.splitRatio) state.splitRatio = saved.splitRatio;
    state.files = saved.files;
    state.activeFile = saved.activeFile in saved.files ? saved.activeFile : Object.keys(saved.files)[0];
    state.openTabs = Array.isArray(saved.openTabs) ? saved.openTabs : Object.keys(saved.files);
  }

  // Override project files if opened via a shareable link
  const shared = await decodeShareHash(window.location.hash);
  if (shared) {
    state.files = shared.files;
    state.activeFile = shared.activeFile;
    state.openTabs = Object.keys(shared.files);
  }

  i18n = createI18n(state.lang);
  els.btnLang.textContent = state.lang.toUpperCase();
  i18n.applyDOM();
  applyTheme();
  applyLayout();
  els.btnWordWrap.classList.toggle('active', state.wordWrap);
  els.statusFile.textContent = state.activeFile;

  renderExamplesMenu();
  renderFileList();
  renderTabs();
  if (window.innerWidth <= 900) {
    els.sidebar.classList.add('collapsed');
  }
  setupSplitResizer();
  bindEvents();

  if (shared) {
    showToast(i18n.t('shareLoaded'), 'success');
  }

  // Initialize Python execution controller (Pyodide WASM + optional local engine)
  runner = new PythonRunner({
    onStatus: (status, version, engine) => updateRuntimeBadge(status, version, engine),
    onLocalAvailable: () => {
      els.engineSwitcher.classList.remove('hidden');
    },
    onStdout: (text) => appendTerminal('stdout', text),
    onStderr: (text) => appendTerminal('stderr', text),
    onSystem: (text) => appendTerminal('system', text),
    onStdinRequest: () => {
      switchOutputPanel('console');
      els.stdinBar.classList.remove('hidden');
      els.stdinInput.focus();
    },
    onPlot: (dataUrl, title) => addPlot(dataUrl, title),
    onVariables: (items) => renderVariables(items),
    onFsSync: (runtimeFiles) => syncFsFromRuntime(runtimeFiles),
    onRunDone: (ok, durationMs, traceback) => {
      els.stdinBar.classList.add('hidden');
      els.statusExecTime.textContent = i18n.t('executionDone', durationMs);
      if (!ok && traceback) {
        applyTracebackMarkers(traceback);
      }
    },
    onStopped: () => {
      els.stdinBar.classList.add('hidden');
      appendTerminal('system', `\n⏹ ${i18n.t('executionStopped')}\n`);
    },
    onPkgProgress: (text) => {
      els.pkgLog.classList.remove('hidden');
      els.pkgLog.textContent += `${text}\n`;
      els.pkgLog.scrollTop = els.pkgLog.scrollHeight;
    },
    onPkgResult: (pkgName, ok, err) => {
      els.btnPkgInstall.disabled = false;
      els.btnPkgInstall.textContent = i18n.t('install');
      if (ok) {
        els.pkgInput.value = '';
        els.pkgLog.textContent += `✓ ${i18n.t('pkgSuccess', pkgName)}\n`;
        showToast(i18n.t('pkgSuccess', pkgName), 'success');
      } else {
        els.pkgLog.textContent += `✗ ${i18n.t('pkgFailed', pkgName, err)}\n`;
        showToast(i18n.t('pkgFailed', pkgName, err), 'error');
      }
      renderPackagesModal();
    }
  });

  // Load Monaco Editor first so CDN bandwidth isn't contended by Pyodide WASM download
  editor = await createCodeEditor(els.editorHost, {
    theme: state.theme,
    fontSize: state.fontSize,
    wordWrap: state.wordWrap,
    getFiles: () => state.files,
    onChange: (fileName, content) => {
      state.files[fileName] = content;
      scheduleSave();
    },
    onCursorChange: (line, col) => {
      els.statusCursor.textContent = i18n.t('lineCol', line, col);
    },
    onRunShortcut: () => runActiveCode(),
    onFallback: () => showToast(i18n.t('fallbackEditorNotice'), 'info')
  });

  editor.syncFiles(state.files, state.activeFile);
  await runner.init();
}

bootstrap();
