import { getDatabase } from '../database.js';

/**
 * Mengambil nilai pengaturan dari tabel `settings`.
 * @param {string} key
 * @param {string | null} [defaultValue=null]
 * @param {object} [db=getDatabase()]
 * @returns {string | null}
 */
export function getBotSetting(key, defaultValue = null, db = getDatabase()) {
  const stmt = db.prepare('SELECT value FROM settings WHERE key = ?');
  const row = stmt.get(key);
  return row ? row.value : defaultValue;
}

/**
 * Menyimpan atau memperbarui nilai pengaturan di tabel `settings`.
 * @param {string} key
 * @param {string} value
 * @param {object} [db=getDatabase()]
 */
export function setBotSetting(key, value, db = getDatabase()) {
  const stmt = db.prepare(`
    INSERT INTO settings (key, value, updated_at)
    VALUES (?, ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET
      value = excluded.value,
      updated_at = datetime('now')
  `);
  stmt.run(String(key), String(value));
}
