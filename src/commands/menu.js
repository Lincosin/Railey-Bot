/**
 * Menu utama sesuai Bagian 8 Railey.md.
 * @returns {string}
 */
export function getMainMenuText() {
  return [
    '🤖 Railey',
    '',
    'Halo! Selamat datang.',
    '',
    'Pilih fitur:',
    '1. Sticker Maker',
    '2. File Converter',
    '3. Image Tools',
    '4. Video & GIF Tools',
    '5. Audio Tools',
    '6. PDF Tools',
    '7. QR Code',
    '8. AI Assistant',
    '9. Bantuan',
    '',
    'Kirim angka atau nama fitur untuk melanjutkan.'
  ].join('\n');
}

const FEATURE_DETAILS = Object.freeze({
  '1': [
    '🎨 *1. Sticker Maker*',
    '',
    'Fitur untuk mengubah gambar/GIF/video pendek menjadi stiker WhatsApp dan sebaliknya.',
    'Perintah yang disiapkan:',
    '- `!sticker` (kirim/balas gambar atau video pendek)',
    '- `!toimg` (balas stiker untuk diubah menjadi gambar)',
    '',
    'Ketik `!menu` untuk kembali ke menu utama.'
  ].join('\n'),

  '2': [
    '📂 *2. File Converter*',
    '',
    'Fitur konversi dokumen dan gambar ke PDF.',
    'Perintah yang disiapkan:',
    '- `!img2pdf` (ubah gambar JPG/PNG ke PDF)',
    '- `!pdf2img` (ubah halaman PDF ke gambar)',
    '',
    'Ketik `!menu` untuk kembali ke menu utama.'
  ].join('\n'),

  '3': [
    '🖼️ *3. Image Tools*',
    '',
    'Fitur pengolahan gambar (konversi format, resize, kompresi, rotasi, grayscale).',
    'Perintah yang disiapkan:',
    '- `!imgconvert <jpg|png|webp>`',
    '- `!imgresize <lebar>`',
    '- `!imgcompress [kualitas]`',
    '- `!grayscale`',
    '',
    'Ketik `!menu` untuk kembali ke menu utama.'
  ].join('\n'),

  '4': [
    '🎬 *4. Video & GIF Tools*',
    '',
    'Fitur pengolahan video dan GIF menggunakan FFmpeg.',
    'Perintah yang disiapkan:',
    '- `!vid2gif` (ubah video pendek ke GIF)',
    '- `!gif2mp4` (ubah GIF ke MP4)',
    '- `!vidcompress` (kompres ukuran video)',
    '- `!thumbnail` (ambil gambar thumbnail video)',
    '',
    'Ketik `!menu` untuk kembali ke menu utama.'
  ].join('\n'),

  '5': [
    '🎵 *5. Audio Tools*',
    '',
    'Fitur ekstraksi dan konversi audio.',
    'Perintah yang disiapkan:',
    '- `!tomp3` (ambil audio MP3 dari video/audio)',
    '- `!audiotrim <mulai> <durasi>`',
    '- `!audiocompress`',
    '',
    'Ketik `!menu` untuk kembali ke menu utama.'
  ].join('\n'),

  '6': [
    '📄 *6. PDF Tools*',
    '',
    'Fitur penggabungan, pemisahan, dan optimasi dokumen PDF.',
    'Perintah yang disiapkan:',
    '- `!pdfmerge` (gabungkan PDF)',
    '- `!pdfsplit <halaman>` (pisahkan halaman PDF)',
    '- `!pdfcompress`',
    '',
    'Ketik `!menu` untuk kembali ke menu utama.'
  ].join('\n'),

  '7': [
    '🔳 *7. QR Code & Utilitas*',
    '',
    'Fitur pembuat QR Code, kalkulator aman, dan generator password.',
    'Perintah yang tersedia:',
    '- `!qr <teks atau url>` (buat gambar QR Code)',
    '- `!calc <ekspresi>` (kalkulator, contoh: `!calc (25 + 15) * 3`)',
    '- `!passgen [panjang]` (buat password acak 8-64 karakter)',
    '',
    'Ketik `!menu` untuk kembali ke menu utama.'
  ].join('\n'),

  '8': [
    '🤖 *8. AI Assistant*',
    '',
    'Fitur AI Assistant & ringkasan dokumen bersifat opsional dan dinonaktifkan secara default untuk menjaga privasi dan hemat RAM.',
    '',
    'Ketik `!menu` untuk kembali ke menu utama.'
  ].join('\n'),

  '9': [
    'ℹ️ *9. Bantuan Railey*',
    '',
    'Perintah dasar yang tersedia:',
    '- `!menu` : Menampilkan daftar fitur utama',
    '- `1` s/d `9` : Melihat panduan masing-masing fitur',
    '- `!ping` / `tes` : Memeriksa status aktif bot',
    '- `!whoami` : Melihat status role akses Anda',
    '',
    'Perintah Admin:',
    '- `!stats` : Melihat statistik penggunaan bot',
    '- `!listadmin` : Melihat daftar admin',
    '- `!block <nomor> [alasan]` : Memblokir pengguna',
    '- `!unblock <nomor>` : Membuka blokir pengguna',
    '',
    'Perintah Superadmin:',
    '- `!addadmin <nomor>` : Menambahkan admin',
    '- `!removeadmin <nomor>` : Menghapus admin'
  ].join('\n')
});

/**
 * Mengambil teks panduan berdasarkan pilihan menu (1-9).
 * @param {string} optionNumber
 * @returns {string}
 */
export function getMenuOptionText(optionNumber) {
  return FEATURE_DETAILS[String(optionNumber)] || getMainMenuText();
}
