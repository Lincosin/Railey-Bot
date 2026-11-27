import { downloadMediaMessage } from '@whiskeysockets/baileys';
import settings from '../../config/settings.js';
import { ResourceLimitError, ValidationError } from '../utils/errors.js';
import { assertCanAcceptFile } from '../utils/fileManager.js';

/**
 * Membungkus promise dengan batas waktu eksekusi (`PROCESS_TIMEOUT_SECONDS`).
 * @template T
 * @param {Promise<T>} promise
 * @param {number} [timeoutMs=settings.limits.processTimeoutMs]
 * @param {string} [timeoutMessage]
 * @returns {Promise<T>}
 */
export async function withProcessTimeout(
  taskOrPromise,
  timeoutMs = settings.limits.processTimeoutMs,
  timeoutMessage = 'Pemrosesan melebihi batas waktu maksimum.'
) {
  let timer = null;
  const promise = typeof taskOrPromise === 'function' ? taskOrPromise() : taskOrPromise;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new ResourceLimitError(timeoutMessage));
    }, timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

/**
 * Membuka pembungkus pesan ephemeral / viewOnce bila ada.
 * @param {object | null | undefined} messageContent
 * @returns {object | null}
 */
export function unwrapMessageContent(messageContent) {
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
 * Mengekstrak informasi lampiran media dari pesan langsung atau pesan yang di-quote.
 *
 * @param {object} msg Objek WAMessage Baileys
 * @returns {{
 *   targetMessage: object,
 *   mediaType: 'image' | 'video' | 'audio' | 'document' | 'sticker',
 *   mediaNode: object,
 *   mimeType: string,
 *   fileName: string,
 *   declaredSizeBytes: number
 * } | null}
 */
export function extractMediaAttachment(msg) {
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
    if (content.audioMessage) {
      return { mediaType: 'audio', mediaNode: content.audioMessage };
    }
    if (content.documentMessage) {
      return { mediaType: 'document', mediaNode: content.documentMessage };
    }
    if (content.stickerMessage) {
      return { mediaType: 'sticker', mediaNode: content.stickerMessage };
    }
    return null;
  };

  const buildInfo = (targetMessage, detected) => {
    const rawSize = Number(detected.mediaNode.fileLength || 0);
    return {
      targetMessage,
      mediaType: detected.mediaType,
      mediaNode: detected.mediaNode,
      mimeType: String(detected.mediaNode.mimetype || '').toLowerCase(),
      fileName: String(detected.mediaNode.fileName || ''),
      declaredSizeBytes: Number.isFinite(rawSize) && rawSize > 0 ? rawSize : 0
    };
  };

  // 1. Cek media langsung pada pesan
  const direct = detectNode(inner);
  if (direct) {
    return buildInfo(msg, direct);
  }

  // 2. Cek media pada pesan yang dibalas (quotedMessage)
  const contextInfo = inner.extendedTextMessage?.contextInfo;
  const quotedContent = unwrapMessageContent(contextInfo?.quotedMessage);
  if (quotedContent) {
    const quoted = detectNode(quotedContent);
    if (quoted) {
      const targetMsg = {
        key: {
          remoteJid: msg.key?.remoteJid,
          id: contextInfo.stanzaId || 'QUOTED-MEDIA',
          participant: contextInfo.participant || undefined
        },
        message: quotedContent
      };
      return buildInfo(targetMsg, quoted);
    }
  }

  return null;
}

/**
 * Mengunduh buffer media setelah memvalidasi jenis dan ukuran file.
 *
 * @param {object} msg
 * @param {object} [options]
 * @param {Array<'image' | 'video' | 'audio' | 'document' | 'sticker'>} [options.allowedTypes]
 * @param {(targetMsg: object) => Promise<Buffer>} [options.downloadMediaFn]
 * @returns {Promise<{
 *   buffer: Buffer,
 *   mediaType: string,
 *   mimeType: string,
 *   fileName: string,
 *   sizeBytes: number
 * } | null>}
 */
export async function downloadValidatedMedia(
  msg,
  { allowedTypes = ['image', 'video', 'audio', 'document', 'sticker'], downloadMediaFn } = {}
) {
  const attachment = extractMediaAttachment(msg);
  if (!attachment) {
    return null;
  }

  if (Array.isArray(allowedTypes) && !allowedTypes.includes(attachment.mediaType)) {
    return null;
  }

  if (attachment.declaredSizeBytes > 0) {
    await assertCanAcceptFile(attachment.declaredSizeBytes);
  }

  const downloader =
    typeof downloadMediaFn === 'function'
      ? downloadMediaFn
      : async (targetMsg) => {
          const buf = await downloadMediaMessage(targetMsg, 'buffer', {});
          return Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
        };

  const buffer = await downloader(attachment.targetMessage);
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new ValidationError('Gagal mengunduh file media dari pesan. Pastikan file masih tersedia.');
  }

  await assertCanAcceptFile(buffer.length);

  return {
    buffer,
    mediaType: attachment.mediaType,
    mimeType: attachment.mimeType,
    fileName: attachment.fileName,
    sizeBytes: buffer.length
  };
}
