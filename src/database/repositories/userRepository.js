import { getDatabase } from '../database.js';

/**
 * Menormalisasi JID WhatsApp atau string nomor telepon menjadi hanya digit angka.
 * Contoh: "6281234567890:14@s.whatsapp.net" -> "6281234567890"
 * @param {string} jidOrPhone
 * @returns {string}
 */
export function normalizePhoneNumber(jidOrPhone) {
  if (typeof jidOrPhone !== 'string') {
    return '';
  }
  const beforeAt = jidOrPhone.split('@')[0] || '';
  const beforeColon = beforeAt.split(':')[0] || '';
  return beforeColon.replace(/\D/g, '');
}

/**
 * Menyimpan atau memperbarui data pengguna di tabel `users`.
 * @param {object} params
 * @param {string} params.phoneNumber
 * @param {string | null} [params.displayName=null]
 * @param {string} [params.role='user']
 * @param {string} [params.status='active']
 * @param {object} [db=getDatabase()]
 */
export function upsertUser(
  { phoneNumber, displayName = null, role = 'user', status = 'active' },
  db = getDatabase()
) {
  const cleanPhone = normalizePhoneNumber(phoneNumber);
  if (!cleanPhone) {
    return null;
  }

  const stmt = db.prepare(`
    INSERT INTO users (phone_number, display_name, role, status)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(phone_number) DO UPDATE SET
      display_name = COALESCE(excluded.display_name, users.display_name),
      role = excluded.role,
      status = excluded.status
  `);
  stmt.run(cleanPhone, displayName, role, status);

  return getUserByPhone(cleanPhone, db);
}

/**
 * Mengambil data user berdasarkan nomor telepon.
 * @param {string} phoneNumber
 * @param {object} [db=getDatabase()]
 * @returns {object | null}
 */
export function getUserByPhone(phoneNumber, db = getDatabase()) {
  const cleanPhone = normalizePhoneNumber(phoneNumber);
  if (!cleanPhone) {
    return null;
  }

  const stmt = db.prepare('SELECT * FROM users WHERE phone_number = ?');
  return stmt.get(cleanPhone) || null;
}

/**
 * Memeriksa apakah nomor terdaftar di tabel `admins`.
 * @param {string} phoneNumber
 * @param {object} [db=getDatabase()]
 * @returns {boolean}
 */
export function isAdmin(phoneNumber, db = getDatabase()) {
  const cleanPhone = normalizePhoneNumber(phoneNumber);
  if (!cleanPhone) {
    return false;
  }

  const stmt = db.prepare('SELECT 1 FROM admins WHERE phone_number = ?');
  return Boolean(stmt.get(cleanPhone));
}

/**
 * Menambahkan admin baru ke tabel `admins` dan memperbarui role di `users`.
 * @param {string} phoneNumber
 * @param {string} [addedBy='superadmin']
 * @param {object} [db=getDatabase()]
 * @returns {boolean}
 */
export function addAdmin(phoneNumber, addedBy = 'superadmin', db = getDatabase()) {
  const cleanPhone = normalizePhoneNumber(phoneNumber);
  if (!cleanPhone) {
    return false;
  }

  const stmtAdmin = db.prepare(`
    INSERT INTO admins (phone_number, added_by)
    VALUES (?, ?)
    ON CONFLICT(phone_number) DO NOTHING
  `);
  stmtAdmin.run(cleanPhone, normalizePhoneNumber(addedBy) || addedBy);

  const existing = getUserByPhone(cleanPhone, db);
  const nextRole = existing?.role === 'superadmin' ? 'superadmin' : 'admin';
  upsertUser(
    {
      phoneNumber: cleanPhone,
      displayName: existing?.display_name || null,
      role: nextRole,
      status: existing?.status || 'active'
    },
    db
  );

  return true;
}

/**
 * Menghapus admin dari tabel `admins` dan mengembalikan role menjadi `user`.
 * @param {string} phoneNumber
 * @param {object} [db=getDatabase()]
 * @returns {boolean}
 */
export function removeAdmin(phoneNumber, db = getDatabase()) {
  const cleanPhone = normalizePhoneNumber(phoneNumber);
  if (!cleanPhone) {
    return false;
  }

  const stmtDel = db.prepare('DELETE FROM admins WHERE phone_number = ?');
  const res = stmtDel.run(cleanPhone);

  const existing = getUserByPhone(cleanPhone, db);
  if (existing && existing.role !== 'superadmin') {
    upsertUser(
      {
        phoneNumber: cleanPhone,
        displayName: existing.display_name,
        role: 'user',
        status: existing.status
      },
      db
    );
  }

  return res.changes > 0;
}

/**
 * Mengambil daftar semua admin.
 * @param {object} [db=getDatabase()]
 * @returns {Array<{phone_number: string, added_by: string, created_at: string}>}
 */
export function listAdmins(db = getDatabase()) {
  const stmt = db.prepare('SELECT phone_number, added_by, created_at FROM admins ORDER BY created_at ASC');
  return stmt.all();
}

/**
 * Memeriksa apakah nomor berada di tabel `blocked_users`.
 * @param {string} phoneNumber
 * @param {object} [db=getDatabase()]
 * @returns {boolean}
 */
export function isUserBlocked(phoneNumber, db = getDatabase()) {
  const cleanPhone = normalizePhoneNumber(phoneNumber);
  if (!cleanPhone) {
    return false;
  }

  const stmt = db.prepare('SELECT 1 FROM blocked_users WHERE phone_number = ?');
  return Boolean(stmt.get(cleanPhone));
}

/**
 * Memblokir nomor pengguna.
 * @param {string} phoneNumber
 * @param {string} [reason='Diblokir oleh admin']
 * @param {object} [db=getDatabase()]
 * @returns {boolean}
 */
export function blockUser(phoneNumber, reason = 'Diblokir oleh admin', db = getDatabase()) {
  const cleanPhone = normalizePhoneNumber(phoneNumber);
  if (!cleanPhone) {
    return false;
  }

  const stmt = db.prepare(`
    INSERT INTO blocked_users (phone_number, reason)
    VALUES (?, ?)
    ON CONFLICT(phone_number) DO UPDATE SET reason = excluded.reason
  `);
  stmt.run(cleanPhone, reason);

  const existing = getUserByPhone(cleanPhone, db);
  upsertUser(
    {
      phoneNumber: cleanPhone,
      displayName: existing?.display_name || null,
      role: existing?.role || 'user',
      status: 'blocked'
    },
    db
  );

  return true;
}

/**
 * Membuka blokir nomor pengguna.
 * @param {string} phoneNumber
 * @param {object} [db=getDatabase()]
 * @returns {boolean}
 */
export function unblockUser(phoneNumber, db = getDatabase()) {
  const cleanPhone = normalizePhoneNumber(phoneNumber);
  if (!cleanPhone) {
    return false;
  }

  const stmt = db.prepare('DELETE FROM blocked_users WHERE phone_number = ?');
  const res = stmt.run(cleanPhone);

  const existing = getUserByPhone(cleanPhone, db);
  if (existing) {
    upsertUser(
      {
        phoneNumber: cleanPhone,
        displayName: existing.display_name,
        role: existing.role,
        status: 'active'
      },
      db
    );
  }

  return res.changes > 0;
}
