# WASM CORE

Tarayıcıda çalışan hafif Linux masaüstü demosu. `copy/v86` x86 emülatörünü ve WASM JIT'ini çalıştırır; TinyCore Linux'un JWM masaüstü ve Apps paket yöneticisi tarayıcıda açılır.

## Ağ ve fare

Misafir Linux'un internet erişimi, TLS üzerinden `wisp.freewisp.org` genel WISP aktarıcısını kullanır. Bu servis üçüncü tarafça işletilir; erişilebilirliği ve veri uygulamaları bu projenin kontrolünde değildir. Üretim veya hassas kullanım için kendi v86 uyumlu WISP aktarıcınızı çalıştırıp `src/main.js` içindeki `assets.relay` değerini değiştirin. Fareyi Linux ekranında kullanmak için ekrana tıklayın; imleç kilidi desteklenmiyorsa fareyi ekranın içinde hareket ettirin. Kilidi `Esc` ile bırakabilirsiniz.

## Dil seçimi

Tek dil seçicisi hem siteyi hem Linux misafirini kontrol eder. Tercih çerezlerde saklanır; Linux seçilen dili sonraki açılışta `lang=`/`kmap=` parametreleriyle uygular. Site, Türkçe ve İngilizce için tam metinlere; diğer diller için temel arayüz çevirilerine sahiptir ve henüz çevrilmemiş metinlerde İngilizce kullanır.

Linux tarafında locale ve klavye düzeni TinyCore 11 imajında yüklü locale/keymap verisine bağlıdır. Bazı dillerde klavye `us` düzenine düşer; `lang=` seçimi misafir masaüstü ve paketlerin tümünü çevirmeyi garanti etmez.

## Geliştirme

```sh
npm install
npm run dev
```

Üretim derlemesi:

```sh
npm run build
npm run preview
```

## Vercel'e yayınlama

### GitHub ile (önerilen)

1. Proje klasörünü GitHub'da oluşturduğun boş bir depoya gönder. İlk kez gönderiyorsan proje klasöründe:

   ```sh
   git init
   git add .
   git commit -m "Initial WASM CORE release"
   git branch -M main
   git remote add origin https://github.com/<kullanici-adin>/wasm-core.git
   git push -u origin main
   ```

2. [Vercel](https://vercel.com/)'e giriş yapıp **Add New → Project** seç ve GitHub deposunu içe aktar.
3. Root Directory proje kökü (`./`) olsun. `vercel.json` yapılandırması Vite, `npm run build` ve `dist` çıktı klasörünü ayarlar.
4. **Deploy**'a bas. Ek environment variable veya backend ayarı gerekmez.
5. Sonraki `main` push'ları otomatik production dağıtımı, diğer branch/PR'lar preview dağıtımı oluşturur.

### Vercel CLI ile

Proje klasöründe:

```sh
npx vercel login
npx vercel
npx vercel --prod
```

Dağıtımdan önce yerel production derlemesini kontrol etmek için:

```sh
npm install
npm run build
npm run preview
```

Linux ISO'su, FAT16 uzantı diski ve v86 WASM dosyaları statik varlık olarak yayımlanır.

## Kaynaklar

- [copy/v86](https://github.com/copy/v86) — BSD-2-Clause; `v86` npm paketi `0.5.494` sürümünde sabitlenmiştir.
- [Tiny Core Linux](https://www.tinycorelinux.net/) — GPL lisanslı Linux dağıtımı. 11.0 ISO, v86 test imajı kaynağından alınmıştır.

İlk açılışta yaklaşık 20 MB'lık TinyCore ISO'su ve v86'nın SeaBIOS dosyaları yüklenir. ISO, `public/tinycore-11.0.iso` içinde yayımlanan statik dosyadır. `THIRD_PARTY_NOTICES.md` lisans bildirimlerini içerir.
