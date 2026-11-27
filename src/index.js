import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import settings, { validateSettings } from '../config/settings.js';
import { startWhatsAppConnection, stopWhatsAppConnection } from './core/connection.js';
import { registerLifecycleHandlers } from './core/lifecycle.js';
import { closeDatabase, initDatabase } from './database/database.js';
import { resolveFfmpegBinary } from './services/ffmpegService.js';
import { cleanupExpiredTempFiles } from './utils/fileManager.js';
import logger from './utils/logger.js';
import { PATHS, ensureRuntimeDirectories } from './utils/paths.js';

const execFileAsync = promisify(execFile);

/**
 * Memeriksa ketersediaan binary eksternal (mis. FFmpeg) dengan execFile dan shell: false.
 * @param {string} binaryPath
 * @returns {Promise<{available: boolean, version: string | null, resolvedPath: string}>}
 */
export async function checkBinaryAvailability(binaryPath) {
  try {
    const { stdout } = await execFileAsync(binaryPath, ['-version'], {
      shell: false,
      timeout: 5000,
      windowsHide: true
    });
    const firstLine = (stdout || '').split(/\r?\n/)[0]?.trim() || 'terdeteksi';
    return { available: true, version: firstLine, resolvedPath: binaryPath };
  } catch {
    return { available: false, version: null, resolvedPath: binaryPath };
  }
}

/**
 * Menjalankan health check lokal.
 */
export async function runHealthCheck() {
  validateSettings(settings);
  const ensuredDirs = ensureRuntimeDirectories();

  const dirStatus = ensuredDirs.every((dir) => fs.existsSync(dir));
  const resolvedFfmpeg = resolveFfmpegBinary('ffmpeg');
  const ffmpegStatus = await checkBinaryAvailability(resolvedFfmpeg);

  const db = initDatabase(PATHS.databaseFile);
  const dbQuickCheck = db.prepare('SELECT 1 AS ok').get()?.ok === 1;

  // Bersihkan file temporary kedaluwarsa saat startup (Bagian 5 Railey.md)
  const tempCleanup = await cleanupExpiredTempFiles();

  const report = {
    appName: settings.appName,
    environment: settings.nodeEnv,
    nodeVersion: process.version,
    platform: `${os.platform()} ${os.arch()} (${os.release()})`,
    memory: {
      totalMb: Math.round(os.totalmem() / (1024 * 1024)),
      freeMb: Math.round(os.freemem() / (1024 * 1024))
    },
    directoriesOk: dirStatus,
    databaseOk: dbQuickCheck,
    tempCleanup,
    paths: {
      temp: PATHS.temp,
      sessions: PATHS.sessions,
      databaseFile: PATHS.databaseFile,
      logs: PATHS.logs
    },
    limits: {
      maxFileSizeMb: settings.limits.maxFileSizeMb,
      maxConcurrentMediaJobs: settings.limits.maxConcurrentMediaJobs,
      tempStorageLimitMb: settings.limits.tempStorageLimitMb,
      tempFileTtlMinutes: settings.limits.tempFileTtlMinutes,
      processTimeoutSeconds: settings.limits.processTimeoutSeconds,
      maxQueueSize: settings.limits.maxQueueSize
    },
    ffmpeg: {
      available: ffmpegStatus.available,
      version: ffmpegStatus.version,
      resolvedPath: ffmpegStatus.resolvedPath,
      note: ffmpegStatus.available
        ? 'FFmpeg siap digunakan'
        : 'FFmpeg belum terdeteksi di sistem'
    }
  };

  if (!report.directoriesOk) {
    throw new Error('Gagal menyiapkan direktori runtime wajib.');
  }

  if (!report.databaseOk) {
    throw new Error('Gagal menginisialisasi database SQLite.');
  }

  return report;
}

async function main() {
  const isHealthCheckOnly = process.argv.includes('--health');

  try {
    logger.info({ phase: 4 }, 'Memulai pemeriksaan kesehatan aplikasi...');
    const health = await runHealthCheck();

    logger.info({ health }, 'Health check lokal berhasil.');

    if (!health.ffmpeg.available) {
      logger.warn(
        { ffmpegNote: health.ffmpeg.note },
        'FFmpeg belum terdeteksi. Stiker statis tetap berfungsi, tetapi stiker animasi/video membutuhkan FFmpeg.'
      );
    }

    if (isHealthCheckOnly) {
      closeDatabase();
      logger.info('Mode --health selesai. Koneksi WhatsApp tidak dijalankan.');
      return;
    }

    // Jadwalkan pembersihan temporary files secara berkala setiap 15 menit (Bagian 5 Railey.md)
    const cleanupInterval = setInterval(() => {
      cleanupExpiredTempFiles().catch((err) => {
        logger.warn({ err }, 'Gagal menjalankan pembersihan file temporary berkala.');
      });
    }, 15 * 60 * 1000);
    cleanupInterval.unref();

    registerLifecycleHandlers({
      onShutdown: async () => {
        clearInterval(cleanupInterval);
        await stopWhatsAppConnection();
        closeDatabase();
      }
    });

    logger.info('Memulai koneksi WhatsApp (Baileys)...');
    await startWhatsAppConnection();
  } catch (error) {
    closeDatabase();
    logger.error({ err: error }, 'Gagal menjalankan aplikasi.');
    process.exitCode = 1;
  }
}

const currentFilePath = fileURLToPath(import.meta.url);
if (process.argv[1] && currentFilePath === process.argv[1]) {
  main();
}
