# Railey

Bot WhatsApp multifungsi modular yang dibangun secara bertahap di Windows 11 untuk memproses pesan, stiker, gambar, dokumen PDF, video, audio, dan utilitas dengan penggunaan resource yang hemat (dirancang untuk RAM 8 GB).

> **Peringatan Penting:**
> Proyek ini pada tahap prototipe menggunakan `@whiskeysockets/baileys`, yang **bukan merupakan API resmi Meta/WhatsApp**. Penggunaan library tidak resmi memiliki risiko pembatasan atau pemblokiran akun oleh WhatsApp. Gunakan nomor khusus pengembangan/pengujian, hindari spam/broadcast massal, dan jangan pernah membagikan isi folder `storage/sessions/` atau file `.env` ke publik maupun repositori Git. Untuk kebutuhan bisnis atau produksi skala penuh yang memerlukan jalur resmi, evaluasi penggunaan WhatsApp Business Platform / Cloud API.

---

## 1. Lingkungan yang Diuji

- **OS:** Windows 11 64-bit (`10.0.26200`)
- **Node.js:** `v24.14.0` (ES Modules + `node:sqlite`)
- **npm:** `11.12.1`
- **FFmpeg:** `Gyan.FFmpeg 9.1` (`ffmpeg` & `ffprobe` dipanggil dengan `shell: false`)

---

## 2. Struktur Proyek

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
│   │   ├── tools.js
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
│   │       ├── userRepository.js
│   │       ├── usageLogRepository.js
│   │       └── settingsRepository.js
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
├── Railey.md
└── README.md
```

---

## 3. Instalasi & Menjalankan di Lokal (Windows 11)

1. **Salin konfigurasi environment:**
   ```powershell
   Copy-Item .env.example .env
   ```
   Sesuaikan `OWNER_NUMBER` di `.env` dengan nomor WhatsApp Anda (format angka internasional, contoh: `6281234567890`).

2. **Pasang dependency:**
   ```powershell
   npm.cmd install
   ```

3. **Jalankan pemeriksaan kesehatan lokal (Health Check):**
   ```powershell
   npm.cmd run health
   ```

4. **Jalankan seluruh unit test:**
   ```powershell
   npm.cmd test
   ```

5. **Jalankan bot WhatsApp:**
   ```powershell
   npm.cmd start
   ```
   Pindai QR Code yang tampil di terminal lokal menggunakan WhatsApp pada ponsel Anda (**Perangkat Tertaut / Linked Devices**).

---

## 4. Daftar Fitur & Perintah Bot

### Menu & Umum
- `!menu` atau angka `1` s/d `9`: Menampilkan menu utama dan panduan fitur.
- `!ping` / `tes`: Memeriksa status aktif bot (membalas `Bot aktif`).
- `!whoami`: Menampilkan role akses Anda (`user`, `admin`, atau `superadmin`).

### 1. Sticker Maker
- `!sticker` (`!s`, `!stiker`): Kirim/balas gambar (`JPG`/`PNG`/`WEBP`) untuk stiker statis `512x512`, atau kirim/balas `GIF`/video pendek (maks. 8 detik) untuk stiker animasi WebP.
- `!toimg`: Balas stiker WebP untuk diubah kembali menjadi gambar PNG.

### 2. File Converter & 6. PDF Tools
- `!img2pdf`: Mengubah gambar (`JPG`/`PNG`/`WEBP`) menjadi dokumen PDF.
- `!pdfinfo`: Melihat jumlah halaman dan metadata dokumen PDF.
- `!pdfsplit <halaman/rentang>`: Memisahkan halaman PDF (contoh: `!pdfsplit 1`, `!pdfsplit 1-3`, `!pdfsplit 1,3`).
- `!pdfadd` & `!pdfmerge` & `!pdfclear`: Menambahkan beberapa dokumen PDF ke antrean lalu menggabungkannya menjadi satu file PDF.
- `!pdfcompress`: Mengoptimalkan ukuran objek dokumen PDF.

### 3. Image Tools
- `!imgconvert <jpg|png|webp>`: Mengonversi format gambar.
- `!imgresize <lebar> [tinggi]`: Mengubah dimensi gambar (mempertahankan rasio aspek secara default).
- `!imgcompress [10-95]`: Mengompres ukuran gambar dengan pilihan kualitas.
- `!imgrotate <90|180|270>`: Memutar gambar.
- `!grayscale`: Mengubah gambar menjadi hitam-putih.
- `!imginfo`: Menampilkan dimensi, format, channel, dan ukuran gambar.

### 4. Video & GIF Tools
- `!vid2gif`: Mengubah video pendek (maks. 10 detik) menjadi GIF.
- `!gif2mp4`: Mengubah GIF menjadi video MP4.
- `!vidtrim <mulai_detik> <durasi_detik>`: Memotong video (contoh: `!vidtrim 0 10`).
- `!vidcompress`: Mengompres ukuran video MP4.
- `!thumbnail [detik]`: Mengambil gambar thumbnail dari video.
- `!mediainfo`: Menampilkan durasi, resolusi, dan codec video/audio.

### 5. Audio Tools
- `!tomp3`: Mengekstrak audio MP3 dari video atau mengonversi file audio ke MP3.
- `!audioconvert <mp3|wav|aac>`: Mengonversi format file audio (termasuk WAV <-> MP3).
- `!audiotrim <mulai_detik> <durasi_detik>`: Memotong durasi file audio.
- `!audiocompress`: Mengompres file audio menjadi MP3 64 kbps.

### 7. QR Code & Utilitas
- `!qr <teks atau url>`: Membuat gambar QR Code PNG `512x512`.
- `!calc <ekspresi>`: Kalkulator matematika aman tanpa `eval` (contoh: `!calc (120 + 30) / 5`).
- `!passgen [8-64]`: Membuat password acak kriptografis.

### Admin & Superadmin
- `!stats`: Melihat statistik pengguna, total perintah, dan sisa RAM sistem (`admin` & `superadmin`).
- `!listadmin`: Melihat daftar admin terdaftar (`admin` & `superadmin`).
- `!block <nomor> [alasan]` & `!unblock <nomor>`: Memblokir/membuka blokir pengguna (`admin` & `superadmin`).
- `!addadmin <nomor>` & `!removeadmin <nomor>`: Mengelola daftar admin (`superadmin`).

---

## 5. Panduan Backup Session & Database Secara Aman

1. **Lokasi data penting:**
   - Folder sesi WhatsApp: `storage/sessions/`
   - File database SQLite: `storage/railey.db`
   - File konfigurasi lokal: `.env`
2. **Aturan Keamanan Backup:**
   - **JANGAN PERNAH** mengunggah `storage/sessions/`, `storage/railey.db`, atau `.env` ke GitHub atau repositori Git mana pun. Ketiganya sudah dilindungi di dalam `.gitignore`.
   - Sebelum membuat cadangan (backup), hentikan bot terlebih dahulu (`Ctrl + C`) agar koneksi SQLite (`WAL`) dan file sesi Baileys tertutup bersih.
   - Simpan arsip backup di penyimpanan lokal terenkripsi (misalnya menggunakan 7-Zip dengan enkripsi AES-256) dan jangan mengirim file sesi melalui chat WhatsApp.

---

## 6. Panduan Migrasi ke VPS (Linux / Ubuntu)

Saat MVP sudah stabil di komputer lokal dan siap dijalankan 24/7 di VPS:

1. **Persiapan VPS (Ubuntu 22.04 / 24.04 LTS):**
   - Pasang Node.js LTS (`v24.x`), Git, dan FFmpeg:
     ```bash
     sudo apt update && sudo apt install -y ffmpeg git
     ```
2. **Clone Kode Proyek (Tanpa Rahasia):**
   - Push hanya kode sumber ke repositori privat Anda (pastikan `.gitignore` aktif sehingga `.env` dan `storage/sessions/` tidak ikut terunggah).
   - Pada VPS, clone repositori dan pasang dependency:
     ```bash
     git clone <url-repo-privat-anda> railey
     cd railey
     npm ci --omit=dev
     ```
3. **Konfigurasi `.env` & Sesi di VPS:**
   - Buat file `.env` langsung di VPS (`nano .env`) berdasarkan `.env.example`, lalu atur izin file agar hanya dapat dibaca oleh user pemilik:
     ```bash
     chmod 600 .env
     ```
   - Anda dapat melakukan pairing QR baru langsung di terminal SSH VPS (`npm start`), atau menyalin folder `storage/sessions/` dan `storage/railey.db` dari PC lokal ke VPS melalui jalur terenkripsi langsung (`scp` / `sftp`) tanpa melalui Git.
4. **Menjalankan dengan Process Manager (PM2 / systemd):**
   - Batasi penggunaan memori dan aktifkan auto-restart yang terkontrol:
     ```bash
     pm2 start src/index.js --name railey --max-memory-restart 600M
     pm2 save
     ```

---

## 7. Status Fase Pengembangan

- [x] **Fase 0:** Audit lingkungan Windows 11, folder proyek, Node.js, npm, dan FFmpeg
- [x] **Fase 1:** Project scaffold, konfigurasi resource 8 GB RAM, logger, dan health check lokal
- [x] **Fase 2:** Koneksi WhatsApp (Baileys), penyimpanan sesi lokal, QR terminal, reconnect backoff, dan balasan uji `Bot aktif`
- [x] **Fase 3:** Command router, menu bantuan (`1`-`9`), access control (`superadmin`/`admin`/`user`), rate limit, dan SQLite (`node:sqlite`)
- [x] **Fase 4:** Sticker Maker (gambar ke stiker statis WebP, GIF/video ke stiker animasi WebP dengan FFmpeg, dan stiker ke gambar `!toimg`)
- [x] **Fase 5:** Image Tools (5A), PDF Tools & File Converter (5B), Video & GIF Tools (5C), serta Audio Tools (5D)
- [x] **Fase 6:** Tools tambahan (`!qr`, `!calc`, `!passgen`), uji beban ringan & pemulihan, serta dokumentasi backup & migrasi VPS
