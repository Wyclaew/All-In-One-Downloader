Kararlılık, yol eşleşmesi, HLS/altyazı güvenilirliği ve arayüz iyileştirmeleri.

## 0.18.2 ile gelenler

- **İndirici kararlılığı:** Duraklatmada zamanlayıcı temizliği ve 1500 ms sonrası `SIGKILL` yükseltmesi, duraklatılmış öğe silme ve format değiştiren yeniden denemede kısmi dosya temizliği ile `AUDIO_LANGUAGE_UNAVAILABLE` hata sınıflandırması eklendi.
- **HLS ve altyazı güvenliği:** `#EXT-X-MEDIA-SEQUENCE` işleme ve şifre çözme öncesi HTML/JSON/blok hizalama doğrulamaları sıkılaştırıldı; altyazı gömme işlemlerinde iptal (`AbortSignal`) desteği ve kasalı videolar için izole geçici dizin temizliği sağlandı.
- **macOS ve Show Tracker düzeltmeleri:** Türkçe karakter/NFD-NFC yol eşleşmesi düzeltildi, yayınlanmamış boş sezonlar gizlendi ve oynatıcı durduğunda Show Tracker ilerleme bildirimi düzeltildi.
- **Arayüz, ayarlar ve performans:** Ayarlarda senkron taslak ve klavye kaydetme kısayolu, kitaplıkta Türkçe arama uyumu ve ses yeniden deneme senkronu, genişletilmiş `Görünüm` menüsü, koleksiyon modalı iyileştirmesi ve sınırlı LRU küçük resim önbelleği eklendi.
- **Dahili kod ve CI:** Userscript regex kaçış hatası düzeltildi (`v4 -> v5`), probe/updater kapanış temizliği güçlendirildi ve `main` dalı için macOS/Windows CI derleme kontrolü eklendi.

## İndir

| Sistem | Dosya |
|---|---|
| macOS Apple Silicon | `All-in-One-Downloader-0.18.2-arm64.dmg` |
| macOS Intel | `All-in-One-Downloader-0.18.2-x64.dmg` |
| Windows 10/11 64 bit | `All-in-One-Downloader-0.18.2-setup.exe` |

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
