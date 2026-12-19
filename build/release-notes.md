Modüler çözümleyici mimarisi, akıllı `yt-dlp` güncelleme, derin kaynak keşfi ve performans iyileştirmeleri.

## 0.18.3 ile gelenler

- **Akıllı `yt-dlp` güncellemesi ve strateji zinciri:** Homebrew, `pipx`, `uv`, `pip`, `winget`, `scoop`, `choco` ve bağımsız kurulumları otomatik algılayan paket yöneticisi duyarlı güncelleme eklendi; YouTube `The page needs to be reloaded` ve istemci engelleri için çerezsiz + `player_client` geri dönüş zinciri, 40+ özel platform eşleşmesi ve kısaltılmış URL açma eklendi.
- **Modüler çözümleyici ve `document_start` kancaları:** Çözümleyici `electron/lib/resolver/` altında odaklanmış modüllere ayrıldı; sayfa betikleri çalışmadan önce yüklenen `resolver-preload.js` ile medya prototip kancaları, `URL.createObjectURL(blob)` sentetik HLS/DASH manifest yakalama, açık Shadow DOM, `TextDecoder`, `crypto.subtle.decrypt`, `Hls`/`Shaka`/`dash.js` yakalama ve 2. aşama CDP derin ağ taraması eklendi.
- **Derin statik keşif ve paralel yarış:** Chromium TLS ile 403/429 statik geri dönüşü, WordPress/DooPlay `POST` AJAX, oEmbed, RSS `<enclosure>`/`<media:content>`, `<mux-player>`, hex/yüzde/ters Base64 ve JS string birleştirme çıkarıcıları eklendi; bilinmeyen sitelerde paralel statik + `yt-dlp` yarışı ve başarısızlık takibiyle güncellenen host öğrenmesi eklendi.
- **Doğrulama akışı, çerezli medya analizi ve ekstra araçlar:** Doğrulama isteyen kaynaklara satır içi **Tarayıcıda yakala** / **Yeniden dene** düğmeleri ve host bazlı oturum çerez belleği eklendi; çerezli progresif MP4 akışları aralıklı ISO-BMFF `moov` + pipe `ffprobe` ile analiz edilir; Ayarlar'da JS çalışma zamanı, `streamlink`, `gallery-dl`, `N_m3u8DL-RE` ve yerel YouTube PO Token sunucusu durumu görünür.
- **Hata ve performans düzeltmeleri:** LRU çerez kavanozu önbelleği, ikili medya akışlarında `fetchTextOnce` erken kesmesi, `userscripts` `mtime` önbelleği, boşta `useThroughput` gereksiz yeniden çizim düzeltmesi ve kapanışta bellek/oturum temizliği eklendi (349/349 test).

## İndir

| Sistem | Dosya |
|---|---|
| macOS Apple Silicon | `All-in-One-Downloader-0.18.3-arm64.dmg` |
| macOS Intel | `All-in-One-Downloader-0.18.3-x64.dmg` |
| Windows 10/11 64 bit | `All-in-One-Downloader-0.18.3-setup.exe` |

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
