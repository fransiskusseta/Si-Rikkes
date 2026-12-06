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

RLS memaksa penolakan bawaan. `anon` tidak mendapat hak baca tabel. Peran aplikasi ada di `event_memberships`, bukan di `user_metadata`.

Langkah manual yang tidak bisa dilakukan dari SQL aplikasi:

- Matikan pendaftaran publik di Authentication.
- Buat akun petugas di Authentication, lalu admin menambah UUID-nya di menu Petugas.
- Admin pertama tidak bisa membuat dirinya lewat UI. Setelah user Auth ada, sisipkan kegiatan dan keanggotaan `admin` lewat SQL editor (peran postgres), atau promosikan baris `event_memberships` yang sudah ada. Fungsi `add_membership` menolak perubahan terhadap diri sendiri.

## Seed sintetis

`supabase/seed/synthetic.sql` untuk Postgres lokal yang sudah memakai `supabase/tests/00_local_auth_stub.sql`. Isinya 150 siswa SDN sintetis (6 kelas, kelompok A 38, B 37, C 38, D 37), 600 pemeriksaan, plus satu kegiatan lain untuk uji isolasi. Termasuk banyak temuan gigi, data parsial, rujukan, pengukuran ekstrem yang masih lolos batas, dan pos yang belum diperiksa.

Jangan menjalankan berkas itu di proyek hosting: ia menulis `auth.users` versi stub. Hasil uji lokal yang memakai seed ini tidak sama dengan data acara.

Buat ulang berkas seed setelah mengubah kohort:

```bash
npm run generate:seed
```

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

Targetnya situs statis Render: build `npm ci && npm run build`, terbitkan `dist`, rewrite SPA ke `index.html`. Contoh ada di `render.yaml`. Berkas itu **belum** diterapkan. Jangan mengaitkannya ke layanan Docadox atau Buddy. Isi `VITE_SUPABASE_PUBLISHABLE_KEY` di dashboard, bukan di repo.

PDF dibuat di peramban petugas cetak. Tidak ada server aplikasi.

## Yang belum selesai atau belum diverifikasi

- Migrasi belum dijalankan di Supabase `oebrrokxmtlbkzrggrlc`. Security advisor belum dibaca.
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
- Sextant adalah lokasi singkat, bukan CPI WHO. Baik/sedang/buruk belum memakai kriteria dokter gigi yang ditandatangani.
- Batas simpan antropometri: berat lebih dari 2 kg dan kurang dari 200 kg; tinggi lebih dari 40 cm dan kurang dari 220 cm. Di luar itu ditolak. Nilai ekstrem di dalam batas hanya peringatan.
- Pembagian kelompok memakai asumsi spec: kelas 2 dan 5 dibelah 13 dan 12 siswa. Daftar asli yang menentukan.
- Pendengaran "normal" hanya jika pemeriksaan dilakukan, metode terisi, dan kedua telinga punya hasil.
