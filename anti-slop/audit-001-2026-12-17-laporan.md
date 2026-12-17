# Laporan perbaikan audit 001

Tanggal: 17 Des 2026 · Disetujui: **nomor 1 sampai 11**. Nomor 12 sampai 18 tidak disentuh.

## Yang berubah

| No  | Temuan                                   | Perbaikan                                                                                                                                                                                                                                                                                                                                 | Berkas utama                                                        |
| --- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| 1   | `text-faint` 2,44:1                      | Token teks baru. Terang: `--muted` #4f535a (6,6:1 di sidebar), `--faint` #63676e (4,86:1 di sidebar, 5,07:1 di `surface-2`). Gelap: `--muted` #a6abb1 (7,7:1), `--faint` #878c93 (4,83:1 di `surface-2`).                                                                                                                                 | `src/index.css`                                                     |
| 2   | Teks berwarna di atas tint gagal kontras | Warna "tinta" untuk teks: `text-uang-ink` (#8a6510, 4,75:1 di tint kuning), `text-tentir-ink`, `text-pulih-ink`. `--ok` terang #1f7a52 (5,3:1), `--danger` terang #b23e47 (5,7:1). Teks di atas isian memakai `text-on-fill` (putih di terang, gelap di gelap). Sel jaga di kalender memakai ungu yang digelapkan (`JAGA_FILL`, 5,4:1).   | `src/index.css`, 41 pemakaian kelas, `dayTypeColors.ts`             |
| 3   | Target sentuh kecil                      | Seluruh baris tugas jadi area ketuk (tinggi 59 px). Lingkaran centang tunggal diberi area ketuk tak terlihat ±44 px. Kotak Habit 38 px + area 44 px. Tombol hapus Checkpoint diperluas.                                                                                                                                                   | `Check.tsx`, `TodayList.tsx`, `HabitPage.tsx`, `CheckpointCard.tsx` |
| 4   | Kursor                                   | Satu aturan di lapisan dasar CSS: `pointer` untuk kontrol aktif, `not-allowed` untuk yang nonaktif.                                                                                                                                                                                                                                       | `src/index.css`                                                     |
| 5   | Habit otomatis seperti kotak centang     | Baris "otomatis" kini status (ikon lingkaran putus-putus / tercentang, "tercapai / belum tercapai · dari …"), dengan tombol nyata: **Isi/Ubah jam tidur** membuka lembar Tidur; **Sudah, ≤ 21.00 / Lewat** mengisi jam berhenti kerja langsung. Sesi tentir hanya status.                                                                 | `TodayList.tsx`                                                     |
| 6   | Layar pertama HP berisi kekurangan       | Di HP, peringatan yang tidak bisa diselesaikan hari ini (soal mingguan, uang) tidak lagi jadi judul; judulnya arah hari. Catatan lain dilipat di "N catatan lain". Tidur kurang, jadwal bentrok, dan energi rendah tetap boleh jadi judul. Laptop tidak berubah.                                                                          | `Hero.tsx`                                                          |
| 7   | Streak & lolos tersembunyi di HP         | Strip baru: "3 dari 10 · lolos di 6" dengan garis ambang 60%, berubah hijau "Lolos" saat tercapai; streak selalu tampil ("aman (jaga)" di hari jaga/pasca); XP hari ini; cincin level. Strip pindah tepat di bawah Hero.                                                                                                                  | `GameStrip.tsx`, `BerandaPage.tsx`                                  |
| 8   | Mengisi tersebar                         | Check-in malam kini mencakup tidur, habit, mutaba'ah, **berhenti kerja**, **pindahkan sisa tugas**, besok, suasana hati, dan **energi**. Di HP mulai 17.00 kartu Energi dan Mutaba'ah tidak tampil (sudah ada di Check-in) dan kartu Tutup hari dihapus dari HP. Pagi dan siang kartu itu tetap ada. Laptop tidak berubah.                | `CheckIn.tsx`, `BerandaPage.tsx`                                    |
| 9   | Perkiraan tidur tersimpan diam-diam      | Tidur hanya disimpan bila diubah dengan −/+ atau lewat tombol **Pakai perkiraan**. Status jelas: "belum diisi" / "sudah tercatat" / "diubah". Tidur yang sudah tercatat (mis. dari Bangun) tidak ditimpa.                                                                                                                                 | `CheckIn.tsx`                                                       |
| 10  | Selesai tanpa imbalan                    | Layar penutup di dalam lembar: "Hari ini tercatat", XP, Lolos/Belum lolos (x dari y), tipe hari besok, dan satu kalimat streak ("Kurang 3 centang lagi untuk lolos…" atau "Streak 9 hari terjaga"). Kartu di Beranda menjadi "Hari ini sudah dicatat" dengan XP dan status lolos hari itu.                                                | `CheckIn.tsx`                                                       |
| 11  | Sekali bolong susah kembali              | Kartu **Kemarin belum dicatat** (Isi kemarin / Lewati) bila kemarin sudah masa pakai, belum check-in, bukan jaga, dan belum beku. Check-in untuk kemarin menulis ke tanggal kemarin. Jendela isi mundur bawaan **1 → 2 hari** (bisa diubah di Setelan; hari yang sudah beku tetap beku). Teks di halaman Habit dan DESIGN.md disesuaikan. | `CheckIn.tsx`, `rules.ts`, `HabitPage.tsx`, `DESIGN.md`             |

## Bukti uji

Dijalankan: `npm run dev` + data contoh, iPhone 13 (WIB), jam 06.15 dan 19.30, tema terang dan gelap; laptop 1280 px.

Klik satu per satu (terang dan gelap, keduanya tanpa galat konsol):

- "2 catatan lain" → terbuka dan tertutup.
- Strip: `aria-valuetext` "3 dari 10 · lolos di 6".
- Baris tugas: ketuk **judul** → tercentang; ketuk lagi → batal. Tinggi area ketuk 59 px.
- "Isi jam tidur" → lembar Tidur terbuka; Escape → tertutup.
- "Sudah, ≤ 21.00" → `aria-checked=true`; ketuk lagi → `false`.
- "Isi kemarin" → lembar "Check-in Rabu 16 Des" → Selesai → "Kemarin tercatat" → Tutup → kartu hilang.
- Check-in malam → energi 4 → `aria-checked=true` → "Pindahkan sisa tugas" ada → Selesai → "Hari ini tercatat" → "Selamat istirahat" → kartu jadi "Hari ini sudah dicatat".
- Halaman Habit: kotak 38 × 38 px. Kursor tombol: `pointer`.
- Laptop: susunan dua kolom utuh, kartu Kemarin di kolom kanan, tanpa galat.

Tes otomatis baru (`CheckIn.test.tsx`, 5 tes): perkiraan tidur tidak disimpan tanpa diubah; Pakai perkiraan dan +/− menyimpan; tidur tercatat tidak ditimpa dan ringkasan tampil; check-in kemarin menulis ke tanggal kemarin; kartu kemarin tidak muncul untuk jaga, setelah dilewati, atau setelah dicatat. Tiga tes lama yang mengunci bawaan 1 hari diperbarui ke 2 hari.

Hasil: `oxlint` 0, `prettier --check` lolos, `tsc -b` lolos, **508/508 tes lolos**, `vite build` lolos.

## Delivery Gate (scoped)

- **R-02 PASS**: tidak ada em dash di teks baru (dicek dengan grep di berkas yang diubah).
- **R-03 PASS**: di 390 px tidak ada luapan (diukur: `scrollWidth` 390 = lebar layar di Beranda, Habit, Kalender; lembar Check-in 388 = 388); baris "Berhenti kerja" yang sempat terjepit dipindah ke baris sendiri. Target sentuh: baris tugas 59 px, kotak Habit 44 px efektif, tombol baru `min-h-9`/`min-h-11` atau area diperluas.
- **R-17 / R-36 / R-38 PASS**: semua angka baru (x dari y, XP, streak) dihitung dari data sendiri; tidur tidak lagi dicatat dari perkiraan tanpa persetujuan.
- **R-25 PASS** untuk token yang diubah (angka di atas, diukur dengan rumus WCAG). Tidak diukur: teks di atas cahaya radial Hero; cahayanya pucat (opasitas 30%) dan teksnya `--text`/`--muted`.
- **R-26 PASS**: tidak ada lagi kontrol yang hanya memunculkan toast di baris otomatis; semua tombol baru melakukan aksinya (lihat bukti klik).
- **R-27 PASS**: lembar check-in punya keadaan memuat ("Memuat…"); strip punya keadaan "Pilih tipe hari dulu" dan "Belum ada isi hari ini"; kartu kemarin adalah keadaan "terlewat".
- **R-32 PASS**: semua kontrol baru adalah `<button>`/`<summary>` asli; lembar ditutup dengan Escape (diuji). Tidak ada `outline: none` baru.
- **R-34 PASS**: terang dan gelap dicek di HP; `--on-fill` menjaga teks di atas isian di kedua tema.
- **R-35 PASS**: lihat Bukti uji.
- **R-39 PASS**: kursor tangan di lapisan dasar; tiap kontrol punya nama (judul tugas sebagai `aria-label`, radiogroup berlabel); gerak baru (`animate-pop-in`) ikut mati di _Kurangi Gerakan_.
- **R-19 PASS**: satu animasi baru (ikon centang di layar penutup), tujuannya memberi rasa selesai sesuai DESIGN.md › Gerak.
- **Liveliness PASS**: satu aksen di momen kunci (hijau hanya saat lolos dan di layar penutup); satu titik fokus per layar HP (arah hari di Hero, lalu strip kemajuan).
- **Blok di luar edit ini**: label kapital (no. 14), "Buka →" (no. 16), ikon Checkpoint (no. 17), em dash lama (no. 18), Catat cepat Harian (no. 12), dan ajakan pengingat (no. 13) belum dikerjakan karena tidak dipilih.

## Catatan

- Perubahan bawaan isi mundur ke 2 hari ikut mengubah aturan game. Kalau kamu lebih suka 1 hari, ubah di Setelan › Isi mundur; kartu "Kemarin belum dicatat" tetap jalan selama kemarin belum beku.
- Di layar lebar (iPad/laptop) Beranda sengaja tidak diubah selain strip, kartu Kemarin, dan Check-in baru, karena peran laptop di DESIGN.md adalah merencanakan, bukan mengisi cepat.
