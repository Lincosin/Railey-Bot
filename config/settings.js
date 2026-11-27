import dotenv from 'dotenv';
import { ConfigurationError } from '../src/utils/errors.js';

dotenv.config({ quiet: true });

/**
 * Membaca environment variable bertipe integer positif dengan nilai default aman.
 * @param {string} key
 * @param {number} defaultValue
 * @param {object} [options]
 * @param {number} [options.min=1]
 * @param {number} [options.max=Number.MAX_SAFE_INTEGER]
 * @returns {number}
 */
function parsePositiveInt(key, defaultValue, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) {
  const raw = process.env[key];
  if (raw === undefined || raw.trim() === '') {
    return defaultValue;
  }

  const parsed = Number.parseInt(raw, 10);
  if (Number.isNaN(parsed) || parsed < min || parsed > max) {
    throw new ConfigurationError(
      `Konfigurasi ${key} tidak valid ("${raw}"). Harus berupa bilangan bulat antara ${min} dan ${max}.`
    );
  }
  return parsed;
}

const settings = Object.freeze({
  appName: (process.env.APP_NAME || 'Railey').trim(),
  nodeEnv: (process.env.NODE_ENV || 'development').trim(),
  logLevel: (process.env.LOG_LEVEL || 'info').trim().toLowerCase(),
  ownerNumber: (process.env.OWNER_NUMBER || '').replace(/\D/g, ''),

  // Batas resource untuk komputer dengan RAM 8 GB (Bagian 5 Railey.md)
  limits: Object.freeze({
    maxFileSizeMb: parsePositiveInt('MAX_FILE_SIZE_MB', 30, { min: 1, max: 100 }),
    maxFileSizeBytes: parsePositiveInt('MAX_FILE_SIZE_MB', 30, { min: 1, max: 100 }) * 1024 * 1024,
    maxConcurrentMediaJobs: parsePositiveInt('MAX_CONCURRENT_MEDIA_JOBS', 1, { min: 1, max: 4 }),
    tempStorageLimitMb: parsePositiveInt('TEMP_STORAGE_LIMIT_MB', 2048, { min: 64, max: 10240 }),
    tempStorageLimitBytes:
      parsePositiveInt('TEMP_STORAGE_LIMIT_MB', 2048, { min: 64, max: 10240 }) * 1024 * 1024,
    tempFileTtlMinutes: parsePositiveInt('TEMP_FILE_TTL_MINUTES', 30, { min: 1, max: 1440 }),
    processTimeoutSeconds: parsePositiveInt('PROCESS_TIMEOUT_SECONDS', 180, { min: 10, max: 600 }),
    processTimeoutMs:
      parsePositiveInt('PROCESS_TIMEOUT_SECONDS', 180, { min: 10, max: 600 }) * 1000,
    maxQueueSize: parsePositiveInt('MAX_QUEUE_SIZE', 10, { min: 1, max: 100 }),
    rateLimitWindowMs: parsePositiveInt('RATE_LIMIT_WINDOW_MS', 10000, { min: 1000, max: 300000 }),
    rateLimitMaxRequests: parsePositiveInt('RATE_LIMIT_MAX_REQUESTS', 6, { min: 1, max: 100 })
  }),

  binaries: Object.freeze({
    ffmpegPath: (process.env.FFMPEG_PATH || 'ffmpeg').trim(),
    ffprobePath: (process.env.FFPROBE_PATH || 'ffprobe').trim()
  })
});

export function validateSettings(currentSettings = settings) {
  const validLogLevels = new Set(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']);
  if (!validLogLevels.has(currentSettings.logLevel)) {
    throw new ConfigurationError(
      `LOG_LEVEL "${currentSettings.logLevel}" tidak didukung. Gunakan salah satu dari: ${Array.from(validLogLevels).join(', ')}`
    );
  }
  return true;
}

export default settings;
