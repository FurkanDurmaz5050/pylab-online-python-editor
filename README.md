# PyLab Studio — Online Python Editör

Tarayıcıda doğrudan çalışan, çoklu dosyalı, grafik (Matplotlib), etkileşimli girdi (`input()`), paket yöneticisi (`micropip`) ve değişken inceleyici destekli modern bir online Python IDE'sidir.

## Özellikler

- **Tarayıcıda Gerçek Python (Pyodide WebAssembly)**: Sunucuya ihtiyaç duymadan CPython kodunu doğrudan tarayıcıda (Web Worker içinde) çalıştırır. Sonsuz döngüler **Durdur** butonuyla anında kesilebilir.
- **Monaco Kod Editörü**: VS Code'un editör motoru, özel Koyu/Açık tema, Python otomatik tamamlama, kod parçacıkları (snippets), hata satırı işaretleme ve çevrimdışı yedek editör.
- **Çoklu Dosya & Sanal Dosya Sistemi**: Dosya oluşturma, yeniden adlandırma, silme, bilgisayardan yükleme, dosyalar arası `import` ve Python kodunun oluşturduğu dosyaların otomatik senkronizasyonu.
- **Konsol + Etkileşimli `input()` + `>>>` REPL**: Gerçek zamanlı çıktı akışı, tıklanabilir hata satırı (traceback) bağlantıları, terminal içi `input()` ve çalıştırma sonrası değişkenleri sorgulamak için etkileşimli `>>>` satırı.
- **Grafikler (Matplotlib)**: `plt.show()` çağrıları otomatik yakalanır; yüksek çözünürlüklü önizleme, büyütme (lightbox) ve PNG indirme desteği sunar.
- **Değişken İnceleyici**: Çalıştırma sonrası tanımlanan değişkenlerin ad, tür ve değerlerini tablo halinde gösterir.
- **Paket Yöneticisi (`micropip`)**: `numpy`, `matplotlib`, `pandas`, `sympy`, `scipy` gibi paketleri tek tıkla tarayıcı ortamına kurar (ayrıca `import` ifadelerini otomatik algılar).
- **Bağlantı ile Paylaşım**: Tüm proje dosyalarını sıkıştırıp URL hash'i (`#z=...`) olarak paylaşılabilir linke dönüştürür.
- **İsteğe Bağlı Yerel Python Motoru**: `server.py` ile başlatıldığında hem **WASM** hem de makinenizdeki **Yerel Python 3** arasında geçiş yapabilirsiniz.

## Yerel Olarak Başlatma

Ek hiçbir paket kurulumu gerekmez (yalnızca Python 3 yeterlidir):

```bash
python3 server.py
```

Ardından tarayıcıda `http://127.0.0.1:8765` adresini açın.

## İnternette Yayınlama (Statik Hosting)

Proje 100% statik dosyalarla (`index.html`, `styles/`, `js/`) çalışır; **GitHub Pages**, **Vercel**, **Netlify** veya **Cloudflare Pages** üzerine doğrudan yükleyebilirsiniz.

> **İpucu:** Statik hosting üzerinde etkileşimli `input()` desteğini etkinleştirmek için şu iki HTTP yanıt başlığını eklemeniz yeterlidir:
> - `Cross-Origin-Opener-Policy: same-origin`
> - `Cross-Origin-Embedder-Policy: credentialless`
