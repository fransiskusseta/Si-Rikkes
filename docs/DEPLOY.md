# Deploy situs statis

Aplikasi memakai `HashRouter`. Alamat yang dibuka petugas berbentuk `https://si-rikkes-web.onrender.com/#/kegiatan/<id>/cari`. Tanda pagar tidak dikirim ke Render, jadi muat ulang hanya meminta `/`, yang sudah terbukti menjawab 200. QR kartu tetap berisi token hex, bukan URL.

Jika suatu berkas HTML tetap terbuka pada path biasa (`/kegiatan` atau `404.html`), skrip di `index.html` memindahkan path itu ke hash dan menaruh query (`?code=`) di depan hash supaya login PKCE Supabase tidak tertimpa. Site URL tetap `https://si-rikkes-web.onrender.com` tanpa hash.

Dokumen Render untuk situs statis mengakhiri path tanpa berkas pada 404 teks, dan tidak menjanjikan `404.html`. Berkas `dist/404.html` tetap disalin sebagai cadangan jika CDN menyajikannya. Status 404 pada dokumen itu tidak menghentikan skrip: halaman langsung pindah ke `/#/...` yang menjawab 200. Nested path tanpa hash tetap 404 selama rewrite tidak jalan; tautan di dalam aplikasi tidak memakai path itu.

`render.yaml` sudah memuat rewrite yang benar:

```yaml
routes:
  - type: rewrite
    source: /*
    destination: /index.html
```

Repo ini tidak punya `_redirects`, `404.html`, `static.json`, atau `base` Vite selain `/`. Header di `render.yaml` tidak mengganti rewrite. Tidak ada berkas yang sengaja menimpa aturan dashboard.

`npm run build` juga menyalin `index.html` ke `dist/masuk/index.html`, `dist/masuk.html`, `dist/kegiatan/index.html`, dan `dist/kegiatan.html`. Render bisa menyajikan path itu dari berkas meski rewrite diabaikan. Path bersarang seperti `/kegiatan/<id>/cari` tetap butuh rewrite. Router punya `/masuk` (sama dengan halaman masuk) dan halaman "tidak ditemukan" untuk alamat lain, setelah `index.html` benar-benar terkirim.

## Rewrite manual

1. Dashboard Render → service `si-rikkes-web` → **Redirects/Rewrites**.
2. Tambah aturan:
   - Source: `/*`
   - Destination: `/index.html`
   - Action: **Rewrite** (bukan Redirect).
3. Simpan, lalu buka `https://<service>.onrender.com/kegiatan` langsung. Harus tampil aplikasi, bukan 404 CDN.

Header yang dimaksud di `render.yaml` (cache `index.html` no-cache, aset ber-hash immutable, `X-Frame-Options`, `Referrer-Policy`, `X-Content-Type-Options`) juga perlu dicek di **Headers** jika API melewatinya.

Build: `npm ci && npm run build`. Publish directory: `dist`. Env: `VITE_SUPABASE_URL=https://oebrrokxmtlbkzrggrlc.supabase.co` dan `VITE_SUPABASE_PUBLISHABLE_KEY` dari dashboard. Bukan `service_role`.

Jangan mengaitkan blueprint ini ke layanan Docadox atau Buddy.
