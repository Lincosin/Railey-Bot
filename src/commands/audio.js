import {
  compressAudioBuffer,
  convertMediaToAudio,
  trimAudioBuffer
} from '../services/ffmpegService.js';
import { downloadValidatedMedia } from '../services/fileService.js';

/**
 * Handler untuk command Audio Tools (Modul 5D):
 * - `!tomp3`
 * - `!audioconvert <mp3|wav|aac>`
 * - `!audiotrim <mulai_detik> <durasi_detik>`
 * - `!audiocompress`
 *
 * @param {object} params
 * @param {string} params.commandName
 * @param {string[]} params.args
 * @param {object} params.msg
 * @param {(targetMsg: object) => Promise<Buffer>} [params.downloadMediaFn]
 */
export async function handleAudioCommand({ commandName, args, msg, downloadMediaFn }) {
  const media = await downloadValidatedMedia(msg, {
    allowedTypes: ['audio', 'video', 'document'],
    downloadMediaFn
  });

  if (!media) {
    return {
      reply:
        'Kirim atau balas (reply) file audio/video dengan perintah Audio Tools.\nContoh:\n- `!tomp3`\n- `!audioconvert wav`\n- `!audiotrim 0 15`\n- `!audiocompress`',
      fileSizeBytes: 0
    };
  }

  switch (commandName) {
    case 'tomp3': {
      const res = await convertMediaToAudio(media.buffer, { targetFormat: 'mp3' });
      return {
        mediaReply: {
          audio: res.buffer,
          mimetype: res.mimeType,
          fileName: 'audio.mp3'
        },
        fileSizeBytes: media.sizeBytes
      };
    }

    case 'audioconvert': {
      const targetFormat = args[0] || 'mp3';
      const res = await convertMediaToAudio(media.buffer, { targetFormat });
      return {
        mediaReply: {
          document: res.buffer,
          mimetype: res.mimeType,
          fileName: `converted.${res.extension}`,
          caption: `Audio berhasil dikonversi ke *${res.extension.toUpperCase()}* (${Math.max(1, Math.round(res.sizeBytes / 1024))} KB).`
        },
        fileSizeBytes: media.sizeBytes
      };
    }

    case 'audiotrim': {
      if (args.length < 2) {
        return {
          reply:
            'Masukkan detik mulai dan durasi potong audio.\nContoh: `!audiotrim 0 20` (mulai detik ke-0 selama 20 detik).',
          fileSizeBytes: 0
        };
      }
      const res = await trimAudioBuffer(media.buffer, {
        startSeconds: args[0],
        durationSeconds: args[1]
      });
      return {
        mediaReply: {
          audio: res.buffer,
          mimetype: res.mimeType,
          fileName: 'trimmed.mp3'
        },
        fileSizeBytes: media.sizeBytes
      };
    }

    case 'audiocompress': {
      const res = await compressAudioBuffer(media.buffer);
      return {
        mediaReply: {
          audio: res.buffer,
          mimetype: res.mimeType,
          fileName: 'compressed.mp3'
        },
        fileSizeBytes: media.sizeBytes
      };
    }

    default:
      return {
        reply: 'Perintah Audio Tools tidak dikenali.',
        fileSizeBytes: 0
      };
  }
}
