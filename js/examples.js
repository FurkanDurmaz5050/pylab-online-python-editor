// Curated starter templates & examples

export const EXAMPLES = [
  {
    id: 'starter',
    badge: 'Başlangıç',
    title: { tr: 'Çoklu Dosya & Temeller', en: 'Multi-file & Basics' },
    desc: { tr: 'Modül import, istatistik ve temiz konsol çıktısı', en: 'Module imports, statistics, and clean console output' },
    entry: 'main.py',
    files: {
      'main.py': `# PyLab Online Python Editörüne Hoş Geldiniz!
# Çalıştırmak için Ctrl+Enter / Cmd+Enter tuşlarına basın.

from yardimci import istatistik_ozeti, cubuk_ciz

notlar = [84, 92, 76, 95, 88, 79, 91, 100, 86]
ozet = istatistik_ozeti(notlar)

print("📊 Sınıf Not İstatistikleri")
print("=" * 34)
for anahtar, deger in ozet.items():
    print(f"  {anahtar:<14}: {deger}")

print("\\n📈 Not Dağılımı:")
dersler = [
    ("Algoritma", 95),
    ("Veri Yapıları", 88),
    ("Yapay Zeka", 92),
    ("Web Geliştirme", 84),
]
for ders, puan in dersler:
    print(f"  {ders:<16} {cubuk_ciz(puan)} {puan}")
`,
      'yardimci.py': `"""Yardımcı istatistik ve görselleştirme fonksiyonları."""

import statistics


def istatistik_ozeti(sayilar: list[float]) -> dict[str, float | int]:
    """Verilen sayı listesinin temel istatistiklerini hesaplar."""
    return {
        "Adet": len(sayilar),
        "Ortalama": round(statistics.mean(sayilar), 2),
        "Medyan": statistics.median(sayilar),
        "En Yüksek": max(sayilar),
        "En Düşük": min(sayilar),
        "Std. Sapma": round(statistics.stdev(sayilar), 2),
    }


def cubuk_ciz(deger: int, maksimum: int = 100, genislik: int = 20) -> str:
    """Terminalde ASCII ilerleme çubuğu üretir."""
    dolu = round((deger / maksimum) * genislik)
    return "█" * dolu + "░" * (genislik - dolu)
`
    }
  },
  {
    id: 'matplotlib',
    badge: 'Grafik',
    title: { tr: 'Matplotlib Veri Grafiği', en: 'Matplotlib Data Plot' },
    desc: { tr: 'NumPy + Matplotlib ile interaktif grafik üretimi', en: 'Generate crisp charts using NumPy & Matplotlib' },
    entry: 'main.py',
    files: {
      'main.py': `import numpy as np
import matplotlib.pyplot as plt

# 0 ile 4*pi arasında yumuşak dalgalar üret
x = np.linspace(0, 4 * np.pi, 400)
y1 = np.sin(x) * np.exp(-0.12 * x)
y2 = np.cos(x) * np.exp(-0.12 * x)

fig, ax = plt.subplots(figsize=(7.5, 4.4), dpi=130)
ax.plot(x, y1, label="Sönümlü Sinüs", color="#2563eb", linewidth=2.4)
ax.plot(x, y2, label="Sönümlü Kosinüs", color="#10b981", linewidth=2.0, linestyle="--")
ax.fill_between(x, y1, y2, alpha=0.10, color="#3b82f6")

ax.set_title("Sönümlü Harmonik Salınım", fontsize=13, fontweight="bold", pad=12)
ax.set_xlabel("Zaman (t)")
ax.set_ylabel("Genlik")
ax.grid(True, linestyle=":", alpha=0.5)
ax.legend(frameon=True)
fig.tight_layout()

plt.show()
print("Grafik oluşturuldu! Sağdaki 'Grafikler' sekmesini inceleyin.")
`
    }
  },
  {
    id: 'interactive-input',
    badge: 'İnteraktif',
    title: { tr: 'Kullanıcı Girdisi (input)', en: 'Interactive input()' },
    desc: { tr: 'Konsoldan anlık veri alan sohbet ve hesaplayıcı', en: 'Read live interactive input directly inside the console' },
    entry: 'main.py',
    files: {
      'main.py': `# İnteraktif input() örneği
ad = input("Adınız nedir? ")
dogum_yili = int(input("Doğum yılınız? "))

yas = 2026 - dogum_yili
print(f"\\nMerhaba {ad}! 👋")
print(f"2026 yılı itibarıyla yaklaşık {yas} yaşındasınız.")

favoriler = input("Sevdiğiniz 3 teknolojiyi virgülle yazın: ")
liste = [item.strip() for item in favoriler.split(",") if item.strip()]

print("\\nTeknoloji listeniz:")
for i, tek in enumerate(liste, start=1):
    print(f"  {i}. {tek}")
`
    }
  },
  {
    id: 'algorithms',
    badge: 'Algoritma',
    title: { tr: 'Algoritmalar & Asal Sayılar', en: 'Algorithms & Primes' },
    desc: { tr: 'Eratosthenes Kalburu, Fibonacci ve süre ölçümü', en: 'Sieve of Eratosthenes, Fibonacci & benchmarking' },
    entry: 'main.py',
    files: {
      'main.py': `import time
from functools import lru_cache


def asal_kalburu(limit: int) -> list[int]:
    """Eratosthenes Kalburu ile limite kadar tüm asal sayıları bulur."""
    elek = [True] * (limit + 1)
    elek[0] = elek[1] = False
    for p in range(2, int(limit ** 0.5) + 1):
        if elek[p]:
            elek[p * p : limit + 1 : p] = [False] * len(range(p * p, limit + 1, p))
    return [i for i, asal in enumerate(elek) if asal]


@lru_cache(maxsize=None)
def fibonacci(n: int) -> int:
    return n if n < 2 else fibonacci(n - 1) + fibonacci(n - 2)


baslangic = time.perf_counter()
asallar = asal_kalburu(50_000)
sure_ms = (time.perf_counter() - baslangic) * 1000

print(f"50.000'e kadar {len(asallar)} asal sayı bulundu ({sure_ms:.2f} ms)")
print(f"Son 10 asal: {asallar[-10:]}")

fib_dizisi = [fibonacci(i) for i in range(15)]
print(f"\\nİlk 15 Fibonacci sayısı: {fib_dizisi}")
print(f"100. Fibonacci sayısı  : {fibonacci(100)}")
`
    }
  },
  {
    id: 'file-io',
    badge: 'Dosya & JSON',
    title: { tr: 'Dosya Yazma & JSON Analizi', en: 'File I/O & JSON Processing' },
    desc: { tr: 'Sanal dosya sistemine dosya yazar ve sol panelde gösterir', en: 'Write files in the virtual FS and view them in the explorer' },
    entry: 'main.py',
    files: {
      'main.py': `import json

projeler = [
    {"ad": "PyLab", "dil": "Python", "yildiz": 1240, "aktif": True},
    {"ad": "VeriAkis", "dil": "Python", "yildiz": 890, "aktif": True},
    {"ad": "HizliAPI", "dil": "Python", "yildiz": 2150, "aktif": True},
    {"ad": "EskiBot", "dil": "Python", "yildiz": 310, "aktif": False},
]

# JSON dosyasını çalışma dizinine kaydet
with open("projeler.json", "w", encoding="utf-8") as f:
    json.dump(projeler, f, ensure_ascii=False, indent=2)

# Dosyayı geri okuyup analiz et
with open("projeler.json", "r", encoding="utf-8") as f:
    veri = json.load(f)

aktif_projeler = [p for p in veri if p["aktif"]]
toplam_yildiz = sum(p["yildiz"] for p in aktif_projeler)

print(f"Toplam proje sayısı : {len(veri)}")
print(f"Aktif proje sayısı  : {len(aktif_projeler)}")
print(f"Aktif toplam yıldız : {toplam_yildiz:,}")
print("\\n'projeler.json' oluşturuldu — sol dosya gezgininden açabilirsiniz!")
`
    }
  }
];

export const POPULAR_PACKAGES = [
  'numpy',
  'matplotlib',
  'pandas',
  'scipy',
  'sympy',
  'scikit-learn',
  'pillow',
  'networkx',
  'beautifulsoup4',
  'faker'
];
