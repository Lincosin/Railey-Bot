import { downloadValidatedMedia } from '../services/fileService.js';
import {
  compressImage,
  convertImageFormat,
  getImageMetadata,
  grayscaleImage,
  resizeImage,
  rotateImage
} from '../services/imageService.js';

/**
 * Handler untuk command Image Tools:
 * - `!imgconvert <jpg|png|webp>`
 * - `!imgresize <lebar> [tinggi]`
 * - `!imgcompress [kualitas]`
 * - `!imgrotate <90|180|270>`
 * - `!grayscale`
 * - `!imginfo`
 *
 * @param {object} params
 * @param {string} params.commandName
 * @param {string[]} params.args
 * @param {object} params.msg
 * @param {(targetMsg: object) => Promise<Buffer>} [params.downloadMediaFn]
 */
export async function handleImageCommand({ commandName, args, msg, downloadMediaFn }) {
  const media = await downloadValidatedMedia(msg, {
    allowedTypes: ['image', 'document'],
    downloadMediaFn
  });

  if (!media) {
    return {
      reply:
        'Kirim atau balas (reply) sebuah gambar dengan perintah Image Tools.\nContoh:\n- `!imgconvert png`\n- `!imgresize 800`\n- `!imgcompress 75`\n- `!imgrotate 90`\n- `!grayscale`\n- `!imginfo`',
      fileSizeBytes: 0
    };
  }

  switch (commandName) {
    case 'imgconvert': {
      const targetFmt = args[0] || 'png';
      const res = await convertImageFormat(media.buffer, targetFmt);
      return {
        mediaReply: {
          document: res.buffer,
          mimetype: res.mimeType,
          fileName: `converted.${res.extension}`,
          caption: `Gambar berhasil dikonversi ke *${res.extension.toUpperCase()}* (${Math.round(res.sizeBytes / 1024)} KB).`
        },
        fileSizeBytes: media.sizeBytes
      };
    }

    case 'imgresize': {
      if (!args[0]) {
        return {
          reply: 'Masukkan lebar piksel tujuan. Contoh: `!imgresize 800` atau `!imgresize 800 600`.',
          fileSizeBytes: 0
        };
      }
      const width = args[0];
      const height = args[1] !== undefined ? args[1] : null;
      const res = await resizeImage(media.buffer, { width, height });
      return {
        mediaReply: {
          image: res.buffer,
          caption: `Gambar berhasil diubah ukurannya menjadi *${res.width}x${res.height}* piksel.`
        },
        fileSizeBytes: media.sizeBytes
      };
    }

    case 'imgcompress': {
      const quality = args[0] !== undefined ? args[0] : 75;
      const res = await compressImage(media.buffer, { quality });
      const beforeKb = Math.max(1, Math.round(res.originalBytes / 1024));
      const afterKb = Math.max(1, Math.round(res.compressedBytes / 1024));
      return {
        mediaReply: {
          image: res.buffer,
          caption: `Gambar dikompres (kualitas ${res.quality}): *${beforeKb} KB* -> *${afterKb} KB*.`
        },
        fileSizeBytes: media.sizeBytes
      };
    }

    case 'imgrotate': {
      const angle = args[0] !== undefined ? args[0] : 90;
      const res = await rotateImage(media.buffer, angle);
      return {
        mediaReply: {
          image: res.buffer,
          caption: `Gambar berhasil diputar *${res.angle}°*.`
        },
        fileSizeBytes: media.sizeBytes
      };
    }

    case 'grayscale': {
      const res = await grayscaleImage(media.buffer);
      return {
        mediaReply: {
          image: res.buffer,
          caption: 'Gambar berhasil diubah menjadi hitam-putih (grayscale).'
        },
        fileSizeBytes: media.sizeBytes
      };
    }

    case 'imginfo': {
      const info = await getImageMetadata(media.buffer);
      return {
        reply: [
          '🖼️ *Informasi Gambar*',
          `- Format: ${info.format.toUpperCase()} (${info.mimeType})`,
          `- Dimensi: ${info.width} x ${info.height} piksel`,
          `- Channel: ${info.channels} (Transparansi: ${info.hasAlpha ? 'Ya' : 'Tidak'})`,
          `- Ukuran: ${Math.max(1, Math.round(info.sizeBytes / 1024))} KB`
        ].join('\n'),
        fileSizeBytes: media.sizeBytes
      };
    }

    default:
      return {
        reply: 'Perintah Image Tools tidak dikenali.',
        fileSizeBytes: 0
      };
  }
}
