import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import settings from '../../config/settings.js';
import { ResourceLimitError, ValidationError } from './errors.js';
import logger from './logger.js';
import { PATHS, ensureRuntimeDirectories, resolveSafePath } from './paths.js';

/**
 * Membuat path file sementara dengan nama internal acak di dalam `storage/temp/`.
 * Tidak pernah mempercayai nama file dari pengguna (Bagian 7 Railey.md).
 *
 * @param {string} [extension='tmp'] Ekstensi tanpa titik (contoh: 'webp', 'png', 'mp4')
 * @returns {string}
 */
export function generateTempFilePath(extension = 'tmp') {
  ensureRuntimeDirectories();
  const cleanExt = String(extension || 'tmp')
    .replace(/^\.+/, '')
    .toLowerCase();

  if (!/^[a-z0-9]{1,10}$/.test(cleanExt)) {
    throw new ValidationError('Ekstensi file sementara tidak valid.');
  }

  const randomName = `job-${Date.now()}-${crypto.randomUUID()}.${cleanExt}`;
  return resolveSafePath(PATHS.temp, randomName);
}

/**
 * Menghitung total ukuran seluruh file sementara di `storage/temp/` dalam satuan byte.
 * @returns {Promise<number>}
 */
export async function getTempDirectoryUsageBytes() {
  ensureRuntimeDirectories();
  const entries = await fsp.readdir(PATHS.temp, { withFileTypes: true });
  let totalBytes = 0;

  for (const entry of entries) {
    if (!entry.isFile() || entry.name === '.gitkeep') {
      continue;
    }
    try {
      const stat = await fsp.stat(path.join(PATHS.temp, entry.name));
      totalBytes += stat.size;
    } catch {
      // Abaikan jika file baru saja dihapus oleh proses lain
    }
  }

  return totalBytes;
}

/**
 * Memastikan ukuran file masuk dan kapasitas folder temporary memenuhi batas RAM/Disk (Bagian 5 Railey.md).
 * @param {number} [incomingBytes=0]
 * @param {object} [options]
 * @param {number} [options.maxFileSizeBytes=settings.limits.maxFileSizeBytes]
 * @param {number} [options.tempStorageLimitBytes=settings.limits.tempStorageLimitBytes]
 */
export async function assertCanAcceptFile(
  incomingBytes = 0,
  {
    maxFileSizeBytes = settings.limits.maxFileSizeBytes,
    tempStorageLimitBytes = settings.limits.tempStorageLimitBytes
  } = {}
) {
  if (typeof incomingBytes !== 'number' || Number.isNaN(incomingBytes) || incomingBytes < 0) {
    throw new ValidationError('Ukuran file tidak valid.');
  }

  if (incomingBytes > maxFileSizeBytes) {
    const maxMb = Math.round(maxFileSizeBytes / (1024 * 1024));
    throw new ValidationError(
      `Ukuran file melebihi batas maksimum (${maxMb} MB). Silakan kirim file yang lebih kecil.`
    );
  }

  const currentUsage = await getTempDirectoryUsageBytes();
  if (currentUsage + incomingBytes > tempStorageLimitBytes) {
    throw new ResourceLimitError(
      'Penyimpanan sementara sedang penuh. Silakan tunggu beberapa saat lalu coba kembali.'
    );
  }

  return true;
}

/**
 * Menghapus satu file di dalam `storage/temp/` secara aman.
 * Menolak penghapusan di luar `storage/temp/` dan tidak pernah menyentuh `storage/sessions/`.
 *
 * @param {string} targetFilePath
 * @returns {Promise<boolean>}
 */
export async function safeUnlinkTempFile(targetFilePath) {
  if (!targetFilePath || typeof targetFilePath !== 'string') {
    return false;
  }

  const resolvedTempDir = path.resolve(PATHS.temp);
  const resolvedTarget = path.resolve(targetFilePath);
  const relative = path.relative(resolvedTempDir, resolvedTarget);

  if (
    relative.startsWith('..') ||
    path.isAbsolute(relative) ||
    path.basename(resolvedTarget) === '.gitkeep'
  ) {
    logger.warn({ targetFilePath }, 'Percobaan menghapus file di luar storage/temp ditolak.');
    return false;
  }

  try {
    await fsp.unlink(resolvedTarget);
    return true;
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      logger.warn({ err: error, targetFilePath }, 'Gagal menghapus file temporary.');
    }
    return false;
  }
}

/**
 * Menjalankan fungsi async dengan daftar file temporary yang otomatis dihapus pada blok `finally`.
 * @template T
 * @param {string[]} extensions Daftar ekstensi file temp yang dibutuhkan (contoh: ['png', 'webp'])
 * @param {(tempPaths: string[]) => Promise<T>} taskFn
 * @returns {Promise<T>}
 */
export async function withTempFiles(extensions, taskFn) {
  const tempPaths = extensions.map((ext) => generateTempFilePath(ext));
  try {
    return await taskFn(tempPaths);
  } finally {
    await Promise.allSettled(tempPaths.map((filePath) => safeUnlinkTempFile(filePath)));
  }
}

/**
 * Membersihkan file temporary yang sudah melewati batas usia (`TEMP_FILE_TTL_MINUTES`).
 * Hanya memeriksa `storage/temp/` dan tidak pernah menyentuh `storage/sessions/`.
 *
 * @param {object} [options]
 * @param {number} [options.ttlMinutes=settings.limits.tempFileTtlMinutes]
 * @param {number} [options.now=Date.now()]
 * @returns {Promise<{deletedCount: number, freedBytes: number}>}
 */
export async function cleanupExpiredTempFiles({
  ttlMinutes = settings.limits.tempFileTtlMinutes,
  now = Date.now()
} = {}) {
  ensureRuntimeDirectories();
  const ttlMs = Math.max(1, ttlMinutes) * 60 * 1000;
  const entries = await fsp.readdir(PATHS.temp, { withFileTypes: true });

  let deletedCount = 0;
  let freedBytes = 0;

  for (const entry of entries) {
    if (!entry.isFile() || entry.name === '.gitkeep') {
      continue;
    }

    const fullPath = path.join(PATHS.temp, entry.name);
    try {
      const stat = await fsp.stat(fullPath);
      if (now - stat.mtimeMs >= ttlMs) {
        const removed = await safeUnlinkTempFile(fullPath);
        if (removed) {
          deletedCount += 1;
          freedBytes += stat.size;
        }
      }
    } catch {
      // Abaikan jika file sudah terhapus
    }
  }

  if (deletedCount > 0) {
    logger.info({ deletedCount, freedBytes }, 'Pembersihan file temporary kedaluwarsa selesai.');
  }

  return { deletedCount, freedBytes };
}

/**
 * Antrean pekerjaan media untuk membatasi proses berat paralel pada RAM 8 GB.
 */
export class MediaJobQueue {
  /**
   * @param {object} [options]
   * @param {number} [options.maxConcurrent=settings.limits.maxConcurrentMediaJobs]
   * @param {number} [options.maxQueueSize=settings.limits.maxQueueSize]
   */
  constructor({
    maxConcurrent = settings.limits.maxConcurrentMediaJobs,
    maxQueueSize = settings.limits.maxQueueSize
  } = {}) {
    this.maxConcurrent = Math.max(1, maxConcurrent);
    this.maxQueueSize = Math.max(1, maxQueueSize);
    this.activeCount = 0;
    this.queue = [];
  }

  get stats() {
    return {
      activeCount: this.activeCount,
      waitingCount: this.queue.length,
      maxConcurrent: this.maxConcurrent,
      maxQueueSize: this.maxQueueSize
    };
  }

  /**
   * Memasukkan pekerjaan media ke dalam antrean.
   * @template T
   * @param {() => Promise<T>} jobFn
   * @returns {Promise<T>}
   */
  enqueue(jobFn) {
    if (this.queue.length >= this.maxQueueSize) {
      throw new ResourceLimitError(
        `Antrean pemrosesan media sedang penuh (maksimum ${this.maxQueueSize} antrean). Silakan coba beberapa saat lagi.`
      );
    }

    return new Promise((resolve, reject) => {
      this.queue.push({ jobFn, resolve, reject });
      this._processNext();
    });
  }

  async _processNext() {
    if (this.activeCount >= this.maxConcurrent || this.queue.length === 0) {
      return;
    }

    const nextItem = this.queue.shift();
    if (!nextItem) {
      return;
    }

    this.activeCount += 1;
    try {
      const result = await nextItem.jobFn();
      nextItem.resolve(result);
    } catch (error) {
      nextItem.reject(error);
    } finally {
      this.activeCount -= 1;
      this._processNext();
    }
  }
}

export const mediaQueue = new MediaJobQueue();
