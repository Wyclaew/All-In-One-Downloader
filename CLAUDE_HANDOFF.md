# Claude için güncel devir notu — 0.18.3

20 Aralık 2026. Çözümleyici `electron/lib/resolver/*` altında 10 modüle ayrıldı
(`context`, `contracts`, `decoders`, `embeds`, `site-recipes`, `candidate-store`,
`browser-session`, `static-engine`, `browser-engine`, `pipeline`) ve `electron/lib/resolver.js`
geriye dönük uyumlu facade olarak korundu. `electron/resolver-preload.js` (`document_start`),
`electron/lib/ytdlp-strategy.js`, `electron/lib/external-extractors.js`, Chromium TLS
statik geri dönüşü, paralel statik + `yt-dlp` yarışı, host başarısızlık sıfırlaması,
2. aşama CDP taraması, paket yöneticisi duyarlı `yt-dlp` güncellemesi, çerezli ISO-BMFF
`moov`/pipe-`ffprobe`, LRU çerez önbelleği, ikili `fetchTextOnce` erken kesmesi,
`userscripts` `mtime` önbelleği ve `useThroughput` boşta çizim düzeltmesi eklendi;
349/349 test geçti.

## 0.18.2

19 Aralık 2026. İndirici, HLS, altyazı, macOS NFD/NFC yol eşleşmesi, Show Tracker,
userscripts, updater, ayarlar ve küçük resim önbelleği düzeltmeleri ile `ci.yml`
eklendi; 317 test geçti.

## 0.18.1

1 Kasım 2026. `electron/lib/show-tracker-sync.js` Show Tracker `GET /library` verisini
çeker; en yeni `updatedAt` kazanır, kasa dışarıda. 297 test; sahte sunucuyla smoke.
Gerçek Show Tracker ile birlikte henüz çalıştırılmadı. Alttaki 0.18.0 notu tarihçedir.

## 0.18.0

31 Ekim 2026. Yeni: `electron/lib/shows.js` (TVmaze bölüm takibi, Diziler görünümü),
`electron/lib/show-tracker.js` (Show Tracker yerel köprüsüne `127.0.0.1:7423/progress`
raporu; kasa hariç), `vaultEnabled` ayarı. Doğrulama: 274 test, gerçek Electron
`tests/manual/shows-smoke.js` (canlı TVmaze, sahte köprü). Gerçek Show Tracker ile
uçtan uca deneme ve çift yönlü senkron bu sürümde yok. Dosya adı şablonu yapılmadı.

---

# Tarihçe — 0.17.1

26 Ekim 2026. Son kurulum kontrolünde ek bir UI düzeltmesi gerekti: hata
satırının ses/kalite seçicileri eski işin isteği yerine genel ayara dönüyordu.
**0.17.1 bu isteği korur**; gerçek Electron testine İngilizce + 720p korunması
regresyonu eklendi. Satır/iş eşlemesi güncelleme başına indekslenir; büyük bir
kitaplık her satır için baştan taranmaz. Ses seçeneklerinde bitrate/DRC gibi
çıkarıcı ayrıntıları yerine tekilleştirilmiş dil ve orijinal ses adları gösterilir.
0.17.0 etiketi değiştirilmedi; son yama 0.17.1 olarak yayımlandı ve kurulu sürüm doğrulandı.

Bu bölüm günceldir; alttaki 0.16.0 tarihçedir.
Kullanıcının ses seçimi, Hdf/Dizibox aktarımı, geç başlama, kaynak/kitaplık
durum farkı ve oynayan ilerleme çubukları şikâyetleri incelendi.

## Bulunan nedenler ve düzeltmeler

- Hdf Mentalist 8/9 kayıtlarında `Turkish` ve `Original Audio` isimli iki ses
  listesi vardı, LANGUAGE alanları boştu. Seçici etiketlere baktığından varsayılan
  Türkçe sesi indirmiş, ancak yaklaşık 800 MB aktarım sonunda dil kontrolünde
  durmuştu. Artık güvenilir açık adlardan Türkçe/İngilizce tanınır; `Original Audio`
  ayrı **Orijinal ses** seçeneğidir. Orijinalin dili etiketsizse İngilizce diye
  uydurulmaz. HLS/DASH ve yt-dlp seçimleri başka dile sessizce düşmez; doğrulanamayan
  istek açık hata verir. HLS bilinen seçenekler uyuşmuyorsa video aktarılmadan durur.
  Daha düşük ama kalite sınırına uygun bir varyant istenen sesi taşıyorsa seçilebilir.
- Ses seçimi kaynağı yeniden çözümlenmeksizin mevcut master listesinden yapılır;
  her ses değişiminde 45–80 saniyelik sayfa taraması başlatılmaz. Seçimler yeniden
  taramada öğe kimliği/CDN değişse de sayfa ve içerik kimliğiyle korunur.
- Ses hatası olan satırdan dili değiştirip aynı işi yeniden denemek mümkündür.
  Önceki yanlış sesli dosya tekrar tekrar işlenmez; eski dosya korunur,
  `rejectedAudioFilePath` ile ilişkilendirilir. Bu sürüm eski videoya yalnız yeni
  ses ekleyerek onarım yapmaz; yeniden aktarım gerekebilir. Kullanıcı dosyaları
  bu geliştirme turunda onarılmadı veya silinmedi.
- Kaynak/kitaplık eşlemesi dönen CDN URL'sinden ibaret değildir: öğe ve kaynak
  kimliği, ilk adres ve aynı sayfadaki bölüm kimliği kullanılır. Aktif kayıt eski
  hatalı kaydın önüne geçer. Duplicate kontrolü ve toplu indir atlaması da aynı
  kimliği kullanır. Aynı bölümde eski başarısız kayıtlar otomatik silinmez.
- Master'ın ses/altyazı alt listeleri ikinci video olarak sunulmaz. Eski
  katalogdaki kanıtlanmış rendition satırları da açılışta ayıklanır; indirme
  kayıtları/dosyaları korunur. Tek videolu kaynakta gereksiz üst indirme/ses/kalite
  takımı gizlendi. Hatalı satırdaki çift indir/yeniden dene ve kayıp dosyadaki
  çift indir düğmeleri giderildi. Hata açıklaması kaynak satırında da görünür.
- İlerleme iletileri deneme kimliği ve sıra numarası taşır. Eski denemenin %99'u
  yeni denemeye taşınmaz, işleme aşaması eski aktarım iletisiyle ezilmez. Ana çubuk
  parçaların anlık doluluğunu değil bütün videonun ilerlemesini gösterir.
- İlk küçük metadata isteğinin bağlantı bütçesi sonraki işi tek kanala sıkıştıramaz.
  Aynı sunucudaki eşzamanlı HLS işlerine en çok 16 ortak istek izni verilir; iş
  başına bağlantı ayarı ve 429/Retry-After geri çekilmesi korunur. Boşta kalan
  eski ceza sonraki işi sürekli yavaşlatmaz. İnternet hattı hızını doldurma
  garantisi verilmez; canlı CDN hızının kontrollü önce/sonra karşılaştırması yok.
- ECONNRESET gibi geçici kopmalarda aynı manifest ve parça günlüğüyle devam edilir.
  İkinci kopmada tüm sayfayı yeniden çözümleyip dönen CDN adresi nedeniyle sağlam
  parçaları kaybetme davranışı kaldırıldı. Süresi dolmuş bağlantılar yine yenilenir.
- yt-dlp ses filtresi artık sıkıdır. Kaynağın doğruladığı tek sesin dil etiketi
  çıktıda kaybolduğunda bu seçim kanıtı saklanır; karşıt Türkçe etiketi İngilizce
  diye değiştirilmez. Native/FFmpeg yolları bilinen ses adı ve dilini çıktıda korur.
- DiziBox'ta 720p istenip yalnız 1080p mevcut olduğunda eski belirsiz hata yerine
  mevcut kaliteler ve seçim önerisi gösterilir. Yükseklik bilgisi eksik geçerli
  video varyantları, başka etiketli varyant var diye elenmez; yalnız ses içeren
  varyant video diye seçilmez.

## Doğrulama

- **265/265 test, 0 skip**; typecheck/build başarılı. Yeni testler gerçek AAC
  paketleri ve 400/600 Hz ayrı seslerle doğru kanalın seçildiğini, orijinalin
  İngilizce diye etiketlenmediğini, strict dil reddini, deneme/sıra numaralarını,
  CDN değişiminde aynı işin bulunmasını ve ağ kurtarmada manifestin korunmasını
  doğrular. Log `/tmp/aio-017-full.log`.
- Gerçek Electron `transfer-ui-smoke.js`: eski CDN'ye ait çalışan kayıt kaynakta
  görünür; eski ilerleme yok sayılır; toplam çubuk; rendition ayıklama; tek retry;
  seçilen orijinal sesin motora ulaşıp gerçek medya araçlarıyla tamamlanması;
  aynı kayıt, eski dosyanın korunması, 1000 px pencere ve sıfır renderer hatası.
  Log `/tmp/aio-017-transfer-ui.log`, görsel `/tmp/aio-017-transfer-ui.png`.
- Genel UI smoke: ses seçimi gezinmede korunur ve kuyruğa aynen ulaşır; koleksiyon
  sırası/1000 px kaynak ekranı/sıfır renderer hatası. `/tmp/aio-017-ui-general.log`.
- Canlı Hdf Mentalist 8: Orijinal ses seçilerek **618.902 bayt / 15,015 sn**
  örnek indirildi ve yerel FFmpeg ile mux edildi; artık tek video adayı.
  `/tmp/aio-017-hdf-original.log`.
- Canlı Dizibox Mentalist 6: kaynağın varsayılan sesiyle **530.192 bayt / 10,031 sn**
  örnek indirildi ve mux edildi. `/tmp/aio-017-dizibox-sample.log`.
  İki canlı sonuç da **tam bölüm indirme testi değildir**. İlk çözümleme Hdf'de
  yaklaşık 52 sn, Dizibox'ta 80 sn sürdü; bu rakamlar aktarım başlama süresi veya
  indirme hızı olarak sunulmamalı. Üyelik/DRM/erişim kapıları aşılmadı.
- Yeni helper'lar: `media-catalog.js`, `src/download-state.ts`, `AudioSelect.tsx`.
  Yeni test: `download-state.test.js`, `tests/manual/transfer-ui-smoke.js`.

## Yayın ve kurulum doğrulaması tamamlandı — 29 Ekim 2026

- Kaynak **`545a59b`**, `main` ve annotated **`v0.17.1`** GitHub'da.
  [0.17.1 kararlı yayını](https://github.com/Wyclaew/All-In-One-Downloader/releases/tag/v0.17.1)
  public: draft=false, prerelease=false. Mac arm64/x64 ZIP+DMG, Windows installer
  ve iki güncelleme manifesti mevcut.
- [Release workflow 40353504921](https://github.com/Wyclaew/All-In-One-Downloader/actions/runs/40353504921)
  başarılı; Mac/Windows test, typecheck, build ve yayın doğrulaması tamamlandı.
  Yerel son tam tur **265/265, 0 skip**; ek UI regresyonu, hata satırındaki önceki
  İngilizce ve 720p seçiminin genel auto ayarına dönmediğini doğrular.
  Loglar `/tmp/aio-0171-full.log`, `/tmp/aio-0171-transfer-ui.log`.
- Gerçek updater, izole profil ile **0.17.0 → 0.17.1**, `phase=available`,
  `automatic=true` verdi. Log `/tmp/aio-0171-update-smoke.log`.
- 26 Ekim'de önce 0.17.0 yerel paketi uygulamanın üzerine kurulmuştu. Aradaki
  son UI düzeltmesi 0.17.1 olarak yayımlandı. **29 Ekim devamında kullanıcının
  `/Applications/All in One Downloader.app` paketi zaten 0.17.1 olarak bulundu.**
  Bu son güncellemeyi hangi adımın kurduğu bu tur gözlenmedi; benim 29 Ekim'de
  yeniden paket değiştirdiğim söylenmemeli. Gereksiz yeniden kurulum yapılmadı.
- Kurulu arşivdeki **54 uygulama kaynak dosyası**, yayımlanmış tam `545a59b`
  commit'iyle; **3 renderer çıktısı** yerel 0.17.1 build'iyle bayt olarak aynı.
  Paket kimliği/sürümü ve deep/strict codesign geçti. Kaynak kayıtları:
  `/tmp/aio-0171-package-verification.json`,
  `/tmp/aio-0171-installed-verification.json`. GitHub ZIP'in SHA512'si bu yerel
  kontrol kapsamında doğrulandı diye iddia edilmemeli.
- Gerçek masaüstünde uygulama açıldı: ana sayfa/kitaplık **31 indirme kaydı**,
  **26 kaynak ve 26 öğe**, etkin indirme yok. Bunlar 26 Ekim kurulumundaki 20/21
  kayıttan farklı; arada kullanıcı verileri değişmiş. Eski yedeğe geri dönülmedi,
  yeni kayıtlar değiştirilmedi. Ayarlar sürüm alanı bu CUA okumasında `v …`
  gösterdi; arayüzde açıkça 0.17.1 yazısı görüldü denmemeli. Sürüm kurulu paket
  içeriğinden ve kaynak karşılaştırmasından doğrulandı.
- Mentalist 8 ve 9'un **mevcut tamamlanmış yerel dosyaları** ffprobe ile yalnız
  ses metadata'sı açısından okundu: istek `original`, kayıt `en`, ses izi
  `eng`. Bu, dil etiketini doğrular; konuşmayı dinleyerek dil tanıma veya her
  sahneyi/kareyi tarama testi değildir. Dosyalar bu tur yeniden indirilmedi,
  değiştirilmedi veya oynatılmadı.
- 0.17.0 kurulumu sırasında alınan 0.16.0 geri dönüş paketi ve eski kütüphane
  yedeği `/Applications/.aio-install-tkundenq/` altında durur. Bunlar tarihî
  yedektir; kullanıcının güncel 31 kaydı üzerine otomatik geri yüklenmemeli.
  0.17.1 için hazırlanmış ama bu tur kullanılmamış paket
  `/Applications/.aio-install-zdgov8e4/incoming.app` konumunda kalmıştır.

Tam bölümün bütünlüğü ve değişken CDN hızında uzun süreli dayanıklılık için yeni
bir canlı uçtan uca test yapılmış değildir. Kısa canlı örneklerin sınırı yukarıda
belirtilmiştir. Güncel kaynak ve kurulum için bu bölüm esas alınır.


---

# Tarihçe — 0.16.0

26 Ekim 2026. Kullanıcı kalan geliştirmelerin tamamlanmasını ve kararlı sürümün
mevcut uygulamasının üzerine kurulmasını istedi. Bu tur güvenilirlik ve kitaplık
kullanımına odaklandı; önceki0.15.0 özellikleri korunuyor.

## Değişiklikler

- **Toplu dizi/bölüm düzenleme:** Kitaplıkta seçilen videoların koleksiyon adı,
  sezonu ve bölüm numaraları düzenlenebilir. Alanı koru/ata/temizle ayrı seçim;
  başlığa doğal sıralama, mevcut bölüm sırası veya eklenme sırası kullanılabilir.
  Kaydetmeden önce önizleme zorunlu, stale revision reddedilir. Son düzenleme
  geri alınabilir; arada değişen metadata üzerine eski değer yazılmaz.
  Dosya adı/yolu, içerik, kasa veya indirme durumu değiştirilmez. Koleksiyon
  adıyla arama Home ve Library'de çalışır.
- **Kitaplıktan video zamanlama kontrolü:** `⋯ → Videonun zamanlamasını kontrol et`.
  Oyuncu açılmaz; mevcut sınırlı paket analizcisi kullanılır. Aynı anda en çok
  iki dosya,120sn/96MiB çıktı sınırı. Modal kapanınca veya uygulama çıkınca iptal.
  Sonuç ancak kayıt/dosya hâlâ aynıysa kaydedilir. Eşzamanlı AAC/görüntü boşluğu
  ile tek başına normal olabilen VFR kareleri ayrılır. Dosya değiştirilmez.
  ffprobe için yalnız yerel protokol ve medya demuxer izinleri var; video diye
  sunulan yerel bir manifest uzak ağa istek yaptıramaz.
- **İptal güvenilirliği:** Native tek/paralel dosya aktarımında AbortSignal
  taşınmıyordu; artık başlık/gövde/faz sınırında iptal yazıcıları kapatıyor.
  İptalden sonra partial hash'i değişmiyor; doğrulanan kısımdan devam testi geçti.
- **DASH kalan süre:** Çok dönemli videolarda sadece şu anki dönemin ETA'sı
  gösteriliyordu. Toplam kalan dönemler ve ölçülen aktarım dikkate alınıyor;
  ısınma/durma sırasında sayı uydurulmuyor. Mevcut15sn socket hareketsizlik
  kontrolünün gövde başladıktan sonra da çalıştığı fixture ile doğrulandı.
- **Çerez dosyalarının yaşam döngüsü:** Yeni dosyalar profil karmalı özel OS temp
  kökünde, sahiplik işaretiyle,0700dizin/0600dosya olarak oluşur. Kitaplık
  referansı, önbellek veya aktif iş lease'i varsa silinmez. Devredilen sonuç
  için15dk pay, en çok32cached export/512managed dizin; başlangıç/periyodik/çıkış
  temizliği var. Startup sweep'ten önce library referansları yüklenir.
  Resolver giriş/capture ve downloader/native transfer lease'leri tüm süreyi
  kapsar. Eski/sahipsiz yollar, yabancı içerik ve symlink'ler temizlenmez.
  Yarım kayıt, kilitli dosya ve geçici Windows dizin silme hatası yeniden denenir.
  Yeni plaintext cookie dosyaları userData yedeklerine eklenmez.
- **Eşzamanlı aynı ad koruması:** Native indirmelerde hedef ad atomik `.aio-owner`
  işaretçisiyle işe ayrılır. Duraklatma/yeniden açılışta aynı iş devam eder; başka
  dil/kalite işi ayrı ad alır. Yabancı/başka işe ait işaretçi ve mevcut kısmi dosya
  sahiplenilmez. İptal yalnız kendi hedefini temizler, başarı işaretçiyi kaldırır.
  yt-dlp ad şablonuna kararlı iş karması eklenir; ses/video/altyazı ara dosyaları
  da ayrılır. Eski yt-dlp partial adları yeni adla otomatik taşınmaz; varsa eski
  yarım dosya korunur ve ilk yeni sürüm denemesinde yeniden aktarım gerekebilir.
- **MKV tanısı:** Sabit paket süresinin arkasına saklanan DTS/PTS sıçramaları
  artık ses boşluğuyla birlikte aranır. DTS önceliği B-kare sıralamasını ayrı
  tutar; farklı timestamp saatleri karıştırılmaz. MP4/MKV gerçek araç fixture
  testi ve normal B-kare sırası testi geçti.
- **Yeniden tarama oturumu:** Kaynak maddeleri kaldırılmadan önce önceki cookie
  jar tutulur; ağ hazırlığı ve export dahil tüm akış sonunda lease bırakılır.
- **Kuyruk tercihi:** Otomatik başlatma kapalıyken tema gibi bir ayarı değiştirmek
  veya uygulamayı açmak sırayı istemeden başlatmaz. Açıkça başlat/sürdür çalışır.
- **Kapanış:** Yeni sürüm SIGTERM/SIGINT için normal quit/pause/flush/lock yolunu
  kullanır; sonraki güncellemelerde süreçler ve kitaplık daha güvenle kapanır.

## Doğrulama

- Son tam tur **254/254 geçti, 0 skip**; typecheck/build/whitespace başarılı.
- Transfer alt grubu37/37; cookie alt grubu21/21; collections5/5. Bunlar ortak
  test sayısına dahildir; toplayıp ayrı toplam diye gösterilmemeli.
- Gerçek Electron collections smoke: karışık adları koruma, doğal bölüm sırası,
  önizleme, kaydetme, geri alma, değişmeyen dosya yolları,1000×620pencere ve
  klavye odağı;0renderer hatası.
- Gerçek Electron media-health smoke: sentetik eksik ses/görüntü aralığı bulundu,
  özet kaydedildi, dosya yolu aynı,0dış ağ isteği, uygun modal boyutu/0renderer.
- Gerçek main IPC smoke: kaynak iptal/tekrar, metadata kimliği, rota değiştirme,
  duplicate/yedek ve otomatik başlatma kapalıyken ayar değişiminde queued kalma.
- Gerçek Chromium resolver fixture paketi managed capture değişiminden sonra
  geçti: nested/POST/runtime cookie, farklı oturumlar, typed HLS/DASH ve sınırlar.
- Son canlı Dizibox/Hdf denemesi bu tur başarılı olmadı: Chromium
  `ERR_CONNECTION_CLOSED`, yaklaşık 46,5 sn, sıfır aday/aktarılmış segment. Aynı
  anda bağımsız direct kontrol iki sitede TLS timeout, GitHub API üzerinde DNS
  timeout verdi. Resolver gerilemesi kanıtlanmadı; bu tur yeni başarılı örnek
  video iddia edilmemeli. Loglar `/tmp/aio-0160-dizibox-live.log` ve
  `/tmp/aio-0160-hdf-live.log`. Geçici oturumlar temizlendi.
- İlk eşzamanlı geliştirme turunda queue fixture20sn yerel bekleme sınırına
  takıldı; kod dondurulduktan sonra tekli tekrar ve iki ortak247test turu geçti.
- Mentalist dosyası bu tur eski konumunda yoktu; yeni analizcinin gerçek kullanıcı
  dosyasında yeniden42boşluk bulduğu söylenmemeli.42boşluk önceki0.15.0 araştırma
  bulgusudur. Yeni özellik gerçek araçlarla sentetik benzer boşlukta doğrulandı.

## Kalan sınırlar

Canlı kayıt, büyük listelerde sanallaştırma, doğrulanmış CDN alternatifi ve diğer
uzun vadeli işler [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md) içindedir. Bütün
siteler/DRM/üyelik için koşulsuz garanti verilmez. Gerçek parmak iziyle insan
kabul testi bu tur yapılmadı; mevcut Secure Enclave yolu değiştirilmedi.
Mevcut Mentalist dosyası onarılmadı, kullanıcının videoları değiştirilmedi.

## Dosyalar ve tekrar kontrolleri

Yeni: `collections.js`, `cookie-files.js`, `media-inspection.js`, `download-targets.js`,
`CollectionEditor.tsx`, `MediaHealth.tsx` ve ilgili testler.
`npm test`, `npm run typecheck`, `npm run build`.
Electron: `tests/manual/collections-smoke.js`, `media-health-smoke.js`,
`source-lifecycle.js`, `resolver-fixtures.js`.
Loglar: `/tmp/aio-016-release-tests.log`, `/tmp/aio-016-final-fixes.log`, `/tmp/aio-016-source-final.log`,
`/tmp/aio-016-collections-final.log`, `/tmp/aio-016-media-ui.log`,
`/tmp/aio-016-resolver-fixtures.log`. UI görselleri:
`/tmp/aio-collections-preview.png`, `/tmp/aio-media-health-ui.png`.

## Yayın ve yerel kurulum tamamlandı

- Kaynak commit **`8f3f873`**, `main` ve annotated **`v0.16.0`** GitHub'a gönderildi.
  [0.16.0 stable yayını](https://github.com/Wyclaew/All-In-One-Downloader/releases/tag/v0.16.0)
  public; draft=false, prerelease=false. Mac arm64/x64 ZIP+DMG, Windows installer
  ve iki otomatik güncelleme manifesti mevcut.
- [Release workflow 40298615462](https://github.com/Wyclaew/All-In-One-Downloader/actions/runs/40298615462)
  başarılı: iki platform typecheck/test/build, paketler ve yayın öncesi manifest
  doğrulaması tamamlandı. Yerel test adedi **254/254, 0 skip**; CI test adetleri
  burada ayrıca sayılmadı.
- Gerçek updater, izole profil ile `0.15.0 → 0.16.0`, `phase=available`,
  `automatic=true` verdi. Log `/tmp/aio-016-update-smoke.log`.
- Kullanıcının **`/Applications/All in One Downloader.app` uygulaması 0.15.0'dan
  0.16.0'a güncellendi ve açıldı.** Eski uygulama menüdeki Çık ile normal kapandı;
  paket değiştirmeden önce ana sürecin kapandığı doğrulandı. Yerel arm64 paket,
  yayımlanan tam `8f3f873` kaynağından üretildi; kullanıcı tekrar indirmedi.
- Paket içindeki **53 uygulama kaynak dosyası + 3 renderer çıktısı** kaynak
  commit/build ile bayt olarak eşleşti. Paket kimliği/sürümü ve deep/strict
  codesign doğrulandı. GitHub ZIP'i kurulmadı; onun arşiv SHA512'si yerel kuruluma
  aitmiş gibi raporlanmamalı. Native helper promptsuz
  `available=true, backend=secure-enclave` verdi; parmak iziyle insan kabul testi
  yapılmadı, kasa açılmadı veya yeniden enroll edilmedi.
- Gerçek masaüstünde CUA ile açılış, **Ayarlar v0.16.0** ve ana sayfa/Kitaplık19
  görüldü. Kurulum sonrası dosya kontrolü: **19 indirme, 24 kaynak, 29 öğe**;
  ID'ler, video yolları, başlık/indirme durumları ve temel
  indirme/dil/altyazı/vekil/kasa tercihleri önceki kütüphane ile aynı. 41 izleme
  imi ve 3 izlenen kaydı korunuyor. Son arayüz kontrolü sırasında bir imin
  `at/seen` alanları ilerledi; tüm izleme değerleri birebir aynı kaldı denmemeli.
  Bu güncel değerler eski yedekle geri alınmadı. Kullanıcı
  videoları değiştirilmedi, silinmedi veya test amacıyla oynatılmadı.
- Önceki 0.15.0 paket ve özel kütüphane yedeği geri alma için
  `/Applications/.aio-install-pfxx6wx5/previous-bundle` ve aynı klasörde
  `library-before.json` konumunda korunuyor. Kurulum kaydı
  `/tmp/aio-installed-0160.json`; paket doğrulama kaydı
  `/tmp/aio-016-package-verification.json`.

Alttaki 0.15.0 bilgileri tarihçedir; güncel kaynak/yayın/kurulum için bu bölüm
esas alınır. Uzun vadeli planın tamamı bitmiş veya tüm siteler doğrulanmış değildir.

---

# Tarihçe: 0.15.0

# Claude için güncel devir notu — 0.15.0

25 Ekim 2026. **Önce bu bölümü oku; alttaki 0.14.1 kaydı tarihçedir.**
Kod tamamlandı, `main` ve annotated `v0.15.0` etiketi GitHub'a gönderildi.
Kaynak commit: `9747215`. Mac, Windows ve yayın doğrulama işleri başarılı.
[0.15.0 yayımlandı](https://github.com/Wyclaew/All-In-One-Downloader/releases/tag/v0.15.0).

## Yayın ve kullanıcının Mac’ine kurulum

- [Release workflow 40202364168](https://github.com/Wyclaew/All-In-One-Downloader/actions/runs/40202364168)
  tamamlandı: Mac arm64/x64 paketleri, Windows paketi ve manifest/paket doğrulaması
  başarılı. CI test adetleri bu turda uzaktan log alınırken ağ zaman aşımına
  uğradığı için yazılmadı; yerel221/221 sayısı CI sayısı diye kullanılmamalı.
- Yayın public/stable: draft=false, prerelease=false; Mac arm64/x64, Windows
  ve iki güncelleme manifesti hazır. `tests/manual/update-smoke.js 0.14.1 0.15.0`
  gerçek updater ile `available`, `latest=0.15.0`, `automatic=true` verdi.
- Kullanıcı yeni sürümü mevcut uygulamasının üzerine kurmamı açıkça istedi.
  `/Applications/All in One Downloader.app`0.14.1’den **0.15.0’a güncellendi**
  ve başlatıldı; çalışan ana süreç doğrulandı. Kurulumdan önce aktif indirme
  yoktu (19tamamlanmış kayıt). Installer yalnız uygulama paketini değiştirdi;
  kitaplık/kasa/indirme dosyaları taşınmadı veya silinmedi.
- GitHub ZIP indirmesi bu ağda çok yavaş ilerledi. Kurulum için aynı yayımlanmış
  `9747215`kaynağından yerelde hazırlanan arm64paket kullanıldı. **52uygulama ve
  renderer dosyası** kaynak commit/yerel build ile bayt olarak aynı; package
  identity/version ve deep/strict codesign geçti. Native helper promptsuz
  `available=true, backend=secure-enclave` döndürdü. Yayımlanmış ZIP'in SHA512'si
  bu kurulum için doğrulandı denmemeli; o ZIP kurulmadı.
- Önceki uygulama geri alma için
  `/Applications/.aio-install-kep3pi57/previous-bundle`konumunda korundu.
  Kurulum kaydı `/tmp/aio-installed-0150.json`.
- Mac kilitliydi; CUA arayüz doğrulaması “Mac is locked” ile durdu. Kilit
  aşılmaya çalışılmadı. Dosya sürümü, imza ve çalışan süreç doğrulandı;
  **kullanıcının gerçek masaüstündeki son ekran insan kontrolü bekliyor**.
  İzole Electron arayüz testleri yukarıdaki sürümde başarılıydı.

## Kullanıcının son istekleri ve sonuç

- **İndirme başına ses dili:** Kaynaklar ekranında çözünürlüğün yanında Türkçe,
  İngilizce ve kaynağın sesi seçiliyor. Tek video, kaynak grubu ve toplu seçim
  ayrı yönetiliyor. Tercih sayfalar arasında korunuyor, her işe kopyalanıyor;
  genel ayarın değişmesi başlamış veya sıradaki tercihi değiştirmiyor.
- **Yanlış dublaj:** Gerçek çıktı dili ve istenen dil ayrı gösteriliyor.
  `audioWarning` kalıcı. Elle seçilen dilin dosyada olmadığı biliniyorsa farklı
  dublaj done sayılmıyor; geçerli dosya `pendingFilePath` olarak korunuyor.
  Etiketsiz ses İngilizce/Türkçe diye uydurulmuyor. Türkçe ve İngilizce remux
  gerçek AAC paket hashleriyle doğrulandı. Bilinen çözünürlük sınırı aşılmıyor;
  `[height<=?cap]` yalnız yüksekliği bilinmeyen formatı ayrıca kabul ediyor.
- **Dizibox:** Statik tarama gereksiz yardımcı betikleri bekleyerek tarayıcı
  süresini tüketiyordu; ayrıca bütün iframe navigasyonları tek yenileme sayacını
  dolduruyordu. Belge önceliği, sınırlı statik aşama, asıl oynatıcı iframe'ine
  öncelik, frame+aynı URL sayacı, çerez eşitleme iframe'lerini alternatif
  oynatıcı sanmama ve geç manifest için sınırlı ek süre düzeltildi.
- **E-posta/parola:** Ayarlar → Site hesapları. Profil ve site izinleri yalnız
  Electron safeStorage ile şifreli `site-accounts.enc` dosyasında tutuluyor;
  plaintext/basic_text backend reddediliyor. Parola sadece IPC girdisi;
  kitaplık, durum yanıtı ve tanılama raporunda yok. Tam HTTPS origin başına
  giriş/kayıt ayrı izinli. Gerçek erişim gereksiniminde standart form veya
  tanınan hesap bağlantısı işleniyor. CAPTCHA, kod, koşullar, ek kişisel bilgi,
  ödeme ve parola değiştirme gerektiğinde kullanıcı tamamlıyor. Gerçek hesap
  oluşturulmadı; sadece yerel fixture hesap bilgileriyle test edildi.
- **Touch ID etkinleştirme:** Ad-hoc helper, provision edilmiş entitlement
  gerektiren DP Keychain kaydında -34018 alabiliyordu; sensör kontrolü başarılı
  olsa da kayıt bozulabiliyordu. Yeni yöntem Secure Enclave P256 ECDH + HKDF +
  AES-GCM kullanıyor. Yerelde yalnız cihazca şifreli anahtar blob'u ve şifreli
  envelope var; gerçek özel anahtar işlemi `biometryCurrentSet` ile korunuyor.
  Şifreyle açıp yeniden etkinleştirme görünür. Mimari ve sınırlar:
  [BIOMETRIC_STORAGE.md](electron/native/BIOMETRIC_STORAGE.md).
- **VPN seçimi:** Direct işler için yt-dlp'ye açık boş proxy argümanı veriliyor;
  yardımcı araçların ortamından proxy/bypass değişkenleri temizleniyor. Native
  HTTP, HLS, DASH ve host bütçeleri rota bazında ayrı. Kaynak ağını değiştirmek
  bağlı işleri duraklatıyor ve yeni ağda tekrar çözümlüyor. Tor'u arkada açık
  tutmak direct işin seçimini değiştirmiyor. Sistem genelindeki VPN'in OS
  rotasını uygulamanın aşacağı iddia edilmiyor.
- **Oynatıcı:** Her yeni dosya/bölüm açılışında altyazı OFF. Örtüşen altyazılar,
  async seçim/OFF yarışı, gecikme sıfırlama, gerçek çoklu ses, ses gecikmesi,
  konum/hız/pause koruyan remux, klavye/focus/seek ve sonraki bölüm kontrolleri
  düzeltildi. Tampon/kare istatistikleri, tekrar açma ve açıkça başlatılan paket
  zamanlama tanısı eklendi.
- **Aktarım:** Açık sonlu DASH VOD (Template/Timeline/List/range, ayrı ses,
  uyumlu çok dönem, hash ile devam), sunucu+rota bazında uyarlanan parça sayısı,
  güçlü partial/range/validator denetimi. FFmpeg parça atlayıp 0 ile çıksa bile
  eksik dosya başarı sayılmıyor. HTTP CONNECT/abort socket yarışları ve host
  bütçesinde son bekleyenin iptalinden sonraki kuyruk kilidi giderildi.
- **Günlük kullanım:** FIFO, sırada öne alma, kalite+ses bazında duplicate
  kontrolü, doğru bulk adet, disk azlığında partial'ı koruyan duraklama,
  8 özel kitaplık snapshot'ı/rolling last-good/bozuk orijinali koruyan kurtarma,
  araçların bulunması ile çalışabilirliğini ayıran sağlık denetimi.
- **Keşif/metadata:** Typed uzantısız kaynaklar, HTML base/data-setup, Shaka,
  JSON-LD graph, göreli API yanıtları, sınırlı Packer çözümü; nested HLS leaf'in
  kalite/ses grubunun probe→recovery→indiricide korunması. IP engeli, üyelik,
  CAPTCHA, DRM ve sıradan ağ arızası ayrı açıklanıyor. Ek curl backend eklenmedi.

## Doğrulama — 0.15.0

- Son ortak yerel tur: **221/221 geçti, 0 skip**, yaklaşık 6.6 saniye.
  Typecheck, renderer build ve whitespace kontrolü geçti.
- Gerçek Electron UI: tek dizi/3 bölüm; site hesabı ayarları; Türkçe seçimin
  sayfa değişiminde korunması ve kuyruk işine ulaşması; 1000px kaynak düzeni;
  0 renderer hatası. Görüntüler `/tmp/aio-ui-smoke-results/`.
- Gerçek main IPC: kaynak iptal/tekrar/durdur, metadata kimliği, redaction,
  ağ değişiminde pause, duplicate adet ve yedek dosyası doğrulandı.
- Gerçek yerel HTTPS hesap testi: giriş ve kayıt POST'ları, tanınan hesap
  bağlantıları, exact-origin/redirect/tek deneme koruması; 8 ek gereksinim
  fixture'ında parola doldurmama; 0 dış ağ isteği ve 0 renderer hatası.
- Gerçek Electron oynatıcı: iki ses yaklaşık 441/883Hz; her açılışta OFF,
  altyazı overlap/async yarışı, konum/hız/pause koruyan remux, next OFF, küçük
  pencere ve sentetik eşzamanlı ses/görüntü boşluğunun tanısı geçti.
- Touch ID: arm64/x64 derleme ve codesign geçti. Bu Mac'te yeni ephemeral
  Secure Enclave blob'un restore edilmesi, şifreleme turu, değiştirilmiş
  ciphertext'in reddi ve `interactionNotAllowed` bağlamında korunan ECDH'nin
  engellenmesi doğrulandı. **İnsan parmak iziyle gerçek etkinleştirme/açma
  yapılmadı.** Kullanıcının kasası veya kayıtlı Keychain anahtarı okunmadı.
- Ses: Türkçe ve İngilizce gerçek çift sesli AAC paketleri kaynakla aynı;
  eksik manuel dilin yanlış dublajla done olmaması test edildi. Gerçek offline
  yt-dlp, 720 sınırında unknown/720/1080 formatlarını doğru ayırdı.

### Güncel canlı Dizibox sonuçları

Hesap ve VPN kullanılmadan:

- `https://www.dizibox.live/3-body-problem-1-sezon-1-bolum-izle/` yaklaşık
  20.9 saniyede HLS buldu. Kendi motoruyla 2 segment MP4:
  **3.244.677 bayt / 6.089389 saniye**.
- `https://www.dizibox.live/the-mentalist-1-sezon-6-bolum-izle/` yaklaşık
  16 saniyede HLS buldu. Normal 45 saniyelik ayarla 2 segment MP4:
  **530.192 bayt / 10.03102 saniye**, yaklaşık 19.7 saniye toplam.
- Örnekler silindi. Bir ara 18/36 saniyelik kısa bütçe denemesi Mentalist'te
  timeout oldu; site/ağ gecikmesi devam edebilir. Tam bölüm ve her link için
  koşulsuz başarı iddiası yok.

## Mentalist'teki takılma — bulunan neden, onarılmayan dosya

Kullanıcı isteğiyle salt okunur incelenen dosya:
`~/Downloads/Everything Downloader/The Mentalist 1.Sezon 6.Bölüm.mp4`
(diskte Unicode NFD ad olabilir). 723.799.695 bayt, 2630.008 saniye,
1080p H264/AAC, 58.017 video karesi, İngilizce AAC.

**42 eşzamanlı ses/görüntü boşluğu** saptandı: normal video örneği yaklaşık
0.0417 saniyeyken bu örnekler 5.046711 saniye; AAC 5.016–5.039 saniye.
İlkleri 60.018, 110.068, 185.143, 235.193; sonuncu 2612.568 saniyede.
Yaklaşık 210 saniye medya eksik. DTS görünürde bitişik; mux boşluğu önceki
sample süresine yazmış. Tam FFmpeg decode 0 exit/0 warning verdi: decode
başarısı eksik içerik olmadığını kanıtlamıyor.

Public Molystream manifesti 526 adet yaklaşık 5.005 saniyelik parça içeriyor.
Parça 0..11 alınabiliyor; 12'nin ilan edilen CDN hostu `db4.77777846.xyz`
1 bağlantıyla da tekrarlı TLS ECONNRESET verdi. Bu ilk eski boşlukla eşleşiyor.
Eski remote FFmpeg'in erişilemeyen parçayı atlayıp başarı vermesi güçlü
kök neden açıklaması; eski aktarım logu yok, kesin tarihsel kanıt denmemeli.
Başka ilan edilmiş CDN hostunda aynı yolu deneme HTTP200 başlığı verdi ama
20 saniyede 3.117.228 bayttan yalnız 77.784 bayt geldi; ayna doğrulanmadı.
**Mevcut kullanıcı dosyası onarılmadı/değiştirilmedi.** Yeni ilk 2 segment
örneği, eski 12. parçanın alındığını da kanıtlamaz. Eksik içeriği yalnız zaman
çizelgesini kısaltarak onarılmış gibi gösterme. Güvenilir alternatif kaynaktan
veya doğrulanmış tüm parçalardan ayrı yeni dosya oluşturmak sonraki iş.

Geçici araştırma: `/tmp/aio-mentalist-source.cjs`,
`/tmp/aio-mentalist-{source,embed,retry}.log`, `/tmp/aio-mentalist-decode.log`.
`aio-mentalist-investigation-*` içindeki `source-private.json` çalışma token/
çerez dosyası yolları içerebilir; Git'e veya paylaşılabilir rapora koyma.

## Hız sorunu — doğrulanan sınır

Kullanıcının etkin 4 işinde useProxy=false, rateLimit boş, concurrency=6,
connections=6; gözlenen hızlar yaklaşık 30–85KB/s idi. Süreçlerde explicit
proxy argümanı yoktu. TCP örneğinde 15 bağlantı, 0 loopback proxy ve 0 Tor
portu görüldü. **Yavaşlığın Tor'a gitmekten kaynaklandığı doğrulanmadı.**
macOS'te WPAD/PAC keşfi açıktı; yeni explicit direct tercihi yardımcı araçların
bu otomatik seçimini kapatıyor. Kontrollü çalışan proxy yanında iki doğrudan
transfer byte-exact bitti ve proxyye ilave veri 0 oldu. Kullanıcının gerçek
YouTube hızında sürüm sonrası artış henüz ölçülmedi. yt-dlp2026.08.19, Deno ve
Node vardı; aynı public YouTube URL'sinde direct metadata uyarısız/0 exit,
55 format verdi. Bu örnekte JS runtime eksikliği bulunmadı.

## Kalan işler / devam

1. Bu cihazda yeni sürümle insan parmak izi kullanarak kasayı şifreyle aç →
   Touch ID'yi yeniden etkinleştir → kilitle → Touch ID ile aç kabul testi.
2. Mentalist'in eksik CDN parçalarını doğrulanan bir yoldan alıp ayrı dosyada
   yeniden oluşturma; mevcut dosyayı koruma.
3. Kullanıcının asıl çoklu YouTube indirmelerinde toplam hız/CDN yanıtlarını
   ölçme; native direct testini gerçek internet hız artışı diye sunmama.
4. Referanslı çerez temizliği, canlı kayıt, büyük kitaplık ve diğer yol haritası
   işleri [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md) içinde. Önceki 21 + bu tur
   39 iyileştirme başlığı var; ayrı 60 büyük özellik iddiası değildir.
5. Gerçek üyelik/DRM/insan doğrulaması atlatılmadı. Genel çözümleyici, izinli
   hesap oturumu ve açık yayın desteği geliştirildi; koşulsuz her site garantisi yok.

## Tekrarlanabilir kontroller ve günlükler

`npm test`, `npm run typecheck`, `npm run build`.
Electron: `tests/manual/resolver-fixtures.js`, `source-lifecycle.js`,
`site-accounts-smoke.js`, `player-smoke.js`, `ui-smoke.js`.
Günlükler: `/tmp/aio-final-all.log`, `/tmp/aio-final-ipc.log`,
`/tmp/aio-final-accounts.log`, `/tmp/aio-player-final.log`, `/tmp/aio-audio-ui.log`,
`/tmp/aio-dizibox-tests.log`, `/tmp/aio-dizibox-fixtures.log`,
`/tmp/aio-dizibox-mentalist-default.log`.
Testler ayrı geçici profil kullanır. Gerçek tarayıcı çerezi/kasa açılmaz; bu tur
kullanıcı izniyle yalnız ilgili gerçek video ve kitaplıktaki ilgili indirme/ağ
tercihleri salt okunur incelendi. Ürün verisi veya çalışan indirmeler değiştirilmedi.

---

# Tarihçe: yayımlanmış 0.14.1

# Claude için devir notu — All in One Downloader 0.14.1

Son güncelleme: 23 Ekim 2026. Kullanıcının en son istediği genel mimari taraması,
otomatik Tor/ayrı kaynak oturumları, metadata ve görünür Touch ID geliştirmeleri
uygulandı. **v0.14.1 yayımlandı**, kaynak commit’i `f708cce`. Kullanıcının gerçek
kitaplığı, kasa dosyaları ve tarayıcı çerezleri testlerde kullanılmadı.

- Plan: [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md) — 21 uygulanmış geliştirme,
  bütün ana katmanların taraması ve 40’tan fazla öncelikli sonraki iş.
- Sürüm: `0.14.1`; yayın hedefi
  [v0.14.1](https://github.com/Wyclaew/All-In-One-Downloader/releases/tag/v0.14.1).
- Yerel Apple Silicon paket: `release/mac-arm64/All in One Downloader.app`.
- Eski 0.13.0 yayın/test kaydı bu belgenin altındadır; aşağıdaki yeni sonuçların
  yerine eski 55 test sayısı kullanılmamalı.

## GitHub yayın ve güncelleme doğrulaması — 0.14.1

- `main` ve annotated `v0.14.1` etiketi GitHub’a gönderildi. Yayın draft veya
  prerelease değil; Mac arm64/x64 DMG+ZIP, Windows EXE, blockmap ve iki update
  manifesti hazır.
- [Release workflow40021560748](https://github.com/Wyclaew/All-In-One-Downloader/actions/runs/40021560748)
  **success**: Mac, Windows ve Install notes başarılı. İki runner’da da
  **116 geçti / 0 hata / 12 skip**. FFmpeg/yt-dlp olmayan runner’ların atladığı
  gerçek araç senaryoları yerelde çalıştı; CI128tam çalıştı denmemeli.
- Yayındaki Mac arm64 ZIP’i yeniden indirildi: **95.400.475bayt**;
  `latest-mac.yml` boyutu ve **SHA-512** eşleşti. Açılan paketin deep/strict
  codesign kontrolü geçti; içindeki **43 kaynak/arayüz dosyası** çalışma
  kopyasıyla bayt olarak aynı. Paket sürümü0.14.1 ve içindeki native helper’ın
  promptsuz status sonucu `available=true`. Uygulama/kasa kurulup açılmadı.
- Bütün7 zorunlu paket/manifest aynı sürümde doğrulanmadan taslak yayımlanmadı.
  Etiket kaynak commit’i `f708cce`; daha sonraki devir doğrulama kaydı uygulama
  kodunu değiştirmez.
- `tests/manual/update-smoke.js 0.13.0 0.14.1`, gerçek updater kodunu ayrı
  geçici profilde public GitHub’a karşı çalıştırdı: `available`, `latest=0.14.1`,
  `automatic=true`. Kullanıcının çalışan uygulaması kurulmadı/değiştirilmedi.
  Bu yeni sürümü bulma ve uygun otomatik hedef seçiminin doğrulamasıdır.
- Otomatik kontrol açıksa açılışta yaklaşık15sn ve ardından6saatte bir uygulama
  üst banner’ı gelir. Hemen görmek için Ayarlar → Uygulama → Güncellemeleri
  denetle. OS bildirimi veya sessiz otomatik kurulum eklendi denmemeli.

## 0.14.1 ağ yaşam döngüsü

- Yeni `network-context.js`: `ensureForSource(id,{settings,signal,onProgress})`
  etkin vekil adresini verir. `getContext` yalnızca güvenli tür/etiket döndürür;
  `releaseSource` ve `shutdown` kendi köprülerini kapatır.
- Boş adres veya uygulamanın SOCKS5 loopback9061–9065 seçimi yönetilen Tor’dur.
  Harici9050/9150, WARP40000 ve özel vekil ayrı kalır. Yeni kurulum9061;
  var olan kullanıcının özel adresi üzerine yazılmaz.
- `autoStartTor` ve `isolateTorSources` varsayılan true. Eski `torAutoStart`
  açılışta hatırlanan çalışma tercihi içindir; isteğe bağlı başlatma onu
  değiştirmez. Tor kurulu değilse kurulum mesajı gelir, doğrudan ağa geçilmez.
- Chromium SOCKS kullanıcı/parola doğrulamadığı için kaynak başına kimliği gizli
  bir loopback köprüsü ekler. Köprü, Tor’a kaynak başına rastgele ve sabit
  SOCKS kimliğiyle gider. `IsolateSOCKSAuth KeepAliveIsolateSOCKSAuth` kullanılır.
  Tek Tor daemon’u vardır. Tarayıcı/Node/yt-dlp aynı kaynağın kimliğini kullanır;
  parçaları ayrı devrelere dağıtmak IP’ye bağlı imzalı adresleri bozabileceği
  için yapılmaz. Farklı çıkış IP’si veya hız artışı garantisi yoktur.
- Eşzamanlı başlatanlar ortak açılışı paylaşır; bir bekleyenin iptali diğerini
  kesmez. Son bekleyen, geç gelen process ve timeout durumları test edildi.
  Sınırlar64 kaynak/128 bağlantı-kaynak/512 toplam socket. Kimlikler runtime’dır.
- `probe`, metadata, `startOwn`, `startYtdlp`, kurtarma ve **pendingFilePath son
  işlem devamı** etkin adresi hazırlar. Uygulama yeniden açılıp kimlik değişirse
  çözülmüş sayfa akışı indirmeden önce yenilenir.
- Tor’u kapatmak yalnızca Tor’u kullanan işleri durdurur/duraklatır; özel vekil
  işleri etkilenmez. Kaynak silinince köprüsü kaldırılır, sıradan iptal mevcut
  indirmeyle paylaşılan kimliği silmez. Çıkışta bütün kendi köprüleri kapanır.
- VPN’li kaynak/indirme kapakları renderer’ın doğrudan oturumunda yüklenmez.
  Yerel dosya karesi/data görseli kullanılabilir; ağdan vekilli kapak önbelleği
  henüz eklenmedi. Bu, medya akışı dışında fark edilen ağ sızıntısını kapatır.

## Metadata ve kaynak araçları

- `mediainfo`: scoped, yönlendirme başına çerez hesaplayan ve sadece başlık
  okuyan dosya incelemesi; HEAD reddinde bir byte GET. Yanıt gövdesi indirilmez.
- HLS süreleri gerçek segmentlerle, fractional EXTINF ve tamamlanmış playlist
  kontrolüyle; DASH süreleri bounded XML ağacı, namespace, inheritance, dönem
  sınırları ve finite timeline üzerinden çıkarılır. Bozuk XML, geçersiz
  timescale ve sahte LL-HLS PART metadata üretmez. Canlı/unknown ayrılır.
- HLS boyutu average bitrate, bütün bayt aralıkları veya en çok3 segment
  başlığından; DASH boyutu süre+uygun bitrate’ten tahmin edilir. Mux çıktısı
  farklı olabileceği için segment tahminleri kesin dosya boyutu sayılmaz.
- En yüksek varyant kesin bozuksa çalışan alt varyant doğrulanır. `selectedVariantUrl`
  ve bounded `rejectedVariantUrls` medya/indirme boyunca taşınır; `pickVariant`
  doğrulamada reddedileni tekrar seçmez. Test edilmemiş kaliteler korunur.
- Gerçek HTMLMediaElement metadata’sı yüklediği kaynakla ilişkilendirilir.
  `durationSource`: manifest/player/probe/extractor; `filesizeSource`:
  content-length/probe/manifest-bitrate/segment-sample/byte-ranges/probe-bitrate/extractor.
  `isLive` null olabilir. Bilinmeyen süre false/0’a çevrilmez.
- Metadata işleri ayrı AbortController ve en çok3 işçi/180sn/200öğe sınırı
  kullanır. Otomatik eksik tarama limiti ayarlıdır; kısmi sonuçlar15dk içinde
  otomatik tekrarlanmaz, elle tekrar mümkün. Eski iptal edilmiş iş, yeni işin
  güncellemesini/bitirme durumunu ezemez. Medya kimliği değiştirilmez.
- Kaynak IPC: cancel, cancelAll, retryFailed, metadata, diagnostics. Rescan ve
  assisted capture ortak çözümleme kuyruğuna girer. Silinmiş/iptal edilmiş
  kuyruk girdileri çalışmaz; iptalden sonra gerçek öğe sayısı hesaplanır.
- Sources ekranı toplu/per-source araçlar, ağ etiketi, network notu, eksik bilgi
  sayısı ve rapor modalı içerir. İç kontrolün klavye olayı grup başlığını açmaz.
- `diagnostics.js` en çok60 olay tutar. Paylaşılabilir raporda URL yolu/query,
  HTTP/SOCKS kimlikleri, Cookie/Authorization ve token’lar temizlenir. Tam
  medya URL’si, çerez dosyası ve kasa anahtarı rapora konmaz.
- Yeniden başlatmada ölmüş ağ etiketi, yarım metadata yüklemesi, eski hız/ETA
  temizlenir. Araçlar ekranında ffprobe görünür.

## Altyazı, çerez ve kasa düzeltmeleri

- `subtitle-fetch.js`: scoped HTTP + seçili vekille doğrudan VTT/SRT/ASS veya
  sınırlı HLS WebVTT önce özel yerel dosyalara alınır. FFmpeg sadece `file`
  protokolüyle dönüştürür; uzak URL/çerez başlığı FFmpeg’e verilmez. Toplam16MiB,
  30sn, en çok2000segment/4işçi sınırları ve exclusive dosya oluşturma var.
- `allowed_extensions` yalnızca yerel HLS girdisinde verilir; düz VTT/SRT
  demuxer’ına HLS seçeneği gönderilmez. Generic binary CDN MIME, içerik geçerli
  metin altyazısıysa kabul edilir. Canlı/encrypted/range/fMP4 altyazı türleri
  açıkça reddedilir; hatalı kaynak gömülmüş altyazı diye raporlanmaz.
- Cookie jar’lı uzak ffprobe atlanır. Desteklenmeyen uzak FFmpeg aktarımında
  jar varsa güvenli biçimde hata verilir; native scoped HLS veya yt-dlp
  kullanılmalıdır. FFmpeg’in global Cookie header’ı yönlendirme/alt manifestte
  host-only/Secure/path kapsamını güvenle koruyamıyor; `-cookies` sürümler
  arasında güvenilir host-only eşdeğeri varsayılmadı. Yerel mux etkilenmez.
- ownengine dosya/probe isteklerinde **aynı hostun farklı yoluna yönlendirmede
  de** Cookie yeniden hesaplanır. Header bekleyen dosya probe’u iptal edilir.
- `browsers.exportCookieJar` artık örnek internet isteği göndermez. Yerel boş
  playlist + `--load-info-json --no-clean-info-json --skip-download` kullanır.
  mkdtemp0700, baştan0600 dosyalar, tarayıcı argümanı başına cache/tek in-flight
  export ve hata temizliği var. Eski verilen jar’lar aktif iş referansı
  kaybolabileceği için TTL’de silinmez; referanslı yaşam döngüsü sonraki iştir.
- Vault’un kilitli/açık/ilk kurulum ekranında kalıcı Touch ID paneli var.
  Native LAContext durumları sensör/kayıt/lockout/helper sorununu açıklar;
  sabit güvenli macOS Touch ID ayarı bağlantısı ve durum yenileme bulunur.
  İlk kayıt için şifreyle açmak gerekir. Keychain anahtarı eskimiş/kayıpsa
  yeniden kayıt yolu gösterilir. Native Keychain koruma bayrakları aynı kaldı.
- Şifre türetme ve indeks yükleme sırasında candidate anahtar oturuma
  atanmaz; epoch kontrolü uyku/kilit sonrası eski şifre işleminin kasayı
  tekrar açmasını önler. Biyometrik key identity/epoch kontrolleri korunur.

## Doğrulama — 0.14.1

- Son tam yerel tur: **128/128 geçti, 0 skip**, yaklaşık12.6sn. Gerçek araçlarla
  şifreli/plain HLS, byte-range/resume, ses seçimi, kaynak kurtarma ve **Türkçe
  altyazının bitmiş MP4’e gerçekten gömülmesi** test edildi. Önceki ara turlarda
  yeni caption fixture’ın Electron shim/MIME kurulum hataları düzeltildi.
- `postprocessing-route.test`: var olan dosyanın son işlemi sürdürülürken Tor
  yolu hazırlanır ve altyazı aynı kaynağın proxy adresini alır.
- Gerçek yt-dlp2026.08.19, sentetik Firefox SQLite profili ve yasaklanmış
  DNS/socket ile çevrimdışı export yaptı; **0 ağ isteği**. Gerçek kullanıcı
  tarayıcı çerezi/Keychain girdisi okunmadı.
- Gerçek Tor0.4.9.11 + Chromium: `tests/manual/tor-smoke.js` son tur71.7sn;
  tek daemon, iki farklı SOCKS kimliği, Node ve Chromium’un aynı kaynak
  kimliklerini paylaşması, ikisinin Tor Project API’de IsTor=true alması,
  kendi daemon’unun kapanması ve geçici profil temizliği geçti. Çıkış IP’leri
  yazdırılmadı; farklı IP veya hız ölçümü yapıldı sayılmaz.
- `tests/manual/source-lifecycle.js`: gerçek main IPC + renderer bridge ile
  kuyruktaki işin iptali sonrası istek gitmemesi, toplu retry/stop, metadata
  kimliği korunması ve temizlenmiş rapor geçti.
- Gerçek Chromium controlled resolver suite: POST/nested/state/alternatif
  oynatıcı, cookie’li MP4 için player duration/exact size, HTML/404 reddi,
  gizlenmiş DASH DRM, stalled manifest sınırı ve oturum reuse temizliği geçti.
- Verilen canlı iki URL’de yeniden kısa örnek: Dizibox3.244.677bayt/6.089389sn
  (14.8sn toplam), Hdfilmcehennemi4.131.693bayt/15.014989sn (31.3sn toplam).
  Bölüm süresi yaklaşık3635sn bulundu. Hdf başlangıç403 doğrulaması sürse de
  sayfanın alternatif oynatıcısından akış bulundu; TR VTT HTTP200/3288bayt
  gözlendi. Bu altyazı yanıtının bütün bölümü kapsadığı veya sesin İngilizce
  olduğu doğrulanmadı; canlı tam bölüm indirilmedi, örnekler silindi.
- Synthetic Sources/Vault light/dark dar pencere UI kontrolleri, yeni
  düğmeler, rapor/copy, klavye guard, Tor settings toggles/WARP koruması geçti.
  Gerçek main UI smoke: tek koleksiyon3bölüm, sezon sırası, renderer error0.
- Typecheck, renderer build ve diff whitespace kontrolü geçti. Native helper
  arm64/x64 derleme/imza ve bu Mac’te **sadece promptsuz available durumu**
  doğrulandı. Gerçek parmak izi kaydet/aç yapılmadı; kullanıcı kasası açılmadı.

## İlk CI turundaki Windows test düzeltmesi

- `v0.14.0` etiketinin Mac kontrolleri geçti; Windows’ta tek test, simüle edilen
  native helper yolunu POSIX slash sabitiyle karşılaştırdığı için başarısızdı.
  Uygulama hatası değildi. Beklenti `path.join` ile platform bağımsız yapıldı.
- Yarım0.14.0 otomatik yayına açılmadı; etiket zorla taşınmadı. Düzeltme yeni
  **v0.14.1** etiketiyle iki platformda yeniden doğrulandı. Uygulama özellikleri
  aynı; değişiklik test beklentisi ve sürüm numarasıdır.

## Yerel paket doğrulaması — 0.14.1

- Apple Silicon uygulaması `--publish never` ile üretildi. Deep/strict codesign
  doğrulaması geçti; app.asar içindeki **43 kaynak/arayüz dosyası** çalışma
  kopyasıyla bayt olarak aynı, paket sürümü0.14.1.
- Paket içindeki native helper’ın promptsuz status çağrısı
  `available=true` döndürdü. Gerçek kasaya erişim veya biyometrik kayıt yapılmadı.

## Kalan önemli sınırlar

- Her bağlantıyı koşulsuz çözme, gerçek üyelik/DRM/CAPTCHA atlatma veya Tor ile
  hız garantisi yok. Yeni native DASH/liveHLS motoru henüz yazılmadı.
- Cookie snapshot/export dosyalarının referanslı süre/çıkış temizliği, idle Tor
  kaynak emekliliği ve kaynak bazında ağ değiştirme plandadır.
- Gerçek Touch ID kayıt/aç etkileşimi, tam film/dizi resume ve Windows cihazında
  kurulum/indirme halen manuel test değerindedir. CI Windows paket üretimi,
  gerçek Windows cihaz testi yerine geçmez.
- Plan uygulanmış/sonraki işleri açıkça ayırır. Reklam/izleyici listesi bu turda
  büyütülmedi; güvenilirlik, görünür kontroller ve ağ tutarlılığına odaklanıldı.

## Araştırma kaynakları — bu tur

- [Chromium SOCKS ve kimlik doğrulama sınırı](https://chromium.googlesource.com/chromium/src/+/a3e71ebfa307d8760eb68b777e2998a869940092/net/docs/proxy.md)
- [Tor SOCKS isolation](https://spec.torproject.org/socks-extensions.html)
- [HLS RFC8216](https://www.rfc-editor.org/rfc/rfc8216.html)
- [DASH zaman modeli](https://dashif.org/Guidelines-TimingModel/)
- [FFmpeg HTTP cookies](https://ffmpeg.org/ffmpeg-protocols.html#HTTP-Cookies)
- [FFmpeg güncel HTTP uygulaması](https://ffmpeg.org/doxygen/trunk/http_8c_source.html)
- [Apple LocalAuthentication](https://developer.apple.com/documentation/localauthentication)

---

# Önceki yayın kaydı — 0.13.0

Son güncelleme: 23 Ekim 2026. 0.11.0/0.12.0 geliştirmeleri ve üçüncü kod denetimi
bu sürümde birleştirildi. **v0.13.0 yayımlandı**, kaynak commit'i `6b1380d`.
[Sürüm ve indirmeler](https://github.com/Wyclaew/All-In-One-Downloader/releases/tag/v0.13.0).
Kullanıcının gerçek kitaplığı, kasa dosyaları ve indirilen
videoları testlerde kullanılmadı. Yerel Apple Silicon uygulaması:
`release/mac-arm64/All in One Downloader.app`.

## GitHub yayın ve güncelleme doğrulaması

- `main` ve annotated `v0.13.0` etiketi push edildi. Mac arm64/x64 DMG + ZIP,
  Windows EXE, blockmap'ler ve iki update manifesti yayınlandı. GitHub `/latest`
  bu sürümü döndürüyor; draft/prerelease değil.
- [Release workflow 39862592920](https://github.com/Wyclaew/All-In-One-Downloader/actions/runs/39862592920)
  son durumda **success**: Mac build, Windows build ve Install notes başarılı.
  Yerelde **55/55** test geçti. Her iki CI runner'da araçlar eksik olduğu için
  **46 geçti, 9 FFmpeg/yt-dlp entegrasyonu atlandı**, hata yok. Bu 9 test yerelde
  gerçek araçlarla çalıştı; CI'da bütün 55 çalıştı denmemeli.
- İlk notes denemesi GitHub draft release'ini tag endpoint'inden okuyamadı
  (404). `build/verify-release.js` authenticated, sayfalı release listesinde
  tag arayacak şekilde düzeltildi; bu araç değişikliği `main` üzerindedir ve
  uygulama paketinin kodunu değiştirmez. Aynı v0.13.0 taslağındaki 7 zorunlu
  paket/manifest doğrulandı, yayınlandı ve notes job yeniden çalıştırılıp geçti.
  Yayın etiketi zorla taşınmadı; yeniden uygulama sürümü üretilmedi.
- Yayındaki Mac arm64 ZIP'i GitHub'dan yeniden indirildi: **95.375.859 bayt**,
  `latest-mac.yml` ile SHA-512 eşleşti. Açılan paketin deep/strict codesign
  doğrulaması geçti; app.asar içindeki **40 kod/arayüz dosyası** çalışma kopyasıyla
  bayt olarak aynı, paket sürümü 0.13.0. Yerel paket de aynı kontrolleri geçti.
- Ayrı geçici veri klasörüyle **v0.10.0 etiketindeki gerçek eski updater kodu**
  ve yeni updater, public GitHub API üzerinde test edildi. İkisi de mevcut
  sürüm 0.10.0 iken `phase=available`, `latest=0.13.0`, `automatic=true` döndürdü.
  Bu, bildirim ve indirilebilir hedef seçiminin doğrulamasıdır; kullanıcının
  çalışan uygulaması değiştirilmedi, tam otomatik swap/install denenmedi.
- README ve yayın notları 0.13.0 davranışını anlatır. Otomatik kontrol açıksa
  açılıştan 15 sn sonra ve 6 saatte bir üst banner gelir; elle kontrol de vardır.

## 0.13.0 kod denetiminde eklenen düzeltmeler

- Browser taramasının JSON/manifest türetme istekleri sınırlı boyut ve süreyle
  çalışır; iptal bunlara iletilir. Manifest türetme artık çerezler silindikten
  sonra yapılmaz. Son snapshot oturumu kullanılır. Havuz oturumu geri verilmeden
  istekler, HTTP auth/cache/storage temizlenir; cleanup hatası olan slot yeniden
  kullanılmaz. Kapanmış taramanın callback'i yeni aday ekleyemez.
- Ölçüm tamamlanırken yeniden settle timer kurulması önlendi. Aynı iframe'in
  yeniden atlanması alternatif deneme bütçesini tüketmez.
- `video/main.m3u8` gibi başında slash olmayan göreli JSON/config kaynakları
  tanınır. Lazy iframe'deki about:blank, gerçek data-src adresini örtmez.
- ffprobe'un bir PNG/JPEG'i video stream olarak raporlaması artık doğrulama
  için yeterli değildir. Gerçek PNG regresyon testi var. Statik sayfanın altyazısı
  browser sonucuna taşınır; zorunlu/forced altyazı işareti korunur.
- HLS video/ses manifestlerinden biri hata verince diğerinin başlık bekleyen
  isteği de durdurulup beklenir; fallback sırasında başıboş istek kalmaz.
- Updater kontrolleri tek promise paylaşır; indirme sırasında kontrol durumu
  ezilemez. Disk writer error/backpressure pipeline ile ele alınır, yanlış
  SHA-512 paketi silinir. Manifest sürümü/asset boyutu/hash/filename doğrulanır.
  SemVer prerelease sırası sayısal karşılaştırılır. Başlatılamayan kurulum helper'ı
  yakalanmayan process error üretmez. Tekrarlanan schedule eski startup timer'ı siler.
- `update-metadata.js` saf metadata işlemlerini ayırır; updater için 8 regresyon
  testi eklendi. Ağ yanıt boyutu/metadata bekleme süresi sınırlıdır. Arka plan
  kontrolü geçici hata verirse mevcut yeni sürüm bildirimi kaybolmaz.
- Release workflow iki platformda `npm test` çalıştırır. Paket sürümü/tag eşleşir.
  `releaseType: draft`; `build/verify-release.js` iki Mac ZIP/DMG, Windows EXE ve
  iki update manifestinin yüklenmiş/aynı sürüm/doğru boyut/hash olduğunu doğrular.
  Yalnızca bütün build'ler başarılıysa notes job taslağı yayımlayıp latest yapar.
- Depo public; otomatik kontrol GitHub erişim anahtarı gerektirmez. Uygulama
  açılışından yaklaşık 15 sn sonra ve 6 saatte bir bakar. Kullanıcı otomatik
  kontrolü kapatmışsa Ayarlar → Uygulama'dan elle kontrol gerekir. Bildirim
  uygulamanın üst banner'ıdır; işletim sistemi bildirimi eklendi denmemeli.

## Gerçekte doğrulanan sonuç ve kalan sınır

- Kullanıcının verdiği Dizibox adresi:
  `https://www.dizibox.live/3-body-problem-1-sezon-1-bolum-izle/`.
  Oturum/üyelik olmadan, sayfa → `/player/king/king.php` →
  `dbx.molystream.org/embed/...` zinciri takip edildi. Tarayıcı motoru HLS akışını
  ve **3635 saniyelik** süreyi buldu. Yeni **kendi HLS HTTP motoru** iki parça alıp
  FFmpeg ile yalnızca yerel olarak birleştirdi: **3.244.677 bayt**, ffprobe ile
  **6,089389 saniye** okunabilir video. İkinci bağımsız denemede de aynı çıktı
  alındı (çözümleme + örnek yaklaşık 24 sn; süre ağ ve siteye bağlıdır).
  Önceki turda yt-dlp `--test` yolu da 2.409.596 bayt aktarmıştı; yeni kanıt
  yt-dlp kullanmadan aktarımdır. Ayrı altyazı veya ses dili etiketi bulunmadı.
- `https://www.hdfilmcehennemi.nl/dizi/3-body-problem/sezon-1/bolum-1/`
  ilk sayfada HTTP 403 + Cloudflare managed challenge döndürmeye devam etti.
  Yeni çözümleme, sayfanın sunduğu **hdfilmcehennemi.mobi oynatıcısına** geçerek
  `srv9.cdnimages*.shop` üzerindeki **3635 saniyelik HLS** akışını buldu.
  Kendi motoru iki parçadan **4.131.693 bayt**, **15,014989 saniye** okunabilir
  video üretti. İki bağımsız deneme başarılıydı (yaklaşık 34 ve 59 sn).
  Türkçe altyazı adresi ayrıca HTTP **200**, **WebVTT**, **35.180 bayt** olarak
  doğrulandı. Hesap girişi, kullanıcı çerezi ve görünür insan doğrulaması
  kullanılmadı; CAPTCHA çözme/üyelik atlatma eklenmedi.
- Hdfilmcehennemi ses kanallarının dil alanları boştu. Örneklerin **İngilizce
  olduğu doğrulanmadı**; Türkçe WebVTT'nin varlığı, örnek videoya gömüldüğü
  anlamına gelmez. Bu canlı test sınırlı video + altyazı adresi doğrulamasıdır.
  Tam bölüm indirme, bütün bölümün oynatımı ve uçtan uca altyazı gömme canlı
  sitede test edilmedi. Çıktılar geçiciydi ve silindi.
- İlk turdaki doğrudan uzak FFmpeg/Dizibox başarısızlığı yerinde kaldı; yeni yol
  uzak medyayı FFmpeg'e okutmak yerine HTTP ile kendisi alır, FFmpeg'e yerel
  parçalar verir. Bu ayrım önemlidir; uzak FFmpeg yolu düzeldi denmemeli.
- Bütün siteleri koşulsuz çözme garantisi yok. Gerçek üyelik, CAPTCHA ve DRM
  gereksinimlerini atlatan bir sistem eklenmedi. Sunucu/CDN/ağ sınırları nedeniyle
  her durumda mutlak en yüksek hız veya kesin bitiş zamanı garanti edilemez.
- 0.13.0 denetiminden sonra canlı örnekler tekrar geçti: Dizibox 3.244.677 bayt /
  6,089389 sn (yaklaşık 15 sn toplam), Hdfilmcehennemi 4.131.693 bayt /
  15,014989 sn (yaklaşık 30 sn toplam). İkisi de 3635 sn kaynak bildirdi.
  Hdfilmcehennemi'de Türkçe işaretli VTT yeniden HTTP 200 döndü; yanıt bu kez
  3.288 bayttı. Kaynak birden fazla track sunduğu için bu boyutların sabit veya
  bütün bölümün tam altyazısı olduğu varsayılmamalı. Forced track seçimi ayrıca
  düzeltildi. Canlı testler yine tam bölüm indirmedi.

## Çözümleyici ve ağ

- `resolverFirst: true`: genel sitelerde önce kendi çözümleyicisi çalışır,
  sonuç yoksa yt-dlp denenir. YouTube/Vimeo/Twitch vb. özel platform çıkarıcıları
  ve playlist davranışı korunur. Ayarlar → Erişim'de sıra değiştirilebilir.
- `source-discovery.js`: Next/Nuxt/application JSON, nested source nesneleri,
  dil/MIME alanları, göreli/uzantısız adresler, base64 veri ve srcdoc okunur.
  İndirilen kod eval/Function/vm ile çalıştırılmaz; derinlik/düğüm/boyut bütçesi
  vardır. Görsel/script/iframe src niteliğini video config'i sanma düzeltildi.
- `browser-discovery.js`: oynatıcının gerçek fetch/XHR **POST yanıtı**, JSON,
  atob çıktısı, video currentSrc ve runtime state okunur. POST endpoint'i yanlış
  bir GET ile yeniden çağırmak yerine orijinal yanıtın sınırlı kopyası incelenir.
  JS/Node/IPC köprüsü açılmaz. Yanıt okuma ve aday sayıları sınırlıdır.
- **Kritik hata:** eski HOOK_SCRIPT template literal'ında kaçışsız regex slash'ı
  tarayıcı programını SyntaxError ile tamamen durduruyordu. Düzeltildi; enjekte
  edilen tüm programları derleyen regresyon testi ve gerçek Chromium'da POST
  fixture testi eklendi. Eski sınırsız fetch clone/text okuması da kaldırıldı.
- Gerçek Referer/Origin/User-Agent, onBeforeSendHeaders üzerinden akışa taşınır.
  İç içe ve runtime iframe'ler kaydedilir; derindeki oynatıcı önce denenir.
  Kapsamı oynatıcıyla sınırlı alternatif düğmeler dil tercihine göre denenir.
  Giriş/üyelik/indirme/satın alma düğmeleri otomatik tıklanmaz.
- İçerik/MIME doğrulaması uzantısız veya image/png dönen manifestleri tanır;
  HTML/404 ve HTML'e çıkan master playlist video kabul edilmez. Kısa gerçek
  videolar yalnızca kısa diye reklam sayılmaz; bildirilen uzun bölüm süresi ve
  açık reklam işaretleri dikkate alınır. DRM etiketleri ayrı kalır.
- Tarayıcıda en fazla 4 eşzamanlı ölçüm, 80 aday; genel çözümlemeye ayarın 2 katı,
  en çok 180 sn bütçe var (kapanış/temizlik ek süre alabilir). İptal ağ/ffprobe
  işlemlerine iletilir. Daha önce browser kullanan hostta ucuz iç oynatıcı
  keşfi tamamen atlanmaz; tekrar deneme yolu canlı sitelerde ayrıca sınandı.
- `proxy.js`: keep-alive bağlantı havuzu, IPv4/IPv6 adres denemesi, gzip/deflate/br
  çözme, boyut sınırı, yanıt zaman aşımı, geçici hatalarda sınırlı geri çekilme,
  Retry-After desteği. Yönlendirmede başka origin'e Cookie/Authorization taşınmaz.
- `resolver.js`: statik taramada seçilen/yakalanan Netscape oturumu kullanılıyor.
  Mobil taramadan gelen adayın kendi User-Agent'i korunuyor. HTML entity,
  srcdoc/base64 doküman ve göreli config adresleri daha iyi okunuyor. Genel
  `url:` alanlarından schema/menu bağlantılarını video sanma azaltıldı.
- Paralel çözümlemelerde engelleme kuralları ayrıldı. Yeniden kullanılan Chromium
  oturumunun proxy ayarı ilk navigasyondan önce tamamlanır; doğrudan bağlantıda
  eski proxy kalmaz. Akış doğrulaması tarayıcının güncel çerezleriyle yapılır.
- Kaynak silme/yeni tarama, önceki çözümlemeyi AbortController ile durdurur.
  Yarım kalan eski tarama yeni sonucu sonradan ezmez. yt-dlp metadata işlemlerinin
  toplam çalışma süresi sınırlandı.
- `probe.js`: genel “Unable to download” artık otomatik olarak “Ağa ulaşılamadı”
  değildir. DNS, zaman aşımı, HTTP erişim reddi, gerçek giriş gereksinimi ve site
  doğrulaması ayrı ele alınır. Eksik yt-dlp'de kendi çözümleyicisine geçilebilir.

## Otomatik kurtarma

- `recovery.js` ortak hata sınıflaması/backoff; Ayarlar → Aktarım'da açma/kapama ve
  1–6 deneme bütçesi (varsayılan 3).
- Kuyruk geçici ağ/5xx/429 hatalarında kontrollü bekler. 429 bağlantı sayısını
  azaltır. Süresi dolmuş çözümlenmiş akış (403/410 ve uygun 404/format hatası)
  orijinal sayfasından tekrar bulunur. Tercih edilen ses ve süre benzerliği
  korunur; varsa önceki yakalanmış oturum yeniden kullanılır.
- Bekleyen yeniden deneme duraklatılabilir/iptal edilebilir. Manuel tekrar deneme
  yeni bütçe açar. Giriş/DRM/disk hataları sonsuz otomatik döngüye girmez.
- yt-dlp'de HTTP/parça backoff ve eksik fragmentte durma açık; videoda sessizce
  boşluk bırakılması önlenir. Ağ aşaması uzun süre takılırsa süreç sonlandırılır.
- Ses/altyazı hazırlığı bitmeden “tamamlandı” bildirimi verilmez. Altyazı ekleme
  hatası indirilen geçerli videoyu başarısız saymaz. Tamamlanmış video hazırlık
  sırasında duraklatılmışsa tekrar ağdan indirmek yerine hazırlığa dönülür.

## Parçalı indirme, hız, ETA

- **Yeni `hls-native.js`**, `nativeHls: true`: çözümleyiciden gelen HLS VOD'u
  varsayılan olarak kendi HTTP motoru indirir. Ortak görev kuyruğu, 1–16 worker,
  sınırlı parça retry, HTTP/SOCKS vekili, ortak hız limiti; TS ve fMP4/init map,
  AES-128 (DRM değil), sequence IV ve HTTP bayt aralığı desteği vardır.
- `${destPath}.segments/plan.json` atomik günlüğü; her tamamlanmış parçanın
  boyutu/SHA-256'sı doğrulanır. Duraklatma/tekrar denemede yalnızca eksikler
  istenir. Başka dosyaya ait geçici klasör silinmez. Plan/URL/kalite kimliği
  değişince eski parçalar karıştırılmaz: imzalı adres yenilenirse cache sıfırlanabilir.
- Yanlış Range, eksik gövde, hata HTML'i ve desteklenmeyen parça içerikleri
  başarı sayılmaz. İptalde worker'lar bitmeden dosyalar silinmez. Başlık bekleme
  aralığındaki abort response hatasının ana süreci çökertmesi de önlendi.
- FFmpeg'e yalnızca üretilmiş yerel playlist ve doğrulanmış yerel TS/MP4/AAC
  parçaları verilir; ağ/key URI yoktur. Protokol `file`, demuxer formatları
  sınırlıdır. Yeni FFmpeg'in extension_picky seçeneği destek kontrolüyle
  uygulanır. Yerel işlem sırasında indirme sayacı işleniyor durumunu ezmez.
- Canlı/LL-HLS/GAP ve desteklenmeyen biçimler uzak FFmpeg yoluna döner;
  **o yol kaldığı yerden sürdürülemez**. AES-128 dışı DRM çözülmez. Fragment
  boyut sınırı 64 MiB. HLS motoru Ayarlar → Erişim'den kapatılabilir.
- HLS ETA en az 3 tamamlanmış parçadan sonra gerçek bayt/süre oranını nominal
  manifest bitrate'ına tercih eder. Resume baytları hıza katılmaz. AES padding
  ve CDN ön eki çıkarılırken hız sayacı geriye gitmesin diye ağ baytları ayrı
  sayılır. Çok hızlı biten/az veri olan aktarımda ETA boş kalabilir.
- `ownengine.js`: N sabit büyük parça yerine küçük görevleri ortak kuyruktan alan
  N worker. Hızlı bağlantı yeni işi alır; yavaş bir kanalın dosyanın sabit dörtte
  birini bitirmesi beklenmez. Her parça için eksik bayttan sınırlı yeniden deneme.
- Content-Range başlangıç/bitiş/toplamı doğrulanır. Kısa/yanlış/çakışan resume
  planı reddedilir; ETag/Last-Modified değişince eski parçalar karıştırılmaz.
  Günlük atomik yazılır; konumlu yazmanın kısa yazma ihtimali işlenir.
- Bir worker hata verdiğinde bütün istek/yazıcılar kapanmadan tek bağlantıya
  geçme veya dosyayı silme/yeniden adlandırma yapılmaz. Başlık bekleyen istek de
  iptal edilebilir. Önceden ayrılmış parçalı dosya tek akışta “tamamlanmış bayt”
  sanılmaz. Tek bağlantı için ayrı dosya kimliği günlüğü var.
- Tor kullanılıyorsa parçalar zorla farklı devrelere dağıtılmıyor. Seçilen proxy
  korunur; hız uğruna kendiliğinden doğrudan bağlantıya geçilmez.
- Yeni kurulumda 8 bağlantı; eski açık bağlantı tercihi korunur. HTTP için kullanıcının
  hız sınırı bütün worker'ların paylaştığı sınır olarak uygulanır.
- `transfer-stats.js`: son ölçümlerin kayan penceresi; resume'dan önceki baytlar
  hız sayılmaz. Ayrı video/ses fazlarının baytları doğru birikir. İkinci faz
  başlamadan ilk faz “işleniyor” sayılmaz. Yeterli veri yoksa ETA boş bırakılır.
  Kuyruk tahmini döngüsünün son işleri atlama hatası düzeltildi; dosyanın kendi
  ölçümü arayüzde tahmini kuyruk hesabıyla ezilmez.

## Dil ve altyazı

- `media-preferences.js`, `audio-selection.js`: varsayılan İngilizce. Ayarlar →
  Biçim'de İngilizce/Türkçe/kaynağın varsayılan sesi seçilebilir. Yeni kuyruğa
  alınan kayıt tercihi saklar. yt-dlp format seçimi bilinen tercih dilini önce
  arar; yoksa normal biçimlere geri döner ve bulunamayan dil bildirilir.
- `mediainfo.js`: HLS AUDIO grupları, dil ve rendition URI'leri okunur.
  `ownengine` kalite varyantına geçerken ayrı sesi kaybetmez; İngilizce sesi
  ikinci giriş olarak eşler. DASH/çok sesli FFmpeg girdisi için dilin stream
  indeksi de seçilebilir. Çift sesli dosya ses kanalı kopyalanarak yeniden
  paketlenir; video yeniden kodlanmaz.
- Etiketsiz sesi İngilizce sanan ses tanıma/çeviri eklenmedi. Dil yok/bilinmiyor
  durumu kullanıcıya dürüstçe bildirilir.
- Türkçe altyazı yazma/gömme varsayılan açık. `text-tracks.js`: HLS manifesti
  dışındaki `<track>`, JW Player ve Video.js/Plyr altyazı beyanlarını toplar;
  thumbnail VTT'ler elenir. Altyazının kendi Referer'i korunur.
- OpenSubtitles otomatik araması mevcut anahtar/ayarlarına bağlı; kaynakta veya
  sağlayıcıda olmayan Türkçe altyazı üretilemiyor. Bütün bölüme Türkçe altyazı
  kesin eklendi iddiası yok. Başarısız gömme, başarı diye raporlanmaz.

## Touch ID

- `electron/native/vault-keychain.swift`: Security + LocalAuthentication.
  Ana anahtar Keychain item'ında `biometryCurrentSet` ve
  `WhenUnlockedThisDeviceOnly` ile korunur. Bu, yalnızca arayüzde parmak izi
  penceresi gösterip korumasız yerden parola okumak değildir.
- Kasa şifresi, ana süreç argümanı veya JSON ayarında saklanmaz. Anahtar helper'a
  stdin üzerinden gider. JS kilit anahtarını ve elde edilen buffer'ları temizler.
- `biometrics.js`, `vault.js`, IPC/preload/api ve Kasa arayüzü bağlandı.
  Önce kasayı şifreyle açıp Touch ID etkinleştirilir. Şifre değişikliği kaydı
  siler; anahtar kimliği değişmişse yeniden kayıt gerekir. Uyku/kilit sırasında
  bekleyen biyometrik işlem kasayı tekrar açamaz.
- `build/biometric-helper.js` ve `after-pack.js` mimariye uygun native helper
  hazırlar ve ad-hoc imzalar. Arm64 ve x86_64 helper derlemeleri doğrulandı.
  Native “olmayan item'ı oku” çağrısı beklenen Keychain item-not-found hatasını
  verdi; gerçek parmak iziyle kaydet/aç akışı **insan etkileşimiyle hâlâ denenmeli**.
- Otomatik kasa testleri Keychain sınırını taklit ederek şifreye geri dönüş,
  iptal, kilit sırasında yarış ve parola değişikliği davranışlarını sınar.
  Bunlar gerçek biyometrik donanım testinin yerine geçmez.

## Dizi/koleksiyon arayüzü

- Extractor metadata'sından ve S01E01 / 1.Sezon 1.Bölüm başlıklarından dizi/sezon/
  bölüm alanları alınır. Mevcut kayıtlar bir defalık migration ile tamamlanır.
- Ana sayfada aynı dizi tek açılır gruptadır; bölümler sezon/bölüm sırasında.
  “Bölümler birlikte” ile tekli görünüme dönülür. Her kartın `⋯ → Dizi / koleksiyon…`
  menüsünden koleksiyon atanabilir/çıkarılabilir. Arama/izlenme/kategori filtreleri
  korunur; ses dili ve altyazı bilgisi kartta gösterilir.
- Tasarım referansı: uygulamanın mevcut Home/Settings/Vault ekranları. 16:9 kart,
  sistem yazı tipi ve mevcut renk token'ları korundu. Refero rehberinin yerel
  `craft-details.md` kaynağından doğal `<details>` klavye davranışı, focus-visible,
  sabit görsel oranı ve reduced-motion ilkeleri kullanıldı; canlı Refero aracı
  mevcut değildi. Yeni bir genel görsel tasarım yapılmadı.

## Doğrulama ve devam

- `npm test`: **55/55 geçti**, atlanan test yok (bu makinede yt-dlp/FFmpeg var).
  Gerçek video testleri düz TS, AES-128, byte-range, CDN ön eki, fMP4 init,
  ayrı İngilizce ses, güvenli pause/resume, iptal ve hata HTML'ini kapsar.
  Yerel 403 → çerezli sayfadan tazele → başarılı dosya senaryosu **iki aktarım
  motorunda da** doğrulandı. Tam birim/entegrasyon turu yaklaşık 11 sn sürdü.
- `tests/manual/resolver-fixtures.js`: gerçek Chromium'da uzantısız/image MIME
  manifest, Next state, iki iframe altındaki POST JSON yanıtı, alternatif
  oynatıcı tıklaması; ayrıca sahte mp4 HTML/404 reddi ve gizlenmiş DASH DRM
  tanıması geçti. Gerçek kitaplıktan ayrı geçici profil kullanır.
- `npm run typecheck`, `npm run build`, JS syntax ve `git diff --check` geçti.
- `tests/manual/ui-smoke.js`: ayrı profil ile tek koleksiyonda 3 bölüm, sıralama,
  yeni ayarlar ve sıfır renderer error doğrulandı; ekran görüntüleri
  `/tmp/aio-ui-smoke-results/` altında üretildi.
- **0.13.0 Mac arm64** uygulaması yerel olarak paketlendi ve GitHub paketi de
  ayrıca kontrol edildi (yukarıdaki yayın doğrulaması). Yerel `--publish never`
  paketleme GitHub yayınına karışmadı. Windows paketi GitHub runner'da üretildi;
  Windows cihazında kurulum/gerçek video indirme sınanmadı. Gerçek Touch ID etkileşimi,
  tam uzunlukta film ve farklı ağlar için manuel test hâlâ değerli.
- Canlı test:
  `npx electron tests/manual/resolve-sites.js --own-sample --captions 'https://.../'`.
  `--own-sample` en fazla iki parça/track alır, yerel mux ve ffprobe kontrolü
  yapar, çıktıyı siler. `--captions` varsa Türkçe altyazı yanıtını kontrol eder.
  `--prefer-browser` önceki host profilini taklit eder. `--sample` eski yt-dlp
  karşılaştırma yoludur; seçenekleri birbirinden ayrı kullan.
- Sonraki değerli manuel doğrulama: tam bölüm indir/pause/uygulamayı yeniden
  aç/resume; kaynakta gerçek ses dilini dinleme; Türkçe altyazıyı tam dosyaya
  gömme ve senkron; gerçek Touch ID ile kaydet/aç. Bu denemeler yapılmış sayılmaz.
  Sitelerin alan adı/CDN/oynatıcı davranışı değişebileceği için iki URL'deki
  başarı tüm site ve gelecek sürümler için garanti değildir.

## Araştırmada kullanılan birincil kaynaklar

- [yt-dlp seçenekleri ve format seçimi](https://github.com/yt-dlp/yt-dlp/blob/master/README.md)
- [yt-dlp desteklenen siteler ve destek sınırları](https://github.com/yt-dlp/yt-dlp/blob/master/supportedsites.md)
- [FFmpeg HTTP yeniden bağlanma seçenekleri](https://ffmpeg.org/ffmpeg-protocols.html)
- [FFmpeg HLS demuxer ve format/uzantı seçenekleri](https://ffmpeg.org/ffmpeg-formats.html)
- [Electron WebRequest: gerçek istek başlıklarını yakalama](https://www.electronjs.org/docs/latest/api/web-request)
- [Apple: Keychain item'ına Touch ID erişimi](https://developer.apple.com/documentation/localauthentication/accessing-keychain-items-with-face-id-or-touch-id)
- [Apple: mevcut biyometrik kayıtla anahtar koruması](https://developer.apple.com/documentation/security/secaccesscontrolcreateflags/biometrycurrentset)
- [Electron: Touch ID penceresinin tek başına veri koruması olmadığı açıklaması](https://github.com/electron/electron/blob/main/docs/api/system-preferences.md)
