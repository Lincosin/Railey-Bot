import {
  compressVideoBuffer,
  convertGifToMp4,
  convertVideoToGif,
  extractMediaInfo,
  extractVideoThumbnail,
  trimVideoBuffer
} from '../services/ffmpegService.js';
import { downloadValidatedMedia } from '../services/fileService.js';

/**
 * Handler untuk command Video & GIF Tools (Modul 5C):
 * - `!vid2gif`
 * - `!gif2mp4`
 * - `!vidtrim <mulai_detik> <durasi_detik>`
 * - `!vidcompress`
 * - `!thumbnail [detik]`
 * - `!mediainfo`
 *
 * @param {object} params
 * @param {string} params.commandName
 * @param {string[]} params.args
 * @param {object} params.msg
 * @param {(targetMsg: object) => Promise<Buffer>} [params.downloadMediaFn]
 */
export async function handleVideoCommand({ commandName, args, msg, downloadMediaFn }) {
  const media = await downloadValidatedMedia(msg, {
    allowedTypes: ['video', 'image', 'document', 'audio'],
    downloadMediaFn
  });

  if (!media) {
    return {
      reply:
        'Kirim atau balas (reply) file video/GIF dengan perintah Video Tools.\nContoh:\n- `!vid2gif`\n- `!gif2mp4`\n- `!vidtrim 0 5`\n- `!vidcompress`\n- `!thumbnail 1`\n- `!mediainfo`',
      fileSizeBytes: 0
    };
  }

  switch (commandName) {
    case 'vid2gif': {
      const res = await convertVideoToGif(media.buffer);
      return {
        mediaReply: {
          document: res.buffer,
          mimetype: 'image/gif',
          fileName: 'converted.gif',
          caption: `Video berhasil diubah menjadi GIF (${Math.max(1, Math.round(res.sizeBytes / 1024))} KB).`
        },
        fileSizeBytes: media.sizeBytes
      };
    }

    case 'gif2mp4': {
      const res = await convertGifToMp4(media.buffer);
      return {
        mediaReply: {
          video: res.buffer,
          caption: `GIF berhasil diubah menjadi MP4 (${Math.max(1, Math.round(res.sizeBytes / 1024))} KB).`
        },
        fileSizeBytes: media.sizeBytes
      };
    }

    case 'vidtrim': {
      if (args.length < 2) {
        return {
          reply:
            'Masukkan detik mulai dan durasi potong.\nContoh: `!vidtrim 0 10` (mulai detik ke-0 selama 10 detik).',
          fileSizeBytes: 0
        };
      }
      const res = await trimVideoBuffer(media.buffer, {
        startSeconds: args[0],
        durationSeconds: args[1]
      });
      return {
        mediaReply: {
          video: res.buffer,
          caption: `Video berhasil dipotong (mulai: ${res.startSeconds}s, durasi: ${res.durationSeconds}s).`
        },
        fileSizeBytes: media.sizeBytes
      };
    }

    case 'vidcompress': {
      const res = await compressVideoBuffer(media.buffer);
      const beforeKb = Math.max(1, Math.round(res.originalBytes / 1024));
      const afterKb = Math.max(1, Math.round(res.compressedBytes / 1024));
      return {
        mediaReply: {
          video: res.buffer,
          caption: `Video berhasil dikompres: *${beforeKb} KB* -> *${afterKb} KB*.`
        },
        fileSizeBytes: media.sizeBytes
      };
    }

    case 'thumbnail': {
      const atSeconds = args[0] !== undefined ? args[0] : 0;
      const res = await extractVideoThumbnail(media.buffer, { atSeconds });
      return {
        mediaReply: {
          image: res.buffer,
          caption: 'Berikut thumbnail dari video Anda.'
        },
        fileSizeBytes: media.sizeBytes
      };
    }

    case 'mediainfo': {
      const info = await extractMediaInfo(media.buffer);
      return {
        reply: [
          '🎬 *Informasi Media*',
          `- Tipe: ${info.kind.toUpperCase()} (${info.mimeType})`,
          `- Durasi: ${info.durationSeconds.toFixed(1)} detik`,
          info.width && info.height ? `- Resolusi: ${info.width} x ${info.height}` : null,
          info.videoCodec ? `- Codec Video: ${info.videoCodec}` : null,
          info.audioCodec ? `- Codec Audio: ${info.audioCodec}` : null,
          `- Ukuran: ${Math.max(1, Math.round(info.sizeBytes / 1024))} KB`
        ]
          .filter(Boolean)
          .join('\n'),
        fileSizeBytes: media.sizeBytes
      };
    }

    default:
      return {
        reply: 'Perintah Video Tools tidak dikenali.',
        fileSizeBytes: 0
      };
  }
}
