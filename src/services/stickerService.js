import fsp from 'node:fs/promises';
import sharp from 'sharp';
import { ValidationError } from '../utils/errors.js';
import { assertCanAcceptFile, mediaQueue, withTempFiles } from '../utils/fileManager.js';
import { probeMedia, runFfmpeg } from './ffmpegService.js';

export const STICKER_LIMITS = Object.freeze({
  dimension: 512,
  maxStaticBytes: 500 * 1024,
  maxAnimatedBytes: 950 * 1024,
  maxAnimatedDurationSeconds: 8,
  maxInputPixels: 4096 * 4096
});

/**
 * Memvalidasi isi file media berdasarkan magic bytes (header biner),
 * bukan sekadar mempercayai ekstensi atau klaim MIME dari luar (Bagian 7 Railey.md).
 *
 * @param {Buffer} buffer
 * @returns {{
 *   mimeType: string,
 *   extension: string,
 *   category: 'image' | 'animated',
 *   isAnimatedWebp: boolean
 * }}
 */
export function detectMediaSignature(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    throw new ValidationError('File media kosong, terlalu kecil, atau rusak.');
  }

  // 1. JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return {
      mimeType: 'image/jpeg',
      extension: 'jpg',
      category: 'image',
      isAnimatedWebp: false
    };
  }

  // 2. PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return {
      mimeType: 'image/png',
      extension: 'png',
      category: 'image',
      isAnimatedWebp: false
    };
  }

  // 3. GIF: "GIF87a" atau "GIF89a"
  const header6 = buffer.subarray(0, 6).toString('ascii');
  if (header6 === 'GIF87a' || header6 === 'GIF89a') {
    return {
      mimeType: 'image/gif',
      extension: 'gif',
      category: 'animated',
      isAnimatedWebp: false
    };
  }

  // 4. WEBP: "RIFF" .... "WEBP"
  const riff = buffer.subarray(0, 4).toString('ascii');
  const webp = buffer.subarray(8, 12).toString('ascii');
  if (riff === 'RIFF' && webp === 'WEBP') {
    const headerScan = buffer.subarray(12, Math.min(buffer.length, 64)).toString('ascii');
    const isAnimated = headerScan.includes('ANIM') || headerScan.includes('ANMF');
    return {
      mimeType: 'image/webp',
      extension: 'webp',
      category: isAnimated ? 'animated' : 'image',
      isAnimatedWebp: isAnimated
    };
  }

  // 5. MP4 / MOV / 3GP: "ftyp" pada byte offset 4..8
  const ftyp = buffer.subarray(4, 8).toString('ascii');
  if (ftyp === 'ftyp') {
    return {
      mimeType: 'video/mp4',
      extension: 'mp4',
      category: 'animated',
      isAnimatedWebp: false
    };
  }

  // 6. WebM / MKV: 1A 45 DF A3
  if (
    buffer[0] === 0x1a &&
    buffer[1] === 0x45 &&
    buffer[2] === 0xdf &&
    buffer[3] === 0xa3
  ) {
    return {
      mimeType: 'video/webm',
      extension: 'webm',
      category: 'animated',
      isAnimatedWebp: false
    };
  }

  throw new ValidationError(
    'Format file tidak didukung untuk stiker. Gunakan gambar (JPG, PNG, WEBP), GIF, atau video MP4 pendek.'
  );
}

/**
 * Mengubah buffer gambar statis (JPG/JPEG/PNG/WEBP) menjadi stiker statis WebP 512x512.
 *
 * @param {Buffer} imageBuffer
 * @returns {Promise<{
 *   buffer: Buffer,
 *   mimeType: 'image/webp',
 *   isAnimated: false,
 *   sizeBytes: number
 * }>}
 */
export async function createStaticStickerFromBuffer(imageBuffer) {
  await assertCanAcceptFile(imageBuffer?.length ?? 0);
  const sig = detectMediaSignature(imageBuffer);

  if (sig.category !== 'image') {
    throw new ValidationError(
      'File ini adalah media animasi/video. Gunakan alur stiker animasi untuk memprosesnya.'
    );
  }

  return mediaQueue.enqueue(async () => {
    const pipeline = sharp(imageBuffer, {
      failOn: 'error',
      limitInputPixels: STICKER_LIMITS.maxInputPixels
    }).resize(STICKER_LIMITS.dimension, STICKER_LIMITS.dimension, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 }
    });

    let outputBuffer = await pipeline.clone().webp({ quality: 80, effort: 4 }).toBuffer();

    if (outputBuffer.length > STICKER_LIMITS.maxStaticBytes) {
      outputBuffer = await pipeline.clone().webp({ quality: 55, effort: 5 }).toBuffer();
    }

    if (outputBuffer.length > STICKER_LIMITS.maxStaticBytes) {
      throw new ValidationError(
        'Hasil stiker statis masih melebihi batas ukuran WhatsApp (500 KB). Gunakan gambar yang lebih sederhana.'
      );
    }

    return {
      buffer: outputBuffer,
      mimeType: 'image/webp',
      isAnimated: false,
      sizeBytes: outputBuffer.length
    };
  });
}

/**
 * Mengubah buffer GIF atau video pendek menjadi stiker animasi WebP 512x512 menggunakan FFmpeg.
 *
 * @param {Buffer} mediaBuffer
 * @param {object} [options]
 * @param {number} [options.maxDurationSeconds=STICKER_LIMITS.maxAnimatedDurationSeconds]
 * @returns {Promise<{
 *   buffer: Buffer,
 *   mimeType: 'image/webp',
 *   isAnimated: true,
 *   sizeBytes: number,
 *   durationSeconds: number
 * }>}
 */
export async function createAnimatedStickerFromBuffer(
  mediaBuffer,
  { maxDurationSeconds = STICKER_LIMITS.maxAnimatedDurationSeconds } = {}
) {
  await assertCanAcceptFile(mediaBuffer?.length ?? 0);
  const sig = detectMediaSignature(mediaBuffer);

  if (sig.category !== 'animated') {
    throw new ValidationError('File bukan GIF atau video. Gunakan alur stiker statis.');
  }

  return mediaQueue.enqueue(async () => {
    return withTempFiles([sig.extension, 'webp'], async ([inputPath, outputPath]) => {
      await fsp.writeFile(inputPath, mediaBuffer);

      const meta = await probeMedia(inputPath);
      if (!meta.hasVideo) {
        throw new ValidationError('File tidak memiliki stream video/animasi yang valid.');
      }

      if (meta.durationSeconds > maxDurationSeconds) {
        throw new ValidationError(
          `Durasi media terlalu panjang (${meta.durationSeconds.toFixed(1)} detik). Maksimum durasi untuk stiker animasi adalah ${maxDurationSeconds} detik.`
        );
      }

      const buildFilter = (fps) =>
        `fps=${fps},scale=512:512:force_original_aspect_ratio=decrease:flags=lanczos,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000,format=yuva420p`;

      // Percobaan pertama: 12 fps, quality 50
      await runFfmpeg([
        '-y',
        '-i',
        inputPath,
        '-t',
        String(maxDurationSeconds),
        '-vf',
        buildFilter(12),
        '-vcodec',
        'libwebp',
        '-lossless',
        '0',
        '-compression_level',
        '4',
        '-q:v',
        '50',
        '-loop',
        '0',
        '-an',
        '-fps_mode',
        'passthrough',
        outputPath
      ]);

      let outputBuffer = await fsp.readFile(outputPath);

      // Jika ukuran melebihi batas stiker animasi WhatsApp (~950 KB), kompres ulang dengan 10 fps & q:v 30
      if (outputBuffer.length > STICKER_LIMITS.maxAnimatedBytes) {
        await runFfmpeg([
          '-y',
          '-i',
          inputPath,
          '-t',
          String(Math.min(maxDurationSeconds, 6)),
          '-vf',
          buildFilter(10),
          '-vcodec',
          'libwebp',
          '-lossless',
          '0',
          '-compression_level',
          '5',
          '-q:v',
          '30',
          '-loop',
          '0',
          '-an',
          '-vsync',
          '0',
          outputPath
        ]);
        outputBuffer = await fsp.readFile(outputPath);
      }

      if (outputBuffer.length > STICKER_LIMITS.maxAnimatedBytes) {
        throw new ValidationError(
          'Ukuran stiker animasi melebihi batas kompatibilitas WhatsApp (950 KB). Gunakan video/GIF dengan durasi lebih pendek.'
        );
      }

      return {
        buffer: outputBuffer,
        mimeType: 'image/webp',
        isAnimated: true,
        sizeBytes: outputBuffer.length,
        durationSeconds: meta.durationSeconds
      };
    });
  });
}

/**
 * Otomatis mendeteksi apakah input berupa gambar statis atau GIF/video, lalu membuat stiker WebP.
 * @param {Buffer} inputBuffer
 */
export async function createStickerFromMediaBuffer(inputBuffer) {
  await assertCanAcceptFile(inputBuffer?.length ?? 0);
  const sig = detectMediaSignature(inputBuffer);

  if (sig.category === 'image') {
    return createStaticStickerFromBuffer(inputBuffer);
  }
  return createAnimatedStickerFromBuffer(inputBuffer);
}

/**
 * Mengubah stiker WebP menjadi gambar PNG (`!toimg`).
 * Jika stiker berjenis animasi, mengambil frame pertama dan memberi catatan kepada pengguna.
 *
 * @param {Buffer} stickerBuffer
 * @returns {Promise<{
 *   buffer: Buffer,
 *   mimeType: 'image/png',
 *   wasAnimated: boolean,
 *   sizeBytes: number
 * }>}
 */
export async function convertStickerToImageBuffer(stickerBuffer) {
  await assertCanAcceptFile(stickerBuffer?.length ?? 0);
  const sig = detectMediaSignature(stickerBuffer);

  if (sig.mimeType !== 'image/webp') {
    throw new ValidationError('File yang dipilih bukan stiker WebP yang valid.');
  }

  return mediaQueue.enqueue(async () => {
    const pngBuffer = await sharp(stickerBuffer, {
      failOn: 'error',
      page: 0,
      limitInputPixels: STICKER_LIMITS.maxInputPixels
    })
      .png({ compressionLevel: 8 })
      .toBuffer();

    return {
      buffer: pngBuffer,
      mimeType: 'image/png',
      wasAnimated: sig.isAnimatedWebp,
      sizeBytes: pngBuffer.length
    };
  });
}
