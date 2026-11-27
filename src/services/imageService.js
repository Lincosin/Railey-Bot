import sharp from 'sharp';
import settings from '../../config/settings.js';
import { ValidationError } from '../utils/errors.js';
import { assertCanAcceptFile, mediaQueue } from '../utils/fileManager.js';
import { withProcessTimeout } from './fileService.js';
import { STICKER_LIMITS, detectMediaSignature } from './stickerService.js';

const SUPPORTED_TARGET_FORMATS = Object.freeze({
  jpg: { sharpFormat: 'jpeg', mimeType: 'image/jpeg', extension: 'jpg' },
  jpeg: { sharpFormat: 'jpeg', mimeType: 'image/jpeg', extension: 'jpg' },
  png: { sharpFormat: 'png', mimeType: 'image/png', extension: 'png' },
  webp: { sharpFormat: 'webp', mimeType: 'image/webp', extension: 'webp' }
});

/**
 * Memvalidasi bahwa buffer adalah gambar statis (JPG, PNG, WEBP) yang valid dan sesuai batas ukuran.
 * @param {Buffer} imageBuffer
 */
export async function validateImageBuffer(imageBuffer) {
  await assertCanAcceptFile(imageBuffer?.length ?? 0);
  const sig = detectMediaSignature(imageBuffer);
  if (sig.category !== 'image') {
    throw new ValidationError(
      'File yang dikirim bukan gambar statis yang valid. Gunakan file JPG, PNG, atau WEBP.'
    );
  }
  return sig;
}

/**
 * Mengonversi gambar ke format JPG, PNG, atau WEBP.
 * @param {Buffer} imageBuffer
 * @param {string} targetFormat ('jpg' | 'jpeg' | 'png' | 'webp')
 */
export async function convertImageFormat(imageBuffer, targetFormat) {
  await validateImageBuffer(imageBuffer);
  const key = String(targetFormat || '').trim().toLowerCase();
  const fmt = SUPPORTED_TARGET_FORMATS[key];

  if (!fmt) {
    throw new ValidationError(
      'Format tujuan tidak didukung. Pilih salah satu: *jpg*, *png*, atau *webp*.'
    );
  }

  return mediaQueue.enqueue(() =>
    withProcessTimeout(async () => {
      let pipeline = sharp(imageBuffer, {
        failOn: 'error',
        limitInputPixels: STICKER_LIMITS.maxInputPixels
      });

      if (fmt.sharpFormat === 'jpeg') {
        pipeline = pipeline.flatten({ background: '#ffffff' }).jpeg({ quality: 88 });
      } else if (fmt.sharpFormat === 'png') {
        pipeline = pipeline.png({ compressionLevel: 8 });
      } else {
        pipeline = pipeline.webp({ quality: 85 });
      }

      const outBuffer = await pipeline.toBuffer();
      return {
        buffer: outBuffer,
        mimeType: fmt.mimeType,
        extension: fmt.extension,
        sizeBytes: outBuffer.length
      };
    }, settings.limits.processTimeoutMs)
  );
}

/**
 * Mengubah ukuran (resize) gambar dengan mempertahankan rasio aspek secara default.
 * @param {Buffer} imageBuffer
 * @param {object} options
 * @param {number} options.width
 * @param {number | null} [options.height=null]
 */
export async function resizeImage(imageBuffer, { width, height = null } = {}) {
  const sig = await validateImageBuffer(imageBuffer);
  const parsedWidth = Number.parseInt(String(width), 10);
  const parsedHeight = height !== null && height !== undefined ? Number.parseInt(String(height), 10) : null;

  if (Number.isNaN(parsedWidth) || parsedWidth < 16 || parsedWidth > 4096) {
    throw new ValidationError('Lebar gambar (width) harus berupa angka antara 16 hingga 4096 piksel.');
  }

  if (parsedHeight !== null && (Number.isNaN(parsedHeight) || parsedHeight < 16 || parsedHeight > 4096)) {
    throw new ValidationError('Tinggi gambar (height) harus berupa angka antara 16 hingga 4096 piksel.');
  }

  return mediaQueue.enqueue(() =>
    withProcessTimeout(async () => {
      const { data, info } = await sharp(imageBuffer, {
        failOn: 'error',
        limitInputPixels: STICKER_LIMITS.maxInputPixels
      })
        .resize(parsedWidth, parsedHeight, {
          fit: 'inside',
          withoutEnlargement: false
        })
        .toBuffer({ resolveWithObject: true });

      return {
        buffer: data,
        width: info.width,
        height: info.height,
        mimeType: sig.mimeType,
        extension: sig.extension,
        sizeBytes: data.length
      };
    }, settings.limits.processTimeoutMs)
  );
}

/**
 * Mengompres gambar dengan pilihan kualitas (10-95).
 * @param {Buffer} imageBuffer
 * @param {object} [options]
 * @param {number} [options.quality=75]
 */
export async function compressImage(imageBuffer, { quality = 75 } = {}) {
  await validateImageBuffer(imageBuffer);
  const parsedQuality = Number.parseInt(String(quality), 10);

  if (Number.isNaN(parsedQuality) || parsedQuality < 10 || parsedQuality > 95) {
    throw new ValidationError('Kualitas kompresi harus berupa angka antara 10 hingga 95.');
  }

  return mediaQueue.enqueue(() =>
    withProcessTimeout(async () => {
      const outBuffer = await sharp(imageBuffer, {
        failOn: 'error',
        limitInputPixels: STICKER_LIMITS.maxInputPixels
      })
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: parsedQuality, mozjpeg: true })
        .toBuffer();

      return {
        buffer: outBuffer,
        mimeType: 'image/jpeg',
        extension: 'jpg',
        originalBytes: imageBuffer.length,
        compressedBytes: outBuffer.length,
        quality: parsedQuality
      };
    }, settings.limits.processTimeoutMs)
  );
}

/**
 * Memutar gambar sebesar 90, 180, atau 270 derajat.
 * @param {Buffer} imageBuffer
 * @param {number} [angle=90]
 */
export async function rotateImage(imageBuffer, angle = 90) {
  const sig = await validateImageBuffer(imageBuffer);
  const parsedAngle = Number.parseInt(String(angle), 10);
  const allowedAngles = new Set([90, 180, 270]);

  if (!allowedAngles.has(parsedAngle)) {
    throw new ValidationError('Sudut rotasi harus 90, 180, atau 270 derajat.');
  }

  return mediaQueue.enqueue(() =>
    withProcessTimeout(async () => {
      const outBuffer = await sharp(imageBuffer, {
        failOn: 'error',
        limitInputPixels: STICKER_LIMITS.maxInputPixels
      })
        .rotate(parsedAngle)
        .toBuffer();

      return {
        buffer: outBuffer,
        mimeType: sig.mimeType,
        extension: sig.extension,
        angle: parsedAngle,
        sizeBytes: outBuffer.length
      };
    }, settings.limits.processTimeoutMs)
  );
}

/**
 * Mengubah gambar menjadi hitam-putih (grayscale).
 * @param {Buffer} imageBuffer
 */
export async function grayscaleImage(imageBuffer) {
  const sig = await validateImageBuffer(imageBuffer);

  return mediaQueue.enqueue(() =>
    withProcessTimeout(async () => {
      const outBuffer = await sharp(imageBuffer, {
        failOn: 'error',
        limitInputPixels: STICKER_LIMITS.maxInputPixels
      })
        .grayscale()
        .toBuffer();

      return {
        buffer: outBuffer,
        mimeType: sig.mimeType,
        extension: sig.extension,
        sizeBytes: outBuffer.length
      };
    }, settings.limits.processTimeoutMs)
  );
}

/**
 * Mengambil metadata dasar gambar.
 * @param {Buffer} imageBuffer
 */
export async function getImageMetadata(imageBuffer) {
  const sig = await validateImageBuffer(imageBuffer);
  const meta = await sharp(imageBuffer, {
    failOn: 'error',
    limitInputPixels: STICKER_LIMITS.maxInputPixels
  }).metadata();

  return {
    format: meta.format || sig.extension,
    mimeType: sig.mimeType,
    width: meta.width || 0,
    height: meta.height || 0,
    channels: meta.channels || 0,
    hasAlpha: Boolean(meta.hasAlpha),
    sizeBytes: imageBuffer.length
  };
}
