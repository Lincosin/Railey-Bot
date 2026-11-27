import { downloadMediaMessage } from '@whiskeysockets/baileys';
import {
  convertStickerToImageBuffer,
  createStickerFromMediaBuffer
} from '../services/stickerService.js';
import { ValidationError } from '../utils/errors.js';
import { assertCanAcceptFile } from '../utils/fileManager.js';

/**
 *Membuka lapisan pesan ephemeral/viewOnce jika ada.
 * @param {object | null | undefined} messageContent
 * @returns {object | null}
 */
function unwrapMessageContent(messageContent) {
  if (!messageContent || typeof messageContent !== 'object') {
    return null;
  }
  return (
    messageContent.ephemeralMessage?.message ||
    messageContent.viewOnceMessage?.message ||
    messageContent.viewOnceMessageV2?.message ||
    messageContent
  );
}

/**
 * Mengekstrak pesan media target (baik yang dikirim langsung maupun yang di-quote/balas).
 *
 * @param {object} msg Objek WAMessage dari Baileys
 * @returns {{
 *   targetMessage: object,
 *   mediaType: 'image' | 'video' | 'sticker' | 'document',
 *   mediaNode: object,
 *   declaredSizeBytes: number
 * } | null}
 */
export function extractTargetMediaMessage(msg) {
  const inner = unwrapMessageContent(msg?.message);
  if (!inner) {
    return null;
  }

  const detectNode = (content) => {
    if (content.imageMessage) {
      return { mediaType: 'image', mediaNode: content.imageMessage };
    }
    if (content.videoMessage) {
      return { mediaType: 'video', mediaNode: content.videoMessage };
    }
    if (content.stickerMessage) {
      return { mediaType: 'sticker', mediaNode: content.stickerMessage };
    }
    if (content.documentMessage) {
      return { mediaType: 'document', mediaNode: content.documentMessage };
    }
    return null;
  };

  // 1. Cek apakah pesan langsung berisi media
  const direct = detectNode(inner);
  if (direct) {
    const declaredSizeBytes = Number(direct.mediaNode.fileLength || 0);
    return {
      targetMessage: msg,
      mediaType: direct.mediaType,
      mediaNode: direct.mediaNode,
      declaredSizeBytes: Number.isFinite(declaredSizeBytes) ? declaredSizeBytes : 0
    };
  }

  // 2. Cek apakah pesan membalas (quote) pesan media lain
  const contextInfo = inner.extendedTextMessage?.contextInfo;
  const quotedContent = unwrapMessageContent(contextInfo?.quotedMessage);
  if (quotedContent) {
    const quoted = detectNode(quotedContent);
    if (quoted) {
      const declaredSizeBytes = Number(quoted.mediaNode.fileLength || 0);
      return {
        targetMessage: {
          key: {
            remoteJid: msg.key?.remoteJid,
            id: contextInfo.stanzaId || 'QUOTED-MSG',
            participant: contextInfo.participant || undefined
          },
          message: quotedContent
        },
        mediaType: quoted.mediaType,
        mediaNode: quoted.mediaNode,
        declaredSizeBytes: Number.isFinite(declaredSizeBytes) ? declaredSizeBytes : 0
      };
    }
  }

  return null;
}

/**
 * Mengunduh buffer media dari objek WAMessage Baileys.
 * @param {object} targetMessage
 * @returns {Promise<Buffer>}
 */
async function defaultDownloadMedia(targetMessage) {
  const buffer = await downloadMediaMessage(targetMessage, 'buffer', {});
  return Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
}

/**
 * Handler untuk command `!sticker` / `!s` / `!stiker`.
 *
 * @param {object} params
 * @param {object} params.msg Objek pesan Baileys
 * @param {(targetMsg: object) => Promise<Buffer>} [params.downloadMediaFn]
 * @returns {Promise<{
 *   reply?: string,
 *   mediaReply?: { sticker: Buffer },
 *   fileSizeBytes: number
 * }>}
 */
export async function handleStickerCommand({ msg, downloadMediaFn = defaultDownloadMedia }) {
  const extracted = extractTargetMediaMessage(msg);
  if (!extracted || !['image', 'video', 'document'].includes(extracted.mediaType)) {
    return {
      reply:
        'Kirim gambar/GIF/video pendek (maks. 8 detik) dengan caption *!sticker*, atau balas media tersebut dengan perintah *!sticker*.',
      fileSizeBytes: 0
    };
  }

  // Periksa batas ukuran file dan ruang disk temporary sebelum mengunduh (Bagian 5 Railey.md)
  if (extracted.declaredSizeBytes > 0) {
    await assertCanAcceptFile(extracted.declaredSizeBytes);
  }

  const mediaBuffer = await downloadMediaFn(extracted.targetMessage);
  if (!Buffer.isBuffer(mediaBuffer) || mediaBuffer.length === 0) {
    throw new ValidationError('Gagal mengunduh file media dari pesan Anda. Silakan kirim ulang.');
  }

  const result = await createStickerFromMediaBuffer(mediaBuffer);

  return {
    mediaReply: {
      sticker: result.buffer
    },
    fileSizeBytes: mediaBuffer.length
  };
}

/**
 * Handler untuk command `!toimg` / `!toimage` (mengubah stiker menjadi gambar PNG).
 *
 * @param {object} params
 * @param {object} params.msg Objek pesan Baileys
 * @param {(targetMsg: object) => Promise<Buffer>} [params.downloadMediaFn]
 * @returns {Promise<{
 *   reply?: string,
 *   mediaReply?: { image: Buffer, caption: string },
 *   fileSizeBytes: number
 * }>}
 */
export async function handleToImgCommand({ msg, downloadMediaFn = defaultDownloadMedia }) {
  const extracted = extractTargetMediaMessage(msg);
  if (!extracted || extracted.mediaType !== 'sticker') {
    return {
      reply: 'Balas (reply) sebuah stiker dengan perintah *!toimg* untuk mengubahnya menjadi gambar.',
      fileSizeBytes: 0
    };
  }

  if (extracted.declaredSizeBytes > 0) {
    await assertCanAcceptFile(extracted.declaredSizeBytes);
  }

  const stickerBuffer = await downloadMediaFn(extracted.targetMessage);
  if (!Buffer.isBuffer(stickerBuffer) || stickerBuffer.length === 0) {
    throw new ValidationError('Gagal mengunduh stiker dari pesan yang dibalas.');
  }

  const result = await convertStickerToImageBuffer(stickerBuffer);
  const caption = result.wasAnimated
    ? 'Berikut hasil gambar (frame pertama) dari stiker animasi.'
    : 'Berikut hasil konversi stiker menjadi gambar.';

  return {
    mediaReply: {
      image: result.buffer,
      caption
    },
    fileSizeBytes: stickerBuffer.length
  };
}
