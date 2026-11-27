import { downloadValidatedMedia } from '../services/fileService.js';
import { convertImageToPdf } from '../services/pdfService.js';

/**
 * Handler untuk command File Converter (Modul 5B):
 * - `!img2pdf` (mengubah gambar JPG/PNG/WEBP menjadi dokumen PDF)
 *
 * @param {object} params
 * @param {string} params.commandName
 * @param {object} params.msg
 * @param {(targetMsg: object) => Promise<Buffer>} [params.downloadMediaFn]
 */
export async function handleConverterCommand({ commandName, msg, downloadMediaFn }) {
  if (commandName !== 'img2pdf') {
    return {
      reply: 'Perintah File Converter tidak dikenali. Gunakan `!img2pdf` pada gambar.',
      fileSizeBytes: 0
    };
  }

  const media = await downloadValidatedMedia(msg, {
    allowedTypes: ['image', 'document'],
    downloadMediaFn
  });

  if (!media) {
    return {
      reply: 'Kirim atau balas (reply) sebuah gambar (JPG/PNG/WEBP) dengan perintah *!img2pdf*.',
      fileSizeBytes: 0
    };
  }

  const res = await convertImageToPdf(media.buffer);

  return {
    mediaReply: {
      document: res.buffer,
      mimetype: 'application/pdf',
      fileName: 'converted-image.pdf',
      caption: `Gambar berhasil dikonversi menjadi PDF (${res.width}x${res.height}, ${Math.max(1, Math.round(res.sizeBytes / 1024))} KB).`
    },
    fileSizeBytes: media.sizeBytes
  };
}
