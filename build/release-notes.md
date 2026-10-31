Show Tracker ile senkron artık iki yönlü.

## 0.18.1 ile gelenler

- **Show Tracker'dan okuma:** Diziler sekmesi izlenen bölüm sayısını gösterir, eksik satırlarda izlediklerin işaretlenir. Bunun için Show Tracker'ın güncel sürümü gerekir; eski sürümde bu bölüm sessizce atlanır.
- **Kaldığın yerden devam:** Show Tracker'daki kayıt daha yeniyse oynatıcı oradan devam eder. Kasadaki videolar bu sistemin dışındadır.
- **Düzeltmeler:** sonraki bölüme geçişte eski konumun bildirilmesi ve büyük harfli dizi adlarının eşleşmemesi giderildi.

## İndir

| Sistem | Dosya |
|---|---|
| macOS Apple Silicon | `All-in-One-Downloader-0.18.1-arm64.dmg` |
| macOS Intel | `All-in-One-Downloader-0.18.1-x64.dmg` |
| Windows 10/11 64 bit | `All-in-One-Downloader-0.18.1-setup.exe` |

Uygulama içindeki güncelleme denetimi açıksa yeni sürüm üstte bildirilir. Açılıştan yaklaşık 15 saniye sonra, ardından altı saatte bir kontrol edilir. Hemen kontrol etmek için Ayarlar → Uygulama → Güncellemeleri denetle kullanılabilir. Kurulum kullanıcı düğmeye bastığında başlar.

İndirme/birleştirme araçları ayrıca kurulu olmalıdır:

```bash
brew install yt-dlp ffmpeg
```

Windows:

```powershell
winget install yt-dlp.yt-dlp
winget install Gyan.FFmpeg
```

## macOS'ta ilk açılış

Paket ad-hoc imzalıdır; Apple Developer ID/notarization kullanılmadığında macOS ilk açılışı engelleyebilir. DMG'deki uygulamayı Applications klasörüne taşıdıktan sonra Sistem Ayarları → Gizlilik ve Güvenlik bölümündeki “Yine de Aç” seçeneğini kullanabilirsin.

Windows'ta imza sertifikası olmadığı için SmartScreen uyarısı görülebilir.

Mimari tarama ve geliştirme planı: `DEVELOPMENT_PLAN.md`. Geliştirici ayrıntıları ve kalan testler: `CLAUDE_HANDOFF.md`.
