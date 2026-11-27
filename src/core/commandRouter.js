import settings from '../../config/settings.js';
import {
  handleAddAdminCommand,
  handleBlockUserCommand,
  handleListAdminCommand,
  handleRemoveAdminCommand,
  handleStatsCommand,
  handleUnblockUserCommand
} from '../commands/admin.js';
import { handleAudioCommand } from '../commands/audio.js';
import { handleConverterCommand } from '../commands/converter.js';
import { handleImageCommand } from '../commands/image.js';
import { getMainMenuText, getMenuOptionText } from '../commands/menu.js';
import { handlePdfCommand } from '../commands/pdf.js';
import { handleStickerCommand, handleToImgCommand } from '../commands/sticker.js';
import { handleToolsCommand } from '../commands/tools.js';
import { handleVideoCommand } from '../commands/video.js';
import { getDatabase } from '../database/database.js';
import { logUsage } from '../database/repositories/usageLogRepository.js';
import { ROLES, hasRequiredRole, resolveUserAccess } from '../middleware/accessControl.js';
import { checkRateLimit } from '../middleware/rateLimit.js';
import { parseCommandInput } from '../middleware/validation.js';
import { AppError, ResourceLimitError, ValidationError } from '../utils/errors.js';
import logger from '../utils/logger.js';

const COMMAND_DEFINITIONS = Object.freeze({
  ping: { minRole: ROLES.USER },
  tes: { minRole: ROLES.USER },
  test: { minRole: ROLES.USER },
  cek: { minRole: ROLES.USER },
  menu: { minRole: ROLES.USER },
  halo: { minRole: ROLES.USER },
  hi: { minRole: ROLES.USER },
  mulai: { minRole: ROLES.USER },
  start: { minRole: ROLES.USER },
  help: { minRole: ROLES.USER },
  bantuan: { minRole: ROLES.USER },
  menu_option: { minRole: ROLES.USER },
  whoami: { minRole: ROLES.USER },

  // Fase 4: Sticker Maker
  sticker: { minRole: ROLES.USER },
  stiker: { minRole: ROLES.USER },
  s: { minRole: ROLES.USER },
  toimg: { minRole: ROLES.USER },
  toimage: { minRole: ROLES.USER },

  // Fase 5A: Image Tools
  imgconvert: { minRole: ROLES.USER },
  imgresize: { minRole: ROLES.USER },
  imgcompress: { minRole: ROLES.USER },
  imgrotate: { minRole: ROLES.USER },
  grayscale: { minRole: ROLES.USER },
  imginfo: { minRole: ROLES.USER },

  // Fase 5B: File Converter & PDF Tools
  img2pdf: { minRole: ROLES.USER },
  pdfinfo: { minRole: ROLES.USER },
  pdfsplit: { minRole: ROLES.USER },
  pdfcompress: { minRole: ROLES.USER },
  pdfadd: { minRole: ROLES.USER },
  pdfmerge: { minRole: ROLES.USER },
  pdfclear: { minRole: ROLES.USER },

  // Fase 5C: Video & GIF Tools
  vid2gif: { minRole: ROLES.USER },
  gif2mp4: { minRole: ROLES.USER },
  vidtrim: { minRole: ROLES.USER },
  vidcompress: { minRole: ROLES.USER },
  thumbnail: { minRole: ROLES.USER },
  mediainfo: { minRole: ROLES.USER },

  // Fase 5D: Audio Tools
  tomp3: { minRole: ROLES.USER },
  audioconvert: { minRole: ROLES.USER },
  audiotrim: { minRole: ROLES.USER },
  audiocompress: { minRole: ROLES.USER },

  // Fase 6 / Bagian 2.7: Tools Tambahan (QR, Kalkulator, Password Generator)
  qr: { minRole: ROLES.USER },
  qrcode: { minRole: ROLES.USER },
  calc: { minRole: ROLES.USER },
  hitung: { minRole: ROLES.USER },
  passgen: { minRole: ROLES.USER },
  password: { minRole: ROLES.USER },

  // Admin & Superadmin
  stats: { minRole: ROLES.ADMIN },
  listadmin: { minRole: ROLES.ADMIN },
  block: { minRole: ROLES.ADMIN },
  unblock: { minRole: ROLES.ADMIN },
  addadmin: { minRole: ROLES.SUPERADMIN },
  removeadmin: { minRole: ROLES.SUPERADMIN }
});

/**
 * Memproses dan merutekan pesan pengguna ke command handler yang sesuai
 * dengan pemeriksaan access control, rate limit, dan pencatatan usage_logs.
 */
export async function routeCommand({
  text,
  senderJid,
  pushName = null,
  msg = null,
  downloadMediaFn = undefined,
  ownerNumber = settings.ownerNumber,
  db = getDatabase()
}) {
  const startTime = Date.now();
  const parsed = parseCommandInput(text);

  if (!parsed.isCommand) {
    return { handled: false };
  }

  let commandName = parsed.command;
  const trimmedRaw = typeof text === 'string' ? text.trim() : '';
  const hasExplicitPrefix =
    trimmedRaw.startsWith('!') || trimmedRaw.startsWith('/') || trimmedRaw.startsWith('.');
  if (
    hasExplicitPrefix &&
    commandName === 'menu_option' &&
    ['!sticker', '!stiker', '/sticker', '/stiker', '.sticker', '.stiker'].includes(
      trimmedRaw.toLowerCase()
    )
  ) {
    commandName = 'sticker';
  }

  const cmdDef = COMMAND_DEFINITIONS[commandName];

  const access = resolveUserAccess({
    senderJid,
    pushName,
    ownerNumber,
    db
  });

  // 1. Tolak pengguna yang diblokir
  if (access.isBlocked) {
    logUsage(
      {
        userPhone: access.phoneNumber,
        command: commandName,
        status: 'blocked',
        durationMs: Date.now() - startTime
      },
      db
    );
    return {
      handled: true,
      command: commandName,
      status: 'blocked',
      reply: 'Maaf, akses Anda ke bot ini sedang dibatasi.'
    };
  }

  // 2. Periksa Rate Limit per pengguna
  const rateStatus = checkRateLimit(access.phoneNumber);
  if (!rateStatus.allowed) {
    logUsage(
      {
        userPhone: access.phoneNumber,
        command: commandName,
        status: 'rate_limited',
        durationMs: Date.now() - startTime
      },
      db
    );
    return {
      handled: true,
      command: commandName,
      status: 'rate_limited',
      reply: `Terlalu banyak permintaan dalam waktu singkat. Silakan tunggu ${rateStatus.retryAfterSeconds} detik lagi.`
    };
  }

  // 3. Jika command berprefiks tidak dikenal, berikan panduan singkat
  if (!cmdDef) {
    logUsage(
      {
        userPhone: access.phoneNumber,
        command: commandName,
        status: 'unknown_command',
        durationMs: Date.now() - startTime
      },
      db
    );
    return {
      handled: true,
      command: commandName,
      status: 'unknown_command',
      reply: `Perintah *!${commandName}* tidak dikenali. Ketik *!menu* atau *9* untuk melihat daftar fitur dan bantuan.`
    };
  }

  // 4. Periksa Role / Hak Akses
  if (!hasRequiredRole(access.role, cmdDef.minRole)) {
    logUsage(
      {
        userPhone: access.phoneNumber,
        command: commandName,
        status: 'forbidden',
        durationMs: Date.now() - startTime
      },
      db
    );
    const neededLabel = cmdDef.minRole === ROLES.SUPERADMIN ? 'Superadmin' : 'Admin';
    return {
      handled: true,
      command: commandName,
      status: 'forbidden',
      reply: `Maaf, perintah ini hanya dapat dijalankan oleh ${neededLabel}.`
    };
  }

  // 5. Jalankan handler command
  try {
    let reply = '';
    let mediaReply = undefined;
    let fileSizeBytes = 0;

    switch (commandName) {
      case 'ping':
      case 'tes':
      case 'test':
      case 'cek':
        reply = 'Bot aktif';
        break;

      case 'menu':
      case 'halo':
      case 'hi':
      case 'mulai':
      case 'start':
        reply = getMainMenuText();
        break;

      case 'help':
      case 'bantuan':
        reply = getMenuOptionText('9');
        break;

      case 'menu_option':
        reply = getMenuOptionText(parsed.menuOption || parsed.args[0]);
        break;

      case 'whoami':
        reply = `Informasi Akun Anda:\n- Role: *${access.role}*\n- Status: *aktif*`;
        break;

      // Fase 4: Sticker Maker
      case 'sticker':
      case 'stiker':
      case 's': {
        const res = await handleStickerCommand({ msg, downloadMediaFn });
        reply = res.reply || '';
        mediaReply = res.mediaReply;
        fileSizeBytes = res.fileSizeBytes || 0;
        break;
      }

      case 'toimg':
      case 'toimage': {
        const res = await handleToImgCommand({ msg, downloadMediaFn });
        reply = res.reply || '';
        mediaReply = res.mediaReply;
        fileSizeBytes = res.fileSizeBytes || 0;
        break;
      }

      // Fase 5A: Image Tools
      case 'imgconvert':
      case 'imgresize':
      case 'imgcompress':
      case 'imgrotate':
      case 'grayscale':
      case 'imginfo': {
        const res = await handleImageCommand({
          commandName,
          args: parsed.args,
          msg,
          downloadMediaFn
        });
        reply = res.reply || '';
        mediaReply = res.mediaReply;
        fileSizeBytes = res.fileSizeBytes || 0;
        break;
      }

      // Fase 5B: File Converter & PDF Tools
      case 'img2pdf': {
        const res = await handleConverterCommand({
          commandName,
          msg,
          downloadMediaFn
        });
        reply = res.reply || '';
        mediaReply = res.mediaReply;
        fileSizeBytes = res.fileSizeBytes || 0;
        break;
      }

      case 'pdfinfo':
      case 'pdfsplit':
      case 'pdfcompress':
      case 'pdfadd':
      case 'pdfmerge':
      case 'pdfclear': {
        const res = await handlePdfCommand({
          commandName,
          args: parsed.args,
          userPhone: access.phoneNumber,
          msg,
          downloadMediaFn
        });
        reply = res.reply || '';
        mediaReply = res.mediaReply;
        fileSizeBytes = res.fileSizeBytes || 0;
        break;
      }

      // Fase 5C: Video & GIF Tools
      case 'vid2gif':
      case 'gif2mp4':
      case 'vidtrim':
      case 'vidcompress':
      case 'thumbnail':
      case 'mediainfo': {
        const res = await handleVideoCommand({
          commandName,
          args: parsed.args,
          msg,
          downloadMediaFn
        });
        reply = res.reply || '';
        mediaReply = res.mediaReply;
        fileSizeBytes = res.fileSizeBytes || 0;
        break;
      }

      // Fase 5D: Audio Tools
      case 'tomp3':
      case 'audioconvert':
      case 'audiotrim':
      case 'audiocompress': {
        const res = await handleAudioCommand({
          commandName,
          args: parsed.args,
          msg,
          downloadMediaFn
        });
        reply = res.reply || '';
        mediaReply = res.mediaReply;
        fileSizeBytes = res.fileSizeBytes || 0;
        break;
      }

      // Fase 6 / Bagian 2.7: Tools Tambahan
      case 'qr':
      case 'qrcode':
      case 'calc':
      case 'hitung':
      case 'passgen':
      case 'password': {
        const res = await handleToolsCommand({
          commandName,
          args: parsed.args,
          rawArgs: parsed.rawArgs
        });
        reply = res.reply || '';
        mediaReply = res.mediaReply;
        fileSizeBytes = res.fileSizeBytes || 0;
        break;
      }

      // Admin & Superadmin
      case 'stats':
        reply = handleStatsCommand(db);
        break;

      case 'listadmin':
        reply = handleListAdminCommand(db);
        break;

      case 'block':
        reply = handleBlockUserCommand({ args: parsed.args, callerAccess: access, db });
        break;

      case 'unblock':
        reply = handleUnblockUserCommand({ args: parsed.args, db });
        break;

      case 'addadmin':
        reply = handleAddAdminCommand({ args: parsed.args, callerAccess: access, db });
        break;

      case 'removeadmin':
        reply = handleRemoveAdminCommand({ args: parsed.args, callerAccess: access, db });
        break;

      default:
        reply = getMainMenuText();
        break;
    }

    logUsage(
      {
        userPhone: access.phoneNumber,
        command: parsed.menuOption && commandName === 'menu_option' ? `menu_${parsed.menuOption}` : commandName,
        status: 'success',
        fileSize: fileSizeBytes,
        durationMs: Date.now() - startTime
      },
      db
    );

    return {
      handled: true,
      command: commandName,
      status: 'success',
      reply: reply || undefined,
      mediaReply
    };
  } catch (error) {
    const isOperational =
      error instanceof ValidationError ||
      error instanceof ResourceLimitError ||
      (error instanceof AppError && error.isOperational);

    const statusLabel =
      error instanceof ValidationError
        ? 'validation_error'
        : error instanceof ResourceLimitError
          ? 'resource_limit'
          : 'error';

    logUsage(
      {
        userPhone: access.phoneNumber,
        command: commandName,
        status: statusLabel,
        durationMs: Date.now() - startTime
      },
      db
    );

    if (isOperational) {
      return {
        handled: true,
        command: commandName,
        status: statusLabel,
        reply: error.message
      };
    }

    logger.error({ err: error, command: commandName }, 'Gagal menjalankan command.');
    return {
      handled: true,
      command: commandName,
      status: 'error',
      reply: 'Terjadi kesalahan internal saat memproses perintah Anda.'
    };
  }
}
