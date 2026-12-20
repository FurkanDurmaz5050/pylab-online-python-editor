// Bilingual Turkish (default) & English translations

export const translations = {
  tr: {
    run: 'Çalıştır',
    running: 'Çalışıyor…',
    stop: 'Durdur',
    examples: 'Örnekler',
    packages: 'Paketler',
    share: 'Paylaş',
    localEngine: 'Yerel',
    files: 'DOSYALAR',
    resetWorkspace: 'Çalışma alanını sıfırla',
    loadingEditor: 'Editör hazırlanıyor…',
    console: 'Konsol',
    plots: 'Grafikler',
    variables: 'Değişkenler',
    send: 'Gönder',
    welcomeHint: 'Kodu çalıştırmak için "Çalıştır" butonuna basın veya ⌘/Ctrl + Enter kullanın.',
    replPlaceholder: 'İnteraktif Python ifadesi yazın (örn: 2**10, dir())…',
    stdinPlaceholder: "Değer yazıp Enter'a basın…",
    noPlots: 'Henüz grafik yok.',
    noPlotsHint: 'Matplotlib ile oluşturduğunuz grafikler (plt.show()) burada görünür.',
    noVars: 'Henüz değişken yok.',
    noVarsHint: 'Kodunuzu çalıştırdıktan sonra tanımlanan değişkenler burada listelenir.',
    varName: 'Ad',
    varType: 'Tür',
    varValue: 'Değer',
    pkgTitle: 'Paket Yöneticisi',
    pkgSubtitle: 'Pyodide & PyPI (micropip) paketlerini tarayıcı ortamına kurun',
    pkgPlaceholder: 'Paket adı (örn: numpy, sympy, faker)…',
    install: 'Kur',
    installing: 'Kuruluyor…',
    popularPackages: 'Popüler Paketler',
    installedPackages: 'Kurulu Paketler',
    noInstalledYet: 'Henüz ek paket kurulmadı (standart kütüphane hazır).',
    newFile: 'Yeni Dosya',
    renameFile: 'Dosyayı Yeniden Adlandır',
    fileNameLabel: 'Dosya adı',
    cancel: 'İptal',
    save: 'Kaydet',
    create: 'Oluştur',
    lineCol: (l, c) => `Satır ${l}, Sütun ${c}`,
    runtimeLoading: 'Python yükleniyor…',
    runtimeReadyWasm: (v) => `Python ${v} • WASM`,
    runtimeReadyLocal: (v) => `Yerel Python ${v}`,
    runtimeRunning: 'Çalıştırılıyor…',
    runtimeError: 'Motor hatası',
    copiedCode: 'Kod panoya kopyalandı.',
    copiedOutput: 'Çıktı panoya kopyalandı.',
    shareCopied: 'Paylaşım bağlantısı panoya kopyalandı!',
    shareLoaded: 'Paylaşılan proje yüklendi.',
    exampleLoaded: (name) => `"${name}" örneği yüklendi.`,
    fileExists: 'Bu isimde bir dosya zaten var.',
    invalidFileName: 'Geçerli bir dosya adı girin (örn: araclar.py).',
    cannotDeleteLast: 'En az bir dosya kalmalıdır.',
    confirmDelete: (name) => `"${name}" dosyasını silmek istiyor musunuz?`,
    confirmReset: 'Tüm dosyalar sıfırlanıp başlangıç şablonuna dönülsün mü?',
    executionStopped: 'Çalıştırma kullanıcı tarafından durduruldu.',
    executionDone: (ms) => `Tamamlandı (${(ms / 1000).toFixed(2)} sn)`,
    downloadPlot: 'PNG İndir',
    figureTitle: (i) => `Grafik #${i}`,
    fileUploaded: (n) => `${n} dosya eklendi.`,
    localPkgNote: 'Yerel Python modunda makinenizde kurulu Python paketleri otomatik kullanılır.',
    pkgSuccess: (name) => `"${name}" paketi kuruldu.`,
    pkgFailed: (name, err) => `"${name}" kurulamadı: ${err}`,
    fallbackEditorNotice: 'Çevrimdışı mod: yerleşik kod editörü kullanılıyor.',
  },
  en: {
    run: 'Run',
    running: 'Running…',
    stop: 'Stop',
    examples: 'Examples',
    packages: 'Packages',
    share: 'Share',
    localEngine: 'Local',
    files: 'FILES',
    resetWorkspace: 'Reset workspace',
    loadingEditor: 'Loading editor…',
    console: 'Console',
    plots: 'Plots',
    variables: 'Variables',
    send: 'Send',
    welcomeHint: 'Press "Run" or use ⌘/Ctrl + Enter to execute your Python code.',
    replPlaceholder: 'Evaluate a Python expression (e.g. 2**10, dir())…',
    stdinPlaceholder: 'Type input and press Enter…',
    noPlots: 'No plots yet.',
    noPlotsHint: 'Matplotlib figures rendered via plt.show() will appear here.',
    noVars: 'No variables yet.',
    noVarsHint: 'Variables defined during execution will be inspected here.',
    varName: 'Name',
    varType: 'Type',
    varValue: 'Value',
    pkgTitle: 'Package Manager',
    pkgSubtitle: 'Install Pyodide & PyPI packages via micropip in the browser',
    pkgPlaceholder: 'Package name (e.g. numpy, sympy, faker)…',
    install: 'Install',
    installing: 'Installing…',
    popularPackages: 'Popular Packages',
    installedPackages: 'Installed Packages',
    noInstalledYet: 'No extra packages installed yet (stdlib ready).',
    newFile: 'New File',
    renameFile: 'Rename File',
    fileNameLabel: 'File name',
    cancel: 'Cancel',
    save: 'Save',
    create: 'Create',
    lineCol: (l, c) => `Ln ${l}, Col ${c}`,
    runtimeLoading: 'Loading Python…',
    runtimeReadyWasm: (v) => `Python ${v} • WASM`,
    runtimeReadyLocal: (v) => `Local Python ${v}`,
    runtimeRunning: 'Running…',
    runtimeError: 'Engine error',
    copiedCode: 'Code copied to clipboard.',
    copiedOutput: 'Output copied to clipboard.',
    shareCopied: 'Shareable link copied to clipboard!',
    shareLoaded: 'Shared project loaded.',
    exampleLoaded: (name) => `Loaded "${name}" example.`,
    fileExists: 'A file with this name already exists.',
    invalidFileName: 'Enter a valid file name (e.g. utils.py).',
    cannotDeleteLast: 'At least one file must remain.',
    confirmDelete: (name) => `Delete "${name}"?`,
    confirmReset: 'Reset all files back to the default starter template?',
    executionStopped: 'Execution stopped by user.',
    executionDone: (ms) => `Finished in ${(ms / 1000).toFixed(2)}s`,
    downloadPlot: 'Download PNG',
    figureTitle: (i) => `Figure #${i}`,
    fileUploaded: (n) => `Added ${n} file(s).`,
    localPkgNote: 'In Local Python mode, packages installed on your machine are available automatically.',
    pkgSuccess: (name) => `Installed "${name}".`,
    pkgFailed: (name, err) => `Failed to install "${name}": ${err}`,
    fallbackEditorNotice: 'Offline mode: using built-in code editor.',
  }
};

export function createI18n(initialLang = 'tr') {
  let lang = translations[initialLang] ? initialLang : 'tr';

  return {
    get lang() {
      return lang;
    },
    setLang(next) {
      if (translations[next]) lang = next;
    },
    t(key, ...args) {
      const val = translations[lang][key] ?? translations.tr[key] ?? key;
      return typeof val === 'function' ? val(...args) : val;
    },
    applyDOM() {
      document.documentElement.lang = lang;
      document.querySelectorAll('[data-i18n]').forEach((el) => {
        const key = el.getAttribute('data-i18n');
        const val = translations[lang][key];
        if (typeof val === 'string') el.textContent = val;
      });
      const replInput = document.getElementById('repl-input');
      if (replInput) replInput.placeholder = this.t('replPlaceholder');
      const stdinInput = document.getElementById('stdin-input');
      if (stdinInput) stdinInput.placeholder = this.t('stdinPlaceholder');
      const pkgInput = document.getElementById('pkg-input');
      if (pkgInput) pkgInput.placeholder = this.t('pkgPlaceholder');
    }
  };
}
