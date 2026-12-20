// İlkokul ve başlangıç düzeyi için eğlenceli, kısa ve anlaşılır Python örnekleri

export const EXAMPLES = [
  {
    id: 'merhaba',
    emoji: '👋',
    title: 'Merhaba Dünya',
    desc: 'İlk Python kodun: ekrana yazı yaz ve hesapla',
    code: `# İlk Python kodun!
print("Merhaba Dünya! 👋")
print("Python öğrenmek çok eğlenceli!")

# Basit bir hesap yapalım
elma = 5
armut = 3
toplam = elma + armut

print("Toplam meyve:", toplam)
`
  },
  {
    id: 'sohbet',
    emoji: '🤖',
    title: 'Sohbet Robotu',
    desc: 'Sana sorular soran eğlenceli küçük robot',
    code: `# Sana sorular soran robot!
ad = input("Adın ne? ")
hayvan = input("En sevdiğin hayvan? ")

print()
print(f"Merhaba {ad}! 🎉")
print(f"Vay canına, {hayvan} harika bir hayvan!")
`
  },
  {
    id: 'yildiz',
    emoji: '⭐',
    title: 'Yıldız Piramidi',
    desc: 'Döngü ile ekrana yıldızlardan ağaç çiz',
    code: `# Döngü ile yıldız piramidi çizelim!
for i in range(1, 8):
    bosluk = " " * (8 - i)
    yildiz = "⭐" * i
    print(bosluk + yildiz)

print("Harika görünüyor! ✨")
`
  },
  {
    id: 'grafik',
    emoji: '🎨',
    title: 'Renkli Grafik Çiz',
    desc: 'En sevilen meyvelerin renkli grafiğini çiz',
    code: `import matplotlib.pyplot as plt

meyveler = ["Elma", "Çilek", "Muz", "Kiraz"]
oylar = [8, 12, 6, 10]
renkler = ["#ef4444", "#ec4899", "#f59e0b", "#8b5cf6"]

plt.figure(figsize=(6, 3.8), dpi=120)
plt.bar(meyveler, oylar, color=renkler)
plt.title("Sınıfın En Sevdiği Meyveler")
plt.ylabel("Oy Sayısı")
plt.tight_layout()
plt.show()
`
  }
];
