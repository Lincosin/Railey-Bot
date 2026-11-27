import { downloadValidatedMedia } from '../services/fileService.js';
import {
  getPdfMetadata,
  mergePdfBuffers,
  optimizePdfBuffer,
  splitPdfPages,
  validatePdfBuffer
} from '../services/pdfService.js';

/**
 * Penyimpanan antrean penggabungan PDF sementara per nomor pengguna (maks. 5 file per user).
 * @type {Map<string, Buffer[]>}
 */
const pendingPdfMerges = new Map();
const MAX_MERGE_FILES_PER_USER = 5;

export function clearAllPendingPdfMerges() {
  pendingPdfMerges.clear();
}

/**
 * Handler untuk command PDF Tools (Modul 5B):
 * - `!pdfinfo`
 * - `!pdfsplit <halaman/rentang>`
 * - `!pdfcompress`
 * - `!pdfadd` (menambahkan PDF ke daftar gabung)
 * - `!pdfmerge` (menggabungkan PDF yang sudah ditambahkan)
 * - `!pdfclear` (mengosongkan daftar gabung PDF)
 *
 * @param {object} params
 * @param {string} params.commandName
 * @param {string[]} params.args
 * @param {string} params.userPhone
 * @param {object} params.msg
 * @param {(targetMsg: object) => Promise<Buffer>} [params.downloadMediaFn]
 */
export async function handlePdfCommand({
  commandName,
  args,
  userPhone,
  msg,
  downloadMediaFn
}) {
  const userKey = String(userPhone || 'anonymous');

  if (commandName === 'pdfclear') {
    pendingPdfMerges.delete(userKey);
    return {
      reply: 'Daftar antrean penggabungan PDF Anda telah dikosongkan.',
      fileSizeBytes: 0
    };
  }

  if (commandName === 'pdfmerge') {
    const existingList = pendingPdfMerges.get(userKey) || [];
    const optionalAttached = await downloadValidatedMedia(msg, {
      allowedTypes: ['document'],
      downloadMediaFn
    });

    const buffersToMerge = [...existingList];
    let totalBytes = 0;

    if (optionalAttached) {
      await validatePdfBuffer(optionalAttached.buffer);
      buffersToMerge.push(optionalAttached.buffer);
      totalBytes += optionalAttached.sizeBytes;
    }

    if (buffersToMerge.length < 2) {
      return {
        reply:
          'Untuk menggabungkan PDF:\n1. Kirim/balas PDF pertama dengan `!pdfadd`\n2. Kirim/balas PDF kedua dengan `!pdfadd` (atau langsung `!pdfmerge`)\nMinimal dibutuhkan 2 file PDF.',
        fileSizeBytes: 0
      };
    }

    try {
      const merged = await mergePdfBuffers(buffersToMerge);
      return {
        mediaReply: {
          document: merged.buffer,
          mimetype: 'application/pdf',
          fileName: 'merged.pdf',
          caption: `Berhasil menggabungkan *${merged.documentCount} dokumen PDF* (${merged.pageCount} halaman, ${Math.max(1, Math.round(merged.sizeBytes / 1024))} KB).`
        },
        fileSizeBytes: totalBytes || merged.sizeBytes
      };
    } finally {
      pendingPdfMerges.delete(userKey);
    }
  }

  const media = await downloadValidatedMedia(msg, {
    allowedTypes: ['document'],
    downloadMediaFn
  });

  if (!media) {
    return {
      reply:
        'Kirim atau balas (reply) dokumen PDF dengan perintah PDF Tools.\nContoh:\n- `!pdfinfo`\n- `!pdfsplit 1-2`\n- `!pdfcompress`\n- `!pdfadd` lalu `!pdfmerge`',
      fileSizeBytes: 0
    };
  }

  if (commandName === 'pdfadd') {
    await validatePdfBuffer(media.buffer);
    const list = pendingPdfMerges.get(userKey) || [];
    if (list.length >= MAX_MERGE_FILES_PER_USER) {
      return {
        reply: `Antrean PDF Anda sudah mencapai batas (${MAX_MERGE_FILES_PER_USER} file). Ketik *!pdfmerge* untuk menggabungkan atau *!pdfclear* untuk mengulang.`,
        fileSizeBytes: 0
      };
    }
    list.push(media.buffer);
    pendingPdfMerges.set(userKey, list);
    return {
      reply: `Dokumen PDF ke-*${list.length}* berhasil ditambahkan ke antrean. Kirim PDF berikutnya dengan *!pdfadd* atau ketik *!pdfmerge* untuk menggabungkan.`,
      fileSizeBytes: media.sizeBytes
    };
  }

  switch (commandName) {
    case 'pdfinfo': {
      const info = await getPdfMetadata(media.buffer);
      return {
        reply: [
          '📄 *Informasi Dokumen PDF*',
          `- Jumlah Halaman: ${info.pageCount}`,
          info.title ? `- Judul: ${info.title}` : null,
          info.author ? `- Penulis: ${info.author}` : null,
          `- Ukuran: ${Math.max(1, Math.round(info.sizeBytes / 1024))} KB`
        ]
          .filter(Boolean)
          .join('\n'),
        fileSizeBytes: media.sizeBytes
      };
    }

    case 'pdfsplit': {
      if (!args[0]) {
        return {
          reply:
            'Masukkan nomor atau rentang halaman yang ingin dipisahkan.\nContoh: `!pdfsplit 1`, `!pdfsplit 1-3`, atau `!pdfsplit 1,3`.',
          fileSizeBytes: 0
        };
      }
      const res = await splitPdfPages(media.buffer, args.join(''));
      return {
        mediaReply: {
          document: res.buffer,
          mimetype: 'application/pdf',
          fileName: `split-pages-${res.extractedPages.join('-')}.pdf`,
          caption: `Berhasil memisahkan *${res.extractedPages.length} halaman* (halaman: ${res.extractedPages.join(', ')}) dari total ${res.totalSourcePages} halaman.`
        },
        fileSizeBytes: media.sizeBytes
      };
    }

    case 'pdfcompress': {
      const res = await optimizePdfBuffer(media.buffer);
      const beforeKb = Math.max(1, Math.round(res.originalBytes / 1024));
      const afterKb = Math.max(1, Math.round(res.compressedBytes / 1024));
      return {
        mediaReply: {
          document: res.buffer,
          mimetype: 'application/pdf',
          fileName: 'optimized.pdf',
          caption: `Optimasi PDF selesai (${res.pageCount} halaman): *${beforeKb} KB* -> *${afterKb} KB*.`
        },
        fileSizeBytes: media.sizeBytes
      };
    }

    default:
      return {
        reply: 'Perintah PDF Tools tidak dikenali.',
        fileSizeBytes: 0
      };
  }
}
