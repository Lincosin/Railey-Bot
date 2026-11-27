# Railey --- Spesifikasi dan Panduan Pengembangan untuk Antigravity

> Dokumen ini menjadi _project brief_, spesifikasi teknis, dan instruksi
> kerja bagi Antigravity untuk membangun WhatsApp bot multifungsi secara
> bertahap di Windows 11.

## 1. Ringkasan proyek

**Nama proyek:** Railey\
**Tujuan:** Membuat bot WhatsApp multifungsi yang dapat menerima pesan
dan file, menjalankan perintah, memproses media/dokumen, lalu
mengirimkan hasilnya kembali melalui WhatsApp.

### Target lingkungan pengembangan

---

Komponen Spesifikasi

---

OS Windows 11 64-bit

CPU Intel Core i5 generasi 11--12

RAM 8 GB

SSD 256 GB, tersedia lebih dari 50 GB

Folder proyek `D:\ngoding\railey`

Runtime Node.js LTS yang kompatibel dengan
dependensi

Package manager npm

Bahasa utama JavaScript (ES Modules)

Koneksi WhatsApp tahap prototipe Baileys (library tidak resmi)

Pengolahan gambar Sharp

Pengolahan video/audio/GIF FFmpeg

Pengolahan PDF pdf-lib dan utilitas tambahan bila
diperlukan

Database awal SQLite

Editor/IDE Antigravity

---

**Kondisi perangkat:** Cukup untuk development lokal dan pengujian
dengan beban ringan. Proses video besar, banyak pekerjaan bersamaan, dan
AI lokal dapat membebani RAM/CPU. Jangan menjalankan banyak proses berat
secara paralel.

## 2. Tujuan dan ruang lingkup fitur

Bangun aplikasi secara modular. Jangan membuat seluruh fitur sekaligus.
Mulai dari koneksi dan fondasi yang stabil.

### 2.1 Fitur inti WhatsApp

- Menghubungkan nomor WhatsApp melalui alur pairing yang didukung
  library.
- Menyimpan session secara lokal dengan aman.
- Menangani pesan teks dan media masuk.
- Mengirim balasan teks, gambar, dokumen, audio, dan stiker sesuai
  kemampuan library.
- Perintah menu bantuan.
- Penanganan error dan logging.
- Reconnect yang terkontrol tanpa loop agresif.
- Daftar admin dan user.
- Pembatasan penggunaan dan validasi input.

### 2.2 Sticker Maker

- Gambar JPG/JPEG/PNG/WEBP menjadi stiker statis.
- GIF menjadi stiker animasi jika memenuhi batasan WhatsApp.
- Video pendek menjadi stiker animasi.
- Stiker menjadi gambar jika format dan tipe stiker memungkinkan.
- Crop/resize dan optimasi ukuran sebelum dikirim.
- Validasi durasi, dimensi, ukuran file, serta format.
- Berikan pesan error yang jelas jika file tidak memenuhi batas.

**Catatan:** Jangan menganggap semua GIF/video bisa langsung menjadi
stiker. Buat proses normalisasi media dan uji kompatibilitas hasil
terhadap WhatsApp. Jangan menjanjikan dukungan animasi sebelum pengujian
nyata berhasil.

### 2.3 File Converter dan PDF Tools

Prioritas awal: - JPG/PNG menjadi PDF. - PDF menjadi gambar per
halaman. - Menggabungkan PDF. - Memisahkan halaman PDF. - Mengompres PDF
jika metode yang digunakan aman dan hasilnya dapat divalidasi.

Fitur lanjutan, implementasikan setelah fondasi stabil: - DOCX/PPTX/XLSX
ke PDF (mungkin memerlukan LibreOffice). - PDF ke DOCX (hasil konversi
dapat berubah tata letak; jelaskan keterbatasannya). - Format dokumen
lain sesuai library/tool yang tersedia.

Jangan mengklaim konversi PDF ke Word sempurna. Pertahankan file asli
dan beri tahu pengguna bahwa hasil perlu diperiksa.

### 2.4 Image Tools

- Konversi JPG, PNG, WEBP.
- Resize dengan mempertahankan rasio aspek secara default.
- Kompresi dengan pilihan kualitas.
- Rotasi dan crop dasar.
- Grayscale.
- Metadata dasar bila diperlukan.
- Penghapusan background hanya sebagai fitur opsional; evaluasi model
  lokal/API, ukuran model, kebutuhan RAM, lisensi, dan biaya sebelum
  mengaktifkannya.

### 2.5 Video, GIF, dan Audio Tools

Gunakan FFmpeg melalui `child_process` dengan argumen array dan
`shell: false` jika memungkinkan. Jangan menyusun perintah shell dari
teks pengguna.

Fitur: - Video ke GIF. - GIF ke MP4. - Video ke audio (MP3/AAC). -
Konversi format audio. - Potong video/audio dengan batas input yang
jelas. - Kompres video. - Ambil thumbnail. - Ekstrak metadata media.

Batas awal yang dapat dikonfigurasi: - Ukuran file masuk maksimum: 30
MB. - Maksimum proses media bersamaan: 1 (naikkan ke 2 hanya setelah
pengujian RAM). - Durasi video untuk sticker: batasi sesuai persyaratan
stiker WhatsApp yang diuji. - Temporary storage: target maksimum 2 GB. -
Timeout proses: konfigurabel; hentikan proses yang melewati batas. -
Tolak file yang tidak dikenal atau rusak dengan pesan yang ramah.

### 2.6 Audio Tools

- MP4/video menjadi audio.
- WAV menjadi MP3 dan sebaliknya jika codec tersedia.
- Trim audio.
- Kompres audio.
- Voice note ke teks sebagai fitur opsional (memerlukan
  engine/model/API; hitung biaya dan resource sebelum mengaktifkan).
- Text-to-speech opsional.

### 2.7 Tools tambahan

- QR Code generator.
- Kalkulator sederhana.
- Generator password acak yang aman.
- Translate teks melalui provider yang dipilih kemudian.
- AI Assistant dan ringkasan dokumen sebagai fitur opsional.
- Jangan mengaktifkan layanan API berbayar tanpa persetujuan pemilik
  proyek.

## 3. Arsitektur yang diinginkan

Pisahkan lapisan koneksi, command handler, service pemrosesan, database,
dan utilitas.

```text
Railey/
├── src/
│   ├── index.js
│   ├── core/
│   │   ├── connection.js
│   │   ├── messageHandler.js
│   │   ├── commandRouter.js
│   │   └── lifecycle.js
│   ├── commands/
│   │   ├── menu.js
│   │   ├── sticker.js
│   │   ├── converter.js
│   │   ├── image.js
│   │   ├── video.js
│   │   ├── audio.js
│   │   ├── pdf.js
│   │   └── admin.js
│   ├── services/
│   │   ├── ffmpegService.js
│   │   ├── imageService.js
│   │   ├── stickerService.js
│   │   ├── pdfService.js
│   │   └── fileService.js
│   ├── database/
│   │   ├── database.js
│   │   └── repositories/
│   ├── middleware/
│   │   ├── accessControl.js
│   │   ├── rateLimit.js
│   │   └── validation.js
│   └── utils/
│       ├── logger.js
│       ├── paths.js
│       ├── fileManager.js
│       └── errors.js
├── config/
│   └── settings.js
├── storage/
│   ├── temp/
│   └── sessions/
├── logs/
├── tests/
├── .env.example
├── .gitignore
├── package.json
└── README.md
```

Antigravity boleh menyarankan perubahan struktur jika ada alasan teknis
yang kuat, tetapi jelaskan alasannya sebelum melakukan perubahan besar.

## 4. Dependensi dan aturan pemilihan versi

Gunakan versi stabil yang kompatibel dan periksa dokumentasi resmi
sebelum memasang atau memperbarui paket.

Calon dependensi: - `@whiskeysockets/baileys` untuk koneksi WhatsApp
tidak resmi. - `sharp` untuk pemrosesan gambar. - `pdf-lib` untuk
manipulasi PDF dasar. - `dotenv` untuk konfigurasi environment. - `pino`
untuk logging. - SQLite melalui paket Node.js yang aktif dipelihara dan
kompatibel dengan versi Node.js yang dipilih. - FFmpeg dipasang sebagai
program sistem dan dipanggil dari aplikasi.

**Penting untuk Antigravity:** 1. Jangan mengarang nama paket, API,
method, atau versi. 2. Periksa dokumentasi dan kompatibilitas paket
sebelum implementasi. 3. Jangan memperbarui semua dependency secara
otomatis tanpa menilai breaking changes. 4. Simpan dependency yang
benar-benar dipakai saja. 5. Catat versi Node.js yang telah diuji di
README. 6. Jika dependency native gagal dipasang di Windows, jelaskan
penyebab dan alternatifnya; jangan menyembunyikan error.

## 5. Konfigurasi resource untuk komputer 8 GB RAM

Semua batas harus diletakkan dalam konfigurasi, bukan tersebar sebagai
angka tetap di banyak file.

Nilai awal: - `MAX_FILE_SIZE_MB=30` - `MAX_CONCURRENT_MEDIA_JOBS=1` -
`TEMP_STORAGE_LIMIT_MB=2048` - `TEMP_FILE_TTL_MINUTES=30` (sesuaikan
agar file aktif tidak terhapus) - `PROCESS_TIMEOUT_SECONDS=180` -
`MAX_QUEUE_SIZE=10`

Ketentuan: - Batasi antrean pekerjaan. - Proses satu pekerjaan media
berat pada satu waktu. - Periksa ruang disk sebelum mengunduh file. -
Hapus file sementara di blok `finally` setelah proses selesai/gagal. -
Sediakan pembersihan file kedaluwarsa saat startup dan secara berkala. -
Jangan pernah menghapus folder session WhatsApp saat membersihkan
temporary files. - Jangan membaca seluruh file besar ke RAM jika dapat
menggunakan stream. - Jangan menjalankan AI lokal besar secara
default. - Jangan menyimpan salinan media pengguna lebih lama dari yang
diperlukan.

## 6. Database dan hak akses

Gunakan SQLite untuk tahap lokal awal.

Tabel minimum: - `users`: nomor WhatsApp, nama tampilan bila tersedia,
role, status, created_at. - `settings`: konfigurasi bot yang perlu
disimpan. - `usage_logs`: user, command, status, ukuran file, waktu,
durasi proses. - `blocked_users`: nomor yang diblokir dan alasan. -
`admins`: admin yang diizinkan mengelola bot.

Aturan akses: - Pemilik bot menjadi superadmin melalui konfigurasi
environment atau proses setup yang aman. - User biasa hanya boleh
menggunakan fitur publik. - Admin dapat melihat statistik dan mengelola
user sesuai izin. - Jangan menyediakan command broadcast massal secara
default. - Validasi nomor pengirim dari metadata pesan, jangan percaya
nomor yang dikirim di isi pesan. - Terapkan rate limit per user. -
Jangan menampilkan nomor, session, token, atau data privat ke log
publik.

## 7. Keamanan dan privasi

Ini adalah persyaratan wajib, bukan fitur tambahan.

- Simpan kredensial dan konfigurasi sensitif di `.env`.
- Sediakan `.env.example` tanpa nilai rahasia.
- Masukkan `.env`, `storage/sessions/`, dan file temporary ke
  `.gitignore`.
- Jangan pernah meminta pengguna mengirim QR login atau kredensial ke
  chat publik.
- Jangan pernah mengunggah session WhatsApp ke GitHub atau repositori
  lain.
- Batasi ukuran, ekstensi, MIME type, dan validasi isi file.
- Jangan mempercayai nama file dari pengguna; buat nama file internal
  acak.
- Cegah path traversal dan overwrite file.
- Gunakan `child_process.spawn`/`execFile` dengan argumen terpisah;
  hindari `exec` dengan input pengguna.
- Jangan mengeksekusi file yang diterima.
- Hapus file sementara setelah selesai dan saat terjadi error.
- Jangan mengirim file pengguna ke layanan eksternal tanpa persetujuan
  yang jelas.
- Sediakan peringatan bahwa Baileys bukan API resmi Meta dan
  penggunaan dapat menimbulkan pembatasan akun.
- Untuk penggunaan bisnis/produksi yang memerlukan jalur resmi,
  evaluasi WhatsApp Business Platform/Cloud API dan ketentuan
  biayanya.

## 8. Pengalaman pengguna bot

Menu awal yang diharapkan:

```text
🤖 Railey

Halo! Selamat datang.

Pilih fitur:
1. Sticker Maker
2. File Converter
3. Image Tools
4. Video & GIF Tools
5. Audio Tools
6. PDF Tools
7. QR Code
8. AI Assistant
9. Bantuan

Kirim angka atau nama fitur untuk melanjutkan.
```

Contoh alur: 1. User mengirim gambar. 2. Bot mendeteksi media dan
menawarkan tindakan yang sesuai atau menerima command `!sticker`. 3. Bot
memvalidasi file. 4. Bot memasukkan pekerjaan ke antrean. 5. Service
memproses file. 6. Bot mengirim hasil dan pesan status. 7. Temporary
file dibersihkan. 8. Log penggunaan disimpan tanpa menyimpan konten
file.

Gunakan balasan bahasa Indonesia yang singkat, jelas, dan ramah.

## 9. Tahapan implementasi dan kriteria selesai

Jangan membuat seluruh sistem dalam satu perubahan besar.
Implementasikan dan uji setiap fase.

### Fase 0 --- Audit lingkungan

- Periksa OS, versi Node.js, npm, FFmpeg, dan lokasi proyek.
- Jangan mengasumsikan software sudah terpasang.
- Berikan perintah PowerShell yang sesuai Windows.
- Jangan menghapus atau menimpa folder/file yang sudah ada tanpa
  persetujuan.

**Selesai jika:** lingkungan terdeteksi dan laporan dependensi tersedia.

### Fase 1 --- Project scaffold

- Buat struktur folder.
- Buat `package.json`, `.gitignore`, `.env.example`, README.
- Buat logger dan konfigurasi terpusat.
- Buat health check lokal sederhana.

**Selesai jika:** aplikasi dapat dijalankan dengan `npm start` tanpa
error.

### Fase 2 --- WhatsApp connection

- Implementasikan koneksi Baileys berdasarkan dokumentasi versi
  terpasang.
- Tampilkan pairing QR di terminal dengan cara yang aman.
- Simpan session di folder lokal yang tidak masuk Git.
- Tangani koneksi putus dan reconnect dengan backoff.
- Tangani logout dan instruksi pairing ulang.
- Implementasikan penerimaan pesan teks sederhana.

**Selesai jika:** bot dapat menerima pesan uji dan membalas `Bot aktif`.

### Fase 3 --- Command dan access control

- Router command.
- Menu bantuan.
- Role superadmin/admin/user.
- Rate limit.
- Database SQLite.
- Log penggunaan.

**Selesai jika:** command dan hak akses bekerja sesuai role.

### Fase 4 --- Sticker Maker

- Implementasikan gambar menjadi stiker statis terlebih dahulu.
- Lanjutkan GIF/video ke stiker animasi.
- Validasi hasil pada WhatsApp sungguhan.
- Tambahkan stiker menjadi gambar bila didukung.

**Selesai jika:** file uji yang valid berhasil diproses dan dikirim;
file tidak valid ditolak dengan pesan yang jelas.

### Fase 5 --- Image, PDF, Video, Audio

Implementasikan satu modul per satu modul. Setiap modul wajib
memiliki: - validasi input, - batas ukuran/durasi, - timeout, - error
handling, - cleanup, - minimal satu pengujian berhasil dan satu
pengujian gagal.

### Fase 6 --- Optimasi dan deployment

- Uji beban ringan.
- Uji pembersihan temporary files.
- Uji restart dan pemulihan koneksi.
- Dokumentasikan backup session secara aman.
- Siapkan panduan migrasi ke VPS tanpa menyalin rahasia ke repositori.

## 10. Perintah PowerShell awal

Jalankan hanya setelah memeriksa apakah folder proyek sudah ada. Jangan
menimpa proyek yang telah berisi pekerjaan.

```powershell
# Periksa drive D:
Test-Path D:\

# Buat folder proyek jika belum ada
New-Item -ItemType Directory -Force -Path D:\ngoding\railey

# Masuk ke proyek
Set-Location D:\ngoding\railey

# Inisialisasi npm jika package.json belum ada
if (-not (Test-Path .\package.json)) {
    npm init -y
}

# Gunakan ES Modules
npm pkg set type=module

# Buat folder dasar
$folders = @(
  "src/core",
  "src/commands",
  "src/services",
  "src/database/repositories",
  "src/middleware",
  "src/utils",
  "config",
  "storage/temp",
  "storage/sessions",
  "logs",
  "tests"
)

foreach ($folder in $folders) {
  New-Item -ItemType Directory -Force -Path $folder | Out-Null
}
```

Setelah folder siap, audit versi runtime dan pasang dependency
berdasarkan dokumentasi yang berlaku. Jangan menjalankan seluruh tahapan
sekaligus.

## 11. Cara bekerja yang diharapkan dari Antigravity

Antigravity bertindak sebagai software engineer yang mengerjakan proyek
secara bertahap.

Untuk setiap tugas: 1. Baca dokumen ini dan periksa kondisi repository
terlebih dahulu. 2. Laporkan file/folder yang sudah ada sebelum
mengubahnya. 3. Jelaskan rencana singkat dan file yang akan
dibuat/diubah. 4. Implementasikan hanya fase yang sedang diminta. 5.
Jangan menghapus, mengganti, atau menimpa file yang sudah ada tanpa
persetujuan. 6. Jalankan pemeriksaan atau test yang relevan. 7. Laporkan
file yang berubah, perintah yang dijalankan, hasil test, dan pekerjaan
yang belum selesai. 8. Jika ada error, cari akar masalah dan perbaiki;
jangan menutupi error. 9. Jangan mengklaim fitur selesai jika belum
diuji. 10. Tanyakan sebelum memasang layanan berbayar, mengirim data ke
API eksternal, atau melakukan tindakan yang berisiko terhadap akun
WhatsApp.

## 12. Definisi keberhasilan proyek

Proyek dianggap mencapai versi awal (MVP) ketika: - Bot dapat terhubung
dan menerima pesan. - Bot memiliki menu dan hak akses admin/user. -
Gambar dapat diubah menjadi stiker statis. - GIF/video pendek yang
memenuhi batas dapat diproses menjadi stiker animasi dan diuji di
WhatsApp. - Minimal satu alur konversi PDF berhasil. - File sementara
dibersihkan otomatis. - Error ditangani dengan pesan yang jelas. -
Session dan kredensial tidak terekspos. - Semua langkah instalasi dan
penggunaan terdokumentasi.

---

**Prinsip utama:** utamakan kestabilan, keamanan, privasi, dan
penggunaan resource yang hemat. Bangun MULTI-BOT secara bertahap di
komputer lokal terlebih dahulu. Migrasi ke VPS dilakukan setelah MVP
stabil dan kebutuhan penggunaan 24/7 sudah jelas.
