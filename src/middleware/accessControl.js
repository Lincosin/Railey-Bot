import settings from '../../config/settings.js';
import { getDatabase } from '../database/database.js';
import {
  isAdmin,
  isUserBlocked,
  normalizePhoneNumber,
  upsertUser
} from '../database/repositories/userRepository.js';

export const ROLES = Object.freeze({
  USER: 'user',
  ADMIN: 'admin',
  SUPERADMIN: 'superadmin'
});

const ROLE_WEIGHT = Object.freeze({
  [ROLES.USER]: 1,
  [ROLES.ADMIN]: 2,
  [ROLES.SUPERADMIN]: 3
});

/**
 * Memeriksa apakah role pengguna memenuhi minimum role yang dibutuhkan command.
 * @param {string} userRole
 * @param {string} requiredRole
 * @returns {boolean}
 */
export function hasRequiredRole(userRole, requiredRole = ROLES.USER) {
  const userWeight = ROLE_WEIGHT[userRole] || 0;
  const requiredWeight = ROLE_WEIGHT[requiredRole] || 1;
  return userWeight >= requiredWeight;
}

/**
 * Menentukan identitas, role, dan status blokir pengirim berdasarkan metadata JID pesan.
 * Tidak pernah mempercayai nomor yang diketik di dalam isi pesan (Bagian 6 Railey.md).
 *
 * @param {object} params
 * @param {string} params.senderJid JID pengirim dari metadata pesan (`msg.key.participant || msg.key.remoteJid`)
 * @param {string | null} [params.pushName=null] Nama tampilan pengirim bila tersedia
 * @param {string} [params.ownerNumber=settings.ownerNumber] Nomor pemilik bot dari konfigurasi
 * @param {object} [params.db=getDatabase()]
 * @returns {{
 *   phoneNumber: string,
 *   role: string,
 *   isBlocked: boolean,
 *   isSuperAdmin: boolean,
 *   isAdmin: boolean
 * }}
 */
export function resolveUserAccess({
  senderJid,
  pushName = null,
  ownerNumber = settings.ownerNumber,
  db = getDatabase()
}) {
  const phoneNumber = normalizePhoneNumber(senderJid);
  const normalizedOwner = normalizePhoneNumber(ownerNumber);

  let role = ROLES.USER;
  if (normalizedOwner && phoneNumber && phoneNumber === normalizedOwner) {
    role = ROLES.SUPERADMIN;
  } else if (phoneNumber && isAdmin(phoneNumber, db)) {
    role = ROLES.ADMIN;
  }

  // Superadmin tidak dapat diblokir
  const blocked = role === ROLES.SUPERADMIN ? false : isUserBlocked(phoneNumber, db);

  if (phoneNumber) {
    upsertUser(
      {
        phoneNumber,
        displayName: pushName,
        role,
        status: blocked ? 'blocked' : 'active'
      },
      db
    );
  }

  return {
    phoneNumber,
    role,
    isBlocked: blocked,
    isSuperAdmin: role === ROLES.SUPERADMIN,
    isAdmin: role === ROLES.ADMIN || role === ROLES.SUPERADMIN
  };
}
