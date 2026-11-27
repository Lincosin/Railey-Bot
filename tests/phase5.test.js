import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import sharp from 'sharp';
import {
  compressAudioBuffer,
  compressVideoBuffer,
  convertGifToMp4,
  convertMediaToAudio,
  convertVideoToGif,
  extractMediaInfo,
  extractVideoThumbnail,
  runFfmpeg,
  trimAudioBuffer,
  trimVideoBuffer
} from '../src/services/ffmpegService.js';
import {
  compressImage,
  convertImageFormat,
  getImageMetadata,
  grayscaleImage,
  resizeImage,
  rotateImage
} from '../src/services/imageService.js';
import {
  convertImageToPdf,
  getPdfMetadata,
  mergePdfBuffers,
  optimizePdfBuffer,
  splitPdfPages
} from '../src/services/pdfService.js';
import { ValidationError } from '../src/utils/errors.js';
import { withTempFiles } from '../src/utils/fileManager.js';

// ============================================================================
// MODUL 5A: IMAGE TOOLS (Minimal 1 pengujian berhasil & 1 pengujian gagal)
// ============================================================================

test('Modul 5A (Berhasil): Image Tools mengonversi, resize, kompres, rotasi, grayscale, dan baca metadata', async () => {
  const samplePng = await sharp({
    create: {
      width: 600,
      height: 400,
      channels: 3,
      background: { r: 50, g: 140, b: 200 }
    }
  })
    .png()
    .toBuffer();

  const converted = await convertImageFormat(samplePng, 'webp');
  assert.equal(converted.mimeType, 'image/webp');
  assert.equal(converted.extension, 'webp');

  const resized = await resizeImage(samplePng, { width: 300 });
  assert.equal(resized.width, 300);
  assert.equal(resized.height, 200); // Rasio aspek 3:2 tetap terjaga

  const compressed = await compressImage(samplePng, { quality: 60 });
  assert.equal(compressed.mimeType, 'image/jpeg');
  assert.ok(compressed.compressedBytes > 0);

  const rotated = await rotateImage(samplePng, 90);
  const rotatedMeta = await getImageMetadata(rotated.buffer);
  assert.equal(rotatedMeta.width, 400);
  assert.equal(rotatedMeta.height, 600);

  const gray = await grayscaleImage(samplePng);
  assert.ok(gray.buffer.length > 0);
});

test('Modul 5A (Gagal): Image Tools menolak format tidak valid, dimensi di luar batas, dan sudut rotasi salah', async () => {
  const samplePng = await sharp({
    create: { width: 100, height: 100, channels: 3, background: { r: 0, g: 0, b: 0 } }
  })
    .png()
    .toBuffer();

  await assert.rejects(
    () => convertImageFormat(samplePng, 'bmp'),
    (err) => err instanceof ValidationError && err.message.includes('Format tujuan tidak didukung')
  );

  await assert.rejects(
    () => resizeImage(samplePng, { width: 99999 }),
    (err) => err instanceof ValidationError && err.message.includes('Lebar gambar')
  );

  await assert.rejects(
    () => rotateImage(samplePng, 45),
    (err) => err instanceof ValidationError && err.message.includes('Sudut rotasi')
  );
});

// ============================================================================
// MODUL 5B: PDF TOOLS & CONVERTER (Minimal 1 pengujian berhasil & 1 pengujian gagal)
// ============================================================================

test('Modul 5B (Berhasil): PDF Tools mengonversi gambar ke PDF, merge, split, optimize, dan baca metadata', async () => {
  const img1 = await sharp({
    create: { width: 400, height: 300, channels: 3, background: { r: 240, g: 240, b: 240 } }
  })
    .jpeg()
    .toBuffer();

  const img2 = await sharp({
    create: { width: 500, height: 500, channels: 3, background: { r: 200, g: 220, b: 240 } }
  })
    .png()
    .toBuffer();

  const pdf1 = await convertImageToPdf(img1);
  const pdf2 = await convertImageToPdf(img2);
  assert.equal(pdf1.pageCount, 1);
  assert.equal(pdf2.pageCount, 1);

  // Merge 2 PDF menjadi 2 halaman
  const merged = await mergePdfBuffers([pdf1.buffer, pdf2.buffer]);
  assert.equal(merged.pageCount, 2);
  assert.equal(merged.documentCount, 2);

  const info = await getPdfMetadata(merged.buffer);
  assert.equal(info.pageCount, 2);

  // Split halaman ke-2 saja
  const split = await splitPdfPages(merged.buffer, '2');
  assert.deepEqual(split.extractedPages, [2]);
  const splitInfo = await getPdfMetadata(split.buffer);
  assert.equal(splitInfo.pageCount, 1);

  // Optimasi PDF
  const optimized = await optimizePdfBuffer(merged.buffer);
  assert.equal(optimized.pageCount, 2);
  assert.ok(optimized.buffer.length > 0);
});

test('Modul 5B (Gagal): PDF Tools menolak file non-PDF dan nomor halaman di luar jangkauan', async () => {
  const fakePdf = Buffer.from('Bukan file PDF yang valid sama sekali');
  await assert.rejects(
    () => getPdfMetadata(fakePdf),
    (err) => err instanceof ValidationError && err.message.includes('bukan dokumen PDF')
  );

  const validImg = await sharp({
    create: { width: 200, height: 200, channels: 3, background: { r: 255, g: 255, b: 255 } }
  })
    .png()
    .toBuffer();
  const singlePagePdf = await convertImageToPdf(validImg);

  await assert.rejects(
    () => splitPdfPages(singlePagePdf.buffer, '5'),
    (err) => err instanceof ValidationError && err.message.includes('di luar jangkauan')
  );
});

// ============================================================================
// MODUL 5C: VIDEO & GIF TOOLS (Minimal 1 pengujian berhasil & 1 pengujian gagal)
// ============================================================================

test('Modul 5C (Berhasil): Video & GIF Tools mengonversi video ke GIF, GIF ke MP4, trim, compress, thumbnail, dan info', async () => {
  await withTempFiles(['mp4'], async ([sampleMp4Path]) => {
    // Buat sampel video MP4 2 detik dengan audio sine wave
    await runFfmpeg([
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=green:s=160x120:d=2',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=2',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      sampleMp4Path
    ]);

    const videoBuffer = fs.readFileSync(sampleMp4Path);

    const mediaInfo = await extractMediaInfo(videoBuffer);
    assert.equal(mediaInfo.kind, 'video');
    assert.equal(mediaInfo.hasVideo, true);

    const gifRes = await convertVideoToGif(videoBuffer);
    assert.equal(gifRes.mimeType, 'image/gif');
    assert.ok(gifRes.buffer.length > 0);

    const mp4FromGif = await convertGifToMp4(gifRes.buffer);
    assert.equal(mp4FromGif.mimeType, 'video/mp4');
    assert.ok(mp4FromGif.buffer.length > 0);

    const trimmed = await trimVideoBuffer(videoBuffer, { startSeconds: 0, durationSeconds: 1 });
    assert.equal(trimmed.mimeType, 'video/mp4');
    assert.ok(trimmed.buffer.length > 0);

    const compressed = await compressVideoBuffer(videoBuffer);
    assert.equal(compressed.mimeType, 'video/mp4');
    assert.ok(compressed.buffer.length > 0);

    const thumb = await extractVideoThumbnail(videoBuffer, { atSeconds: 0 });
    assert.equal(thumb.mimeType, 'image/jpeg');
    const thumbMeta = await sharp(thumb.buffer).metadata();
    assert.equal(thumbMeta.format, 'jpeg');
  });
});

test('Modul 5C (Gagal): Video & GIF Tools menolak durasi melebihi batas dan parameter trim tidak valid', async () => {
  await withTempFiles(['mp4'], async ([sampleMp4Path]) => {
    await runFfmpeg([
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=red:s=120x120:d=3',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      sampleMp4Path
    ]);
    const videoBuffer = fs.readFileSync(sampleMp4Path);

    // Tolak jika batas durasi maksimum (mis. 1 detik) terlampaui oleh video 3 detik
    await assert.rejects(
      () => convertVideoToGif(videoBuffer, { maxDurationSeconds: 1 }),
      (err) => err instanceof ValidationError && err.message.includes('Durasi video terlalu panjang')
    );

    // Tolak jika waktu mulai trim melebihi durasi video
    await assert.rejects(
      () => trimVideoBuffer(videoBuffer, { startSeconds: 10, durationSeconds: 2 }),
      (err) => err instanceof ValidationError && err.message.includes('melebihi durasi video')
    );
  });
});

// ============================================================================
// MODUL 5D: AUDIO TOOLS (Minimal 1 pengujian berhasil & 1 pengujian gagal)
// ============================================================================

test('Modul 5D (Berhasil): Audio Tools mengekstrak MP3 dari video, konversi MP3<->WAV, trim, dan kompres audio', async () => {
  await withTempFiles(['wav'], async ([sampleWavPath]) => {
    await runFfmpeg([
      '-y',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=500:duration=2',
      '-c:a',
      'pcm_s16le',
      sampleWavPath
    ]);

    const wavBuffer = fs.readFileSync(sampleWavPath);

    const mp3Res = await convertMediaToAudio(wavBuffer, { targetFormat: 'mp3' });
    assert.equal(mp3Res.mimeType, 'audio/mpeg');
    assert.equal(mp3Res.extension, 'mp3');
    assert.ok(mp3Res.buffer.length > 0);

    const wavBack = await convertMediaToAudio(mp3Res.buffer, { targetFormat: 'wav' });
    assert.equal(wavBack.mimeType, 'audio/wav');
    assert.ok(wavBack.buffer.length > 0);

    const trimmedAudio = await trimAudioBuffer(mp3Res.buffer, {
      startSeconds: 0,
      durationSeconds: 1
    });
    assert.equal(trimmedAudio.mimeType, 'audio/mpeg');
    assert.ok(trimmedAudio.buffer.length > 0);

    const compressedAudio = await compressAudioBuffer(mp3Res.buffer);
    assert.equal(compressedAudio.mimeType, 'audio/mpeg');
    assert.ok(compressedAudio.buffer.length > 0);
  });
});

test('Modul 5D (Gagal): Audio Tools menolak video tanpa track audio dan format audio tidak dikenal', async () => {
  await withTempFiles(['mp4'], async ([silentMp4Path]) => {
    // Video tanpa track audio (-an)
    await runFfmpeg([
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=black:s=120x120:d=1',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-an',
      silentMp4Path
    ]);
    const silentVideoBuffer = fs.readFileSync(silentMp4Path);

    await assert.rejects(
      () => convertMediaToAudio(silentVideoBuffer, { targetFormat: 'mp3' }),
      (err) => err instanceof ValidationError && err.message.includes('tidak memiliki track suara')
    );

    await assert.rejects(
      () => convertMediaToAudio(silentVideoBuffer, { targetFormat: 'wma' }),
      (err) => err instanceof ValidationError && err.message.includes('Format audio tujuan tidak didukung')
    );
  });
});
