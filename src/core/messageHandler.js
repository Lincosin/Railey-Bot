import { isJidStatusBroadcast } from '@whiskeysockets/baileys';
import logger from '../utils/logger.js';
import { routeCommand } from './commandRouter.js';

const TEST_COMMANDS = new Set(['ping', '!ping', 'tes', '!tes', 'test', '!test', '!cek', 'cek']);

/**
 * Mengekstrak teks dari berbagai tipe pesan WhatsApp (teks biasa, balasan, atau caption media).
 * @param {object | null | undefined} messageContent
 * @returns {string}
 */
export function extractMessageText(messageContent) {
  if (!messageContent || typeof messageContent !== 'object') {
    return '';
  }

  const inner =
    messageContent.ephemeralMessage?.message ||
    messageContent.viewOnceMessage?.message ||
    messageContent.viewOnceMessageV2?.message ||
    messageContent;

  const rawText =
    inner.conversation ||
    inner.extendedTextMessage?.text ||
    inner.imageMessage?.caption ||
    inner.videoMessage?.caption ||
    inner.documentMessage?.caption ||
    '';

  return typeof rawText === 'string' ? rawText.trim() : '';
}

/**
 * Mengambil JID pengirim asli dari metadata pesan (bukan dari isi teks pesan).
 * @param {object} msg
 * @returns {string | null}
 */
export function extractSenderJid(msg) {
  const key = msg?.key;
  if (!key || typeof key.remoteJid !== 'string' || key.remoteJid.trim() === '') {
    return null;
  }
  return key.participant || key.remoteJid;
}

/**
 * Memeriksa apakah pesan masuk layak diproses oleh bot.
 * @param {object} msg
 * @param {string} [upsertType='notify']
 * @returns {boolean}
 */
export function shouldProcessMessage(msg, upsertType = 'notify') {
  if (upsertType !== 'notify') {
    return false;
  }
  if (!msg || !msg.key || !msg.message) {
    return false;
  }
  if (msg.key.fromMe) {
    return false;
  }

  const remoteJid = msg.key.remoteJid;
  if (typeof remoteJid !== 'string' || remoteJid.trim() === '') {
    return false;
  }

  if (remoteJid === 'status@broadcast' || isJidStatusBroadcast(remoteJid)) {
    return false;
  }

  return true;
}

/**
 * Memeriksa apakah teks merupakan pesan uji koneksi.
 * @param {string} text
 * @returns {boolean}
 */
export function isTestPingText(text) {
  if (typeof text !== 'string') {
    return false;
  }
  return TEST_COMMANDS.has(text.trim().toLowerCase());
}

/**
 * Menangani satu pesan masuk dan merutekannya melalui commandRouter.
 * Mendukung pengiriman balasan teks, stiker, gambar, video, audio, dan dokumen.
 *
 * @param {object} sock
 * @param {object} msg
 * @param {string} [upsertType='notify']
 * @param {object} [options]
 * @param {object} [options.db]
 * @param {string} [options.ownerNumber]
 * @param {(targetMsg: object) => Promise<Buffer>} [options.downloadMediaFn]
 * @returns {Promise<{handled: boolean, reply?: string, mediaReply?: object, status?: string}>}
 */
export async function handleIncomingMessage(sock, msg, upsertType = 'notify', options = {}) {
  if (!shouldProcessMessage(msg, upsertType)) {
    return { handled: false };
  }

  const text = extractMessageText(msg.message);
  if (!text) {
    return { handled: false };
  }

  const senderJid = extractSenderJid(msg);
  if (!senderJid) {
    return { handled: false };
  }

  const routed = await routeCommand({
    text,
    senderJid,
    pushName: msg.pushName || null,
    msg,
    downloadMediaFn: options.downloadMediaFn,
    ownerNumber: options.ownerNumber,
    db: options.db
  });

  if (routed.handled) {
    const media = routed.mediaReply;
    if (media?.sticker) {
      await sock.sendMessage(
        msg.key.remoteJid,
        { sticker: media.sticker },
        { quoted: msg }
      );
    } else if (media?.image) {
      await sock.sendMessage(
        msg.key.remoteJid,
        {
          image: media.image,
          caption: media.caption || ''
        },
        { quoted: msg }
      );
    } else if (media?.video) {
      await sock.sendMessage(
        msg.key.remoteJid,
        {
          video: media.video,
          caption: media.caption || ''
        },
        { quoted: msg }
      );
    } else if (media?.audio) {
      await sock.sendMessage(
        msg.key.remoteJid,
        {
          audio: media.audio,
          mimetype: media.mimetype || 'audio/mpeg',
          ptt: false
        },
        { quoted: msg }
      );
    } else if (media?.document) {
      await sock.sendMessage(
        msg.key.remoteJid,
        {
          document: media.document,
          mimetype: media.mimetype || 'application/octet-stream',
          fileName: media.fileName || 'result.bin',
          caption: media.caption || ''
        },
        { quoted: msg }
      );
    } else if (routed.reply) {
      await sock.sendMessage(msg.key.remoteJid, { text: routed.reply }, { quoted: msg });
    }

    logger.info(
      {
        messageId: msg.key.id,
        isGroup: msg.key.remoteJid.endsWith('@g.us'),
        command: routed.command,
        status: routed.status
      },
      'Pesan perintah telah diproses dan dibalas.'
    );
  }

  return routed;
}

/**
 * Handler untuk event `messages.upsert` dari Baileys.
 * @param {object} sock
 * @param {{messages: Array<object>, type: string}} event
 */
export async function handleMessagesUpsert(sock, event) {
  const { messages, type } = event || {};
  if (!Array.isArray(messages) || messages.length === 0) {
    return;
  }

  for (const msg of messages) {
    try {
      await handleIncomingMessage(sock, msg, type);
    } catch (error) {
      logger.error(
        { err: error, messageId: msg?.key?.id },
        'Gagal memproses pesan masuk.'
      );
    }
  }
}
