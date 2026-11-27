import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState
} from '@whiskeysockets/baileys';
import pino from 'pino';
import qrcode from 'qrcode-terminal';
import settings from '../../config/settings.js';
import logger from '../utils/logger.js';
import { PATHS, ensureRuntimeDirectories } from '../utils/paths.js';
import { handleMessagesUpsert } from './messageHandler.js';

const DEFAULT_BASE_DELAY_MS = 2000;
const DEFAULT_MAX_DELAY_MS = 60000;
const DEFAULT_MAX_RECONNECT_ATTEMPTS = 10;

let activeSocket = null;
let reconnectTimer = null;
let reconnectAttempts = 0;
let isShuttingDown = false;

/**
 * Menghitung jeda reconnect dengan exponential backoff terkontrol (tanpa loop agresif).
 * @param {number} attempt Percobaan ke-n (mulai dari 1)
 * @param {object} [options]
 * @param {number} [options.baseDelayMs=2000]
 * @param {number} [options.maxDelayMs=60000]
 * @returns {number}
 */
export function calculateReconnectDelay(
  attempt,
  { baseDelayMs = DEFAULT_BASE_DELAY_MS, maxDelayMs = DEFAULT_MAX_DELAY_MS } = {}
) {
  const normalizedAttempt = Math.max(1, Number.parseInt(String(attempt), 10) || 1);
  const exponential = baseDelayMs * Math.pow(2, normalizedAttempt - 1);
  return Math.min(exponential, maxDelayMs);
}

/**
 * Mengevaluasi penyebab terputusnya koneksi Baileys dan menentukan apakah perlu reconnect.
 * @param {object | undefined} lastDisconnect
 * @param {number} [currentAttempt=1]
 * @param {number} [maxAttempts=DEFAULT_MAX_RECONNECT_ATTEMPTS]
 * @returns {{
 *   statusCode: number | null,
 *   shouldReconnect: boolean,
 *   isLoggedOut: boolean,
 *   reason: string
 * }}
 */
export function evaluateDisconnect(
  lastDisconnect,
  currentAttempt = 1,
  maxAttempts = DEFAULT_MAX_RECONNECT_ATTEMPTS
) {
  const error = lastDisconnect?.error;
  const rawCode = error?.output?.statusCode ?? error?.statusCode ?? null;
  const statusCode = typeof rawCode === 'number' ? rawCode : null;

  if (statusCode === DisconnectReason.loggedOut) {
    return {
      statusCode,
      shouldReconnect: false,
      isLoggedOut: true,
      reason: 'Sesi WhatsApp telah logout (401).'
    };
  }

  if (statusCode === DisconnectReason.connectionReplaced) {
    return {
      statusCode,
      shouldReconnect: false,
      isLoggedOut: false,
      reason: 'Koneksi digantikan oleh sesi lain (440). Hentikan instance duplikat.'
    };
  }

  if (statusCode === DisconnectReason.forbidden) {
    return {
      statusCode,
      shouldReconnect: false,
      isLoggedOut: false,
      reason: 'Akses ditolak oleh server WhatsApp (403).'
    };
  }

  if (statusCode === DisconnectReason.badSession) {
    return {
      statusCode,
      shouldReconnect: false,
      isLoggedOut: true,
      reason: 'File sesi rusak atau tidak sinkron (500).'
    };
  }

  if (currentAttempt > maxAttempts) {
    return {
      statusCode,
      shouldReconnect: false,
      isLoggedOut: false,
      reason: `Melewati batas maksimum percobaan reconnect (${maxAttempts}x).`
    };
  }

  return {
    statusCode,
    shouldReconnect: true,
    isLoggedOut: false,
    reason: error?.message || 'Koneksi terputus sementara.'
  };
}

/**
 * Menampilkan QR pairing di terminal lokal dengan peringatan keamanan.
 * @param {string} qrString
 */
function renderPairingQrInTerminal(qrString) {
  console.log('\n============================================================');
  console.log(`  [${settings.appName}] Pindai QR Code di bawah menggunakan WhatsApp`);
  console.log('  KEAMANAN: Jangan pernah membagikan QR ini ke chat/publik!');
  console.log('============================================================\n');
  qrcode.generate(qrString, { small: true });
  console.log('\nMenunggu pemindaian QR...\n');
}

/**
 * Membuka koneksi WhatsApp menggunakan Baileys dan menyimpan sesi di storage/sessions.
 * @returns {Promise<object>} Instance socket Baileys
 */
export async function startWhatsAppConnection() {
  ensureRuntimeDirectories();
  isShuttingDown = false;

  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  const { state, saveCreds } = await useMultiFileAuthState(PATHS.sessions);

  let version = [2, 3000, 1015901307];
  try {
    const latest = await fetchLatestBaileysVersion();
    if (Array.isArray(latest?.version)) {
      version = latest.version;
    }
  } catch {
    logger.warn('Gagal mengambil versi WA terbaru dari jaringan, menggunakan versi fallback.');
  }

  // Logger internal Baileys diatur ke level warn/silent agar tidak membocorkan payload sensitif
  const baileysLogger = pino({
    name: `${settings.appName.toLowerCase()}-baileys`,
    level: 'warn'
  });

  const sock = makeWASocket({
    version,
    auth: state,
    logger: baileysLogger,
    browser: Browsers.windows(settings.appName),
    markOnlineOnConnect: false,
    syncFullHistory: false,
    generateHighQualityLinkPreview: false
  });

  activeSocket = sock;

  sock.ev.on('creds.update', async () => {
    try {
      await saveCreds();
    } catch (error) {
      logger.error({ err: error }, 'Gagal menyimpan pembaruan kredensial sesi.');
    }
  });

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr && !isShuttingDown) {
      logger.info('QR pairing baru tersedia. Menampilkan QR di terminal lokal.');
      renderPairingQrInTerminal(qr);
    }

    if (connection === 'open') {
      reconnectAttempts = 0;
      logger.info('Koneksi WhatsApp berhasil terhubung dan siap menerima pesan.');
    }

    if (connection === 'close') {
      if (isShuttingDown) {
        logger.info('Koneksi WhatsApp ditutup karena proses shutdown aplikasi.');
        return;
      }

      reconnectAttempts += 1;
      const decision = evaluateDisconnect(
        lastDisconnect,
        reconnectAttempts,
        DEFAULT_MAX_RECONNECT_ATTEMPTS
      );

      if (decision.isLoggedOut) {
        logger.error(
          {
            statusCode: decision.statusCode,
            reason: decision.reason,
            sessionDir: PATHS.sessions
          },
          'Sesi tidak lagi valid. Untuk pairing ulang: hapus file sesi di storage/sessions/ (kecuali .gitkeep), lalu jalankan ulang npm.cmd start.'
        );
        return;
      }

      if (!decision.shouldReconnect) {
        logger.error(
          {
            statusCode: decision.statusCode,
            reason: decision.reason,
            attempts: reconnectAttempts
          },
          'Reconnect otomatis dihentikan.'
        );
        return;
      }

      const delayMs = calculateReconnectDelay(reconnectAttempts);
      logger.warn(
        {
          statusCode: decision.statusCode,
          reason: decision.reason,
          attempt: reconnectAttempts,
          retryInMs: delayMs
        },
        `Koneksi terputus. Mencoba reconnect dalam ${Math.round(delayMs / 1000)} detik...`
      );

      reconnectTimer = setTimeout(() => {
        startWhatsAppConnection().catch((err) => {
          logger.error({ err }, 'Gagal menjalankan reconnect terjadwal.');
        });
      }, delayMs);
    }
  });

  sock.ev.on('messages.upsert', async (event) => {
    await handleMessagesUpsert(sock, event);
  });

  return sock;
}

/**
 * Menutup koneksi WhatsApp yang aktif secara bersih (graceful shutdown).
 */
export async function stopWhatsAppConnection() {
  isShuttingDown = true;

  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  if (activeSocket) {
    try {
      activeSocket.end(undefined);
    } catch (error) {
      logger.warn({ err: error }, 'Terjadi kendala kecil saat menutup socket WhatsApp.');
    } finally {
      activeSocket = null;
    }
  }
}

export function getActiveSocket() {
  return activeSocket;
}
