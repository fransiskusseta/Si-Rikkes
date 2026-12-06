# Deploy situs statis

Aplikasi memakai `BrowserRouter`. Alamat seperti `/kegiatan/...` hanya jalan jika CDN mengembalikan `index.html` untuk setiap path. Build tidak punya server.

`render.yaml` sudah memuat rewrite yang benar:

```yaml
routes:
  - type: rewrite
    source: /*
    destination: /index.html
```

Penerapan lewat API Render tidak memasang rewrite itu, jadi deep link saat ini 404. Pasang aturan yang sama di dashboard. Jangan mengganti router menjadi hash.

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
