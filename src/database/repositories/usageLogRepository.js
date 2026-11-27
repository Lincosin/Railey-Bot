import { getDatabase } from '../database.js';
import { normalizePhoneNumber } from './userRepository.js';

/**
 * Mencatat aktivitas penggunaan command ke tabel `usage_logs` tanpa menyimpan isi pesan/file.
 * @param {object} params
 * @param {string} params.userPhone
 * @param {string} params.command
 * @param {string} [params.status='success']
 * @param {number} [params.fileSize=0]
 * @param {number} [params.durationMs=0]
 * @param {object} [db=getDatabase()]
 */
export function logUsage(
  { userPhone, command, status = 'success', fileSize = 0, durationMs = 0 },
  db = getDatabase()
) {
  const cleanPhone = normalizePhoneNumber(userPhone) || 'unknown';
  const stmt = db.prepare(`
    INSERT INTO usage_logs (user_phone, command, status, file_size, duration_ms)
    VALUES (?, ?, ?, ?, ?)
  `);
  stmt.run(cleanPhone, command, status, Math.max(0, Number(fileSize) || 0), Math.max(0, Math.round(Number(durationMs) || 0)));
}

/**
 * Mengambil ringkasan statistik penggunaan bot untuk command admin `!stats`.
 * @param {object} [db=getDatabase()]
 * @returns {{
 *   totalUsers: number,
 *   totalCommands: number,
 *   successCommands: number,
 *   failedCommands: number,
 *   blockedCount: number,
 *   adminCount: number
 * }}
 */
export function getUsageStats(db = getDatabase()) {
  const totalUsers = db.prepare('SELECT COUNT(*) AS count FROM users').get()?.count ?? 0;
  const totalCommands = db.prepare('SELECT COUNT(*) AS count FROM usage_logs').get()?.count ?? 0;
  const successCommands =
    db.prepare("SELECT COUNT(*) AS count FROM usage_logs WHERE status = 'success'").get()?.count ?? 0;
  const failedCommands =
    db.prepare("SELECT COUNT(*) AS count FROM usage_logs WHERE status != 'success'").get()?.count ?? 0;
  const blockedCount = db.prepare('SELECT COUNT(*) AS count FROM blocked_users').get()?.count ?? 0;
  const adminCount = db.prepare('SELECT COUNT(*) AS count FROM admins').get()?.count ?? 0;

  return {
    totalUsers: Number(totalUsers),
    totalCommands: Number(totalCommands),
    successCommands: Number(successCommands),
    failedCommands: Number(failedCommands),
    blockedCount: Number(blockedCount),
    adminCount: Number(adminCount)
  };
}
