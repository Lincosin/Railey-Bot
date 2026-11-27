import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ValidationError } from './errors.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ROOT_DIR = path.resolve(__dirname, '..', '..');

export const PATHS = Object.freeze({
  root: ROOT_DIR,
  src: path.join(ROOT_DIR, 'src'),
  config: path.join(ROOT_DIR, 'config'),
  storage: path.join(ROOT_DIR, 'storage'),
  temp: path.join(ROOT_DIR, 'storage', 'temp'),
  sessions: path.join(ROOT_DIR, 'storage', 'sessions'),
  databaseFile: path.join(ROOT_DIR, 'storage', 'railey.db'),
  logs: path.join(ROOT_DIR, 'logs'),
  tests: path.join(ROOT_DIR, 'tests')
});

/**
 * Memastikan seluruh folder runtime penting tersedia tanpa menghapus isi yang ada.
 */
export function ensureRuntimeDirectories() {
  const requiredDirs = [PATHS.storage, PATHS.temp, PATHS.sessions, PATHS.logs];
  for (const dirPath of requiredDirs) {
    if (!fs.existsSync(dirPath)) {
      fs.mkdirSync(dirPath, { recursive: true });
    }
  }
  return requiredDirs;
}

/**
 * Menggabungkan path di dalam baseDir secara aman dan mencegah path traversal.
 * @param {string} baseDir
 * @param {string} unsafeRelativePath
 * @returns {string}
 */
export function resolveSafePath(baseDir, unsafeRelativePath) {
  if (typeof unsafeRelativePath !== 'string' || unsafeRelativePath.trim() === '') {
    throw new ValidationError('Nama atau path file tidak boleh kosong.');
  }

  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, unsafeRelativePath);
  const relative = path.relative(resolvedBase, resolvedTarget);

  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new ValidationError('Akses path di luar direktori yang diizinkan ditolak.');
  }

  return resolvedTarget;
}
