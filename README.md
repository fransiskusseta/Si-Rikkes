# SI-RIKKES

Aplikasi web mobile-first untuk skrining kesehatan sekolah: pos Umum, Gigi (odontogram dentisi campuran), THT, dan Mata. Hasil beberapa pos digabung per siswa, progres dipantau, dan laporan A4 dicetak dari peramban.

Proyek Supabase yang dituju: `oebrrokxmtlbkzrggrlc` (`https://oebrrokxmtlbkzrggrlc.supabase.co`), region Singapura. Migrasi di repo ini **belum** dijalankan ke proyek itu. Jangan memasukkan data anak sungguhan sebelum daftar go/no-go di `docs/GO-NO-GO.md` lulus. Data di seed bersifat sintetis.

Docadox dan Buddy OS tidak dipakai dan tidak diubah.

## Menjalankan lokal

```bash
npm ci
npm run dev
```

Buka `http://localhost:5173`. Tanpa env, halaman masuk menjelaskan bahwa kunci belum diisi dan tidak ada pendaftaran mandiri.

Salin `.env.example` menjadi `.env.local` setelah ada publishable key dari dashboard Supabase. Jangan menaruh `service_role` di env frontend atau di git.

## Migrasi

Jalankan berurutan di SQL editor proyek `si-rikkes` (peran postgres), atau `supabase db push` jika CLI sudah tertaut ke proyek ini saja:

1. `supabase/migrations/20261206100000_schema.sql`
2. `supabase/migrations/20261206110000_rls.sql`
3. `supabase/migrations/20261206120000_functions.sql`
4. `supabase/migrations/20261206130000_harden_trigger_fn_and_search_path.sql`

Berkas keempat sudah terpasang langsung di proyek hosting (cabut `EXECUTE` pada `public.tg_touch_dental()` dari `public`, `anon`, dan `authenticated`; `search_path = public, pg_catalog` pada `is_valid_fdi`, `is_valid_visus`, `ent_finding_ok`, dan `dental_finding_shape_ok`). Jangan menjalankannya dua kali jika histori migrasi hosting sudah mencatat versi itu. Salinan di repo membuat checkout sama dengan database.

RLS memaksa penolakan bawaan. `anon` tidak mendapat hak baca tabel. Peran aplikasi ada di `event_memberships`, bukan di `user_metadata`.

Langkah manual yang tidak bisa dilakukan dari SQL aplikasi:

- Matikan pendaftaran publik di Authentication.
- Buat akun petugas di Authentication, lalu admin menambah UUID-nya di menu Petugas.
- Admin pertama tidak bisa membuat dirinya lewat UI. Setelah user Auth ada, sisipkan kegiatan dan keanggotaan `admin` lewat SQL editor (peran postgres), atau promosikan baris `event_memberships` yang sudah ada. Fungsi `add_membership` menolak perubahan terhadap diri sendiri.

## Seed sintetis

`supabase/seed/synthetic.sql` untuk Postgres lokal yang sudah memakai `supabase/tests/00_local_auth_stub.sql`. Isinya 150 siswa SDN sintetis (6 kelas, kelompok A 38, B 37, C 38, D 37), 600 pemeriksaan, akun staf stub, plus satu kegiatan lain untuk uji isolasi. Termasuk banyak temuan gigi, data parsial, rujukan, pengukuran ekstrem yang masih lolos batas, dan pos yang belum diperiksa.

Jangan menjalankan berkas itu di proyek hosting: ia menulis `auth.users`.

`supabase/seed/synthetic_hosted.sql` aman untuk SQL editor proyek `oebrrokxmtlbkzrggrlc` setelah migrasi. Berkas itu tidak menulis `auth.users`, `public.staff_profiles`, atau `public.event_memberships`. `created_by`, `examiner_user_id`, `verified_by`, dan `verified_at` dibiarkan null. `examinations_verify_chk` hanya mengizinkan pengesahan jika `verified_at` dan `verified_by` sama-sama terisi, jadi baris ini tetap berisi temuan klinis tetapi belum disahkan. Tidak ada baris cetak. Event SDN sintetis memakai id `30cd5838-4d10-4f00-93ef-a2c61550e658`. Jika baris event itu sudah ada, nama yang tersimpan tidak ditimpa; pos, kelas, kelompok, dan siswa yang belum ada ditambahkan. Menjalankan ulang berkas yang sama melewati baris yang sudah ada. Bukan data anak sungguhan, dan bukan pengganti daftar siswa acara.

Buat ulang kedua berkas setelah mengubah kohort:

```bash
npm run generate:seed
```

## Admin pertama

Event yang sudah ada di hosting: `30cd5838-4d10-4f00-93ef-a2c61550e658`.

Buat user di Authentication (pendaftaran publik tetap mati), ganti email di `supabase/bootstrap/first_admin.sql`, lalu jalankan berkas itu di SQL editor. Skrip menyisipkan `public.staff_profiles` (`user_id` dari `auth.users`, `full_name` 2–120 karakter) dan `public.event_memberships` (`role = 'admin'`, `station_id` null, `status = 'active'`). Peran admin tidak boleh punya `station_id`. Keanggotaan unik per `(event_id, user_id)`.

## Uji

```bash
npm test          # unit: odontogram, validasi, gabungan pos, impor, laporan
npm run test:print # 150 laporan menjadi PDF A4 lewat Chromium
npm run test:db    # migrasi + seed + RLS pada Postgres lokal
npm run test:e2e   # asap halaman masuk
npm run build      # typecheck + situs statis di dist/
```

`test:print` butuh Playwright Chromium dan `pdftotext` (paket `poppler-utils`). `test:db` butuh peran Postgres lokal yang bisa `createdb` lewat socket `/var/run/postgresql`.

## Deploy

Targetnya situs statis Render: build `npm ci && npm run build`, terbitkan `dist`. Router adalah `HashRouter` karena rewrite `/*` → `/index.html` tidak diterapkan oleh Render meskipun sudah disimpan di dashboard. Muat ulang memakai `https://si-rikkes-web.onrender.com/#/kegiatan/<id>/...` dan hanya meminta `/`. QR tidak berubah (token hex). Site URL Supabase tetap root tanpa hash; alur auth adalah PKCE (`?code=`). Detail ada di `docs/DEPLOY.md`. Jangan mengaitkan blueprint ke layanan Docadox atau Buddy. Isi `VITE_SUPABASE_PUBLISHABLE_KEY` di dashboard, bukan di repo.

PDF dibuat di peramban petugas cetak. Tidak ada server aplikasi.

## Dependensi dan npm audit

`npm ci` pada Render melaporkan 6 temuan (1 moderate, 3 high, 2 critical) pada lockfile sebelumnya. Setelah penyesuaian versi:

- `react-router-dom` 7.10.1 → 7.18.7. Ini masuk bundel produksi (`BrowserRouter`, `Link`, `useNavigate`). Beberapa temuan aslinya hanya berlaku untuk SSR/RSC; bump tetap dilakukan karena paketnya ikut terkirim.
- `vite` 6.4.1 → 6.4.6. DevDependency. Kerentanan ada di dev server dan `launch-editor`, bukan di `dist/`.
- `vitest` 3.2.4 → 4.1.12, yang membawa `@vitest/mocker` dan `tinypool`. Dev-only (uji). Tidak masuk bundel situs.

## Yang belum selesai atau belum diverifikasi

- Empat migrasi di repo ini sudah ada di Supabase `oebrrokxmtlbkzrggrlc` (yang keempat sempat dipasang langsung, lalu disalin ke repo). Security advisor belum dibaca di sini. Seed hosting belum dijalankan dari pekerjaan ini.
- Situs Render belum dibuat. URL staging tidak ada.
- Login Auth sungguhan, pemindaian QR di HP Android/iOS, dan jaringan lokasi belum diuji. Kode kamera ada, tetapi uji otomatis hanya memakai ketikan dan berkas.
- Cetak fisik dua printer, waktu amplop 150 laporan, latihan putus jaringan di lokasi, backup/restore, dan deployment lokal RSAL belum dilakukan. Angka waktu di uji PDF adalah waktu membuat berkas di peramban, bukan waktu printer.
- Mode offline, PWA, dan cache data medis sengaja tidak dibuat.
- Klasifikasi gizi anak tidak dihitung. Ambang visus tidak otomatis menjadi kelainan.
- Tidak ada uji beban 10–20 akun bersamaan terhadap Supabase sungguhan. Uji idempotensi dan konflik versi ada di Postgres lokal, berurutan.
- Persetujuan institusi, orang tua, dan istilah klinis final belum ada.

## Keputusan yang perlu konfirmasi klinisi atau pemilik

- Sisa akar dihitung sebagai komponen karies (d/D), sekali per gigi. Belum statistik resmi.
- Gigi hilang karena sebab lain dan tanggal fisiologis tidak masuk m/M. Hanya hilang karena karies.
- Gigi dengan tambalan dan karies aktif dihitung sekali sebagai d/D, bukan juga f/F.
- Indeks definitif hanya jika pos gigi selesai, protokol ditandai lengkap, ada minimal satu status gigi, dan tidak ada temuan tanpa status. Selain itu: tidak tersedia atau parsial, tanpa angka.
- Tombol eksplisit hanya mengisi status "ada" pada gigi yang belum punya status dan tidak menghapus temuan.
- Satu akun hanya satu peran per kegiatan. Yang mengisi adalah petugas pos; yang mengesahkan adalah verifikator atau admin.
- Koordinator melihat angka, bukan nama. Petugas cetak melihat rincian klinis hanya setelah pengesahan; sebelum itu laporan menulis "Menunggu pengesahan".
- Penilaian sextant tidak dipakai. Odontogram yang menentukan kelengkapan gigi. Baris sextant yang sudah tersimpan tidak dihapus dan tidak ditampilkan.
- Batas simpan antropometri: berat lebih dari 2 kg dan kurang dari 200 kg; tinggi lebih dari 40 cm dan kurang dari 220 cm. Di luar itu ditolak. Nilai ekstrem di dalam batas hanya peringatan.
- Pembagian kelompok memakai asumsi spec: kelas 2 dan 5 dibelah 13 dan 12 siswa. Daftar asli yang menentukan.
- Pendengaran "normal" hanya jika pemeriksaan dilakukan, metode terisi, dan kedua telinga punya hasil.
