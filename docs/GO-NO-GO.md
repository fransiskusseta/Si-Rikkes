# Daftar go / no-go — 14 Desember 2026

Centang hanya jika sudah dicek di tempat, bukan karena fitur ada di kode.

## Belum boleh dipakai untuk data anak sungguhan jika salah satu ini belum beres

- [ ] Persetujuan RSAL, sekolah, dan orang tua/wali untuk memproses data kesehatan anak
- [ ] Keputusan tempat penyimpanan production (cloud Singapura saat ini hanya untuk data sintetis)
- [ ] Pendaftaran akun publik dimatikan di Supabase Auth
- [ ] Migrasi pada proyek `oebrrokxmtlbkzrggrlc` sudah ditinjau dan dijalankan pemilik
- [ ] Akun petugas per orang sudah dibuat, dicoba masuk, lalu akses bisa dicabut
- [ ] Dokter tiap pos sudah melihat formulir dan menyetujui istilah, termasuk kriteria dmft/DMFT dan sisa akar
- [ ] Latihan di lokasi dengan data sintetis: 4 pos, cari siswa, simpan, gagal jaringan, muat ulang
- [ ] Cetak contoh di printer yang akan dipakai, termasuk siswa dengan banyak temuan, lalu cek amplop tidak tertukar
- [ ] Formulir kertas 150 lembar sudah di meja sebagai cadangan
- [ ] Laptop cetak terkunci, Wi-Fi tidak terbuka, tidak ada sinkronisasi cloud lain

## Yang sudah bisa ditunjukkan dari uji pengembangan

- Skema, RLS, dan seed sintetis 150 siswa jalan di Postgres lokal
- Anon ditolak; petugas tidak membaca pos atau kegiatan lain; koordinator tidak melihat nama
- Odontogram: banyak temuan per gigi, hapus satu temuan, konflik gigi belum erupsi, indeks sesuai skenario di spec
- Belum diperiksa tidak dihitung dan tidak ditulis sebagai normal
- 150 laporan sintetis menjadi PDF A4 di peramban, identitas dan urutan kelas dicek
- `npm run build` menghasilkan situs statis

## No-go otomatis pada hari H

Jika identitas siswa bisa tertukar, simpanan palsu terlihat sukses saat server gagal, atau laporan menulis normal untuk pos yang belum diperiksa: berhenti dan pakai formulir kertas.
