import os from 'node:os';
import { getDatabase } from '../database/database.js';
import { getUsageStats } from '../database/repositories/usageLogRepository.js';
import {
  addAdmin,
  blockUser,
  getUserByPhone,
  listAdmins,
  removeAdmin,
  unblockUser
} from '../database/repositories/userRepository.js';
import { ROLES } from '../middleware/accessControl.js';
import { validateTargetPhoneArg } from '../middleware/validation.js';

/**
 * Menampilkan statistik penggunaan bot untuk Admin / Superadmin.
 * @param {object} [db=getDatabase()]
 * @returns {string}
 */
export function handleStatsCommand(db = getDatabase()) {
  const stats = getUsageStats(db);
  const freeRamMb = Math.round(os.freemem() / (1024 * 1024));
  const totalRamMb = Math.round(os.totalmem() / (1024 * 1024));

  return [
    '📊 *Statistik Bot Railey*',
    '',
    `- Total Pengguna: ${stats.totalUsers}`,
    `- Total Admin: ${stats.adminCount}`,
    `- Pengguna Diblokir: ${stats.blockedCount}`,
    `- Total Perintah: ${stats.totalCommands} (Berhasil: ${stats.successCommands}, Gagal/Ditolak: ${stats.failedCommands})`,
    `- Memori Sistem: ${freeRamMb} MB kosong dari ${totalRamMb} MB`
  ].join('\n');
}

/**
 * Menampilkan daftar admin terdaftar.
 * @param {object} [db=getDatabase()]
 * @returns {string}
 */
export function handleListAdminCommand(db = getDatabase()) {
  const admins = listAdmins(db);
  if (admins.length === 0) {
    return 'Belum ada admin yang terdaftar.';
  }

  const lines = admins.map((a, idx) => `${idx + 1}. ${a.phone_number} (oleh: ${a.added_by})`);
  return ['🛡️ *Daftar Admin Railey*', '', ...lines].join('\n');
}

/**
 * Memblokir pengguna (hanya Admin / Superadmin).
 * Admin tidak boleh memblokir Superadmin atau sesama Admin.
 * @param {object} params
 * @param {string[]} params.args
 * @param {object} params.callerAccess
 * @param {object} [params.db=getDatabase()]
 * @returns {string}
 */
export function handleBlockUserCommand({ args, callerAccess, db = getDatabase() }) {
  if (!args || args.length === 0) {
    return 'Format perintah: `!block <nomor> [alasan]`\nContoh: `!block 6281234567890 Spam perintah`';
  }

  const targetPhone = validateTargetPhoneArg(args[0]);
  const reason = args.slice(1).join(' ').trim() || 'Diblokir oleh admin';

  if (targetPhone === callerAccess.phoneNumber) {
    return 'Anda tidak dapat memblokir nomor Anda sendiri.';
  }

  const targetUser = getUserByPhone(targetPhone, db);
  if (targetUser?.role === ROLES.SUPERADMIN) {
    return 'Tidak dapat memblokir Superadmin.';
  }

  if (targetUser?.role === ROLES.ADMIN && !callerAccess.isSuperAdmin) {
    return 'Hanya Superadmin yang dapat memblokir seorang Admin.';
  }

  blockUser(targetPhone, reason, db);
  return `Pengguna ${targetPhone} telah diblokir.\nAlasan: ${reason}`;
}

/**
 * Membuka blokir pengguna (hanya Admin / Superadmin).
 * @param {object} params
 * @param {string[]} params.args
 * @param {object} [params.db=getDatabase()]
 * @returns {string}
 */
export function handleUnblockUserCommand({ args, db = getDatabase() }) {
  if (!args || args.length === 0) {
    return 'Format perintah: `!unblock <nomor>`\nContoh: `!unblock 6281234567890`';
  }

  const targetPhone = validateTargetPhoneArg(args[0]);
  const removed = unblockUser(targetPhone, db);
  if (!removed) {
    return `Nomor ${targetPhone} tidak berada dalam daftar blokir.`;
  }

  return `Blokir untuk nomor ${targetPhone} telah dibuka.`;
}

/**
 * Menambahkan admin baru (hanya Superadmin).
 * @param {object} params
 * @param {string[]} params.args
 * @param {object} params.callerAccess
 * @param {object} [params.db=getDatabase()]
 * @returns {string}
 */
export function handleAddAdminCommand({ args, callerAccess, db = getDatabase() }) {
  if (!args || args.length === 0) {
    return 'Format perintah: `!addadmin <nomor>`\nContoh: `!addadmin 6281234567890`';
  }

  const targetPhone = validateTargetPhoneArg(args[0]);
  addAdmin(targetPhone, callerAccess.phoneNumber, db);
  return `Nomor ${targetPhone} berhasil ditambahkan sebagai Admin.`;
}

/**
 * Menghapus admin (hanya Superadmin).
 * @param {object} params
 * @param {string[]} params.args
 * @param {object} params.callerAccess
 * @param {object} [params.db=getDatabase()]
 * @returns {string}
 */
export function handleRemoveAdminCommand({ args, callerAccess, db = getDatabase() }) {
  if (!args || args.length === 0) {
    return 'Format perintah: `!removeadmin <nomor>`\nContoh: `!removeadmin 6281234567890`';
  }

  const targetPhone = validateTargetPhoneArg(args[0]);
  if (targetPhone === callerAccess.phoneNumber) {
    return 'Superadmin tidak dapat menghapus dirinya sendiri.';
  }

  const removed = removeAdmin(targetPhone, db);
  if (!removed) {
    return `Nomor ${targetPhone} tidak ditemukan di daftar Admin.`;
  }

  return `Nomor ${targetPhone} telah dihapus dari daftar Admin.`;
}
