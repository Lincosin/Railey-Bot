import { DatabaseSync } from 'node:sqlite';
import settings from '../../config/settings.js';
import logger from '../utils/logger.js';
import { PATHS, ensureRuntimeDirectories } from '../utils/paths.js';

let dbInstance = null;

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  phone_number TEXT PRIMARY KEY,
  display_name TEXT,
  role TEXT NOT NULL DEFAULT 'user',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS usage_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_phone TEXT NOT NULL,
  command TEXT NOT NULL,
  status TEXT NOT NULL,
  file_size INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  duration_ms INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS blocked_users (
  phone_number TEXT PRIMARY KEY,
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS admins (
  phone_number TEXT PRIMARY KEY,
  added_by TEXT NOT NULL DEFAULT 'system',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

/**
 * Menginisialisasi database SQLite dan membuat tabel minimum sesuai Bagian 6 Railey.md.
 * @param {string} [dbPath=PATHS.databaseFile] Gunakan ':memory:' untuk pengujian unit
 * @returns {DatabaseSync}
 */
export function initDatabase(dbPath = PATHS.databaseFile) {
  if (dbPath !== ':memory:') {
    ensureRuntimeDirectories();
  }

  const db = new DatabaseSync(dbPath);

  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA_SQL);

  // Jika OWNER_NUMBER dikonfigurasi di .env, daftarkan sebagai superadmin
  if (settings.ownerNumber) {
    const stmtUser = db.prepare(`
      INSERT INTO users (phone_number, display_name, role, status)
      VALUES (?, 'Owner', 'superadmin', 'active')
      ON CONFLICT(phone_number) DO UPDATE SET role = 'superadmin', status = 'active'
    `);
    stmtUser.run(settings.ownerNumber);

    const stmtAdmin = db.prepare(`
      INSERT INTO admins (phone_number, added_by)
      VALUES (?, 'env_owner')
      ON CONFLICT(phone_number) DO NOTHING
    `);
    stmtAdmin.run(settings.ownerNumber);
  }

  if (dbPath === PATHS.databaseFile || !dbInstance) {
    dbInstance = db;
  }

  return db;
}

/**
 * Mengambil instance database aktif (atau menginisialisasi default jika belum ada).
 * @returns {DatabaseSync}
 */
export function getDatabase() {
  if (!dbInstance) {
    return initDatabase(PATHS.databaseFile);
  }
  return dbInstance;
}

/**
 * Menutup koneksi database SQLite aktif.
 */
export function closeDatabase() {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch (error) {
      logger.warn({ err: error }, 'Terjadi kendala saat menutup database SQLite.');
    } finally {
      dbInstance = null;
    }
  }
}
