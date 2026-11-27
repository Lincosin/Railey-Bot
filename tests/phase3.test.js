import test from 'node:test';
import assert from 'node:assert/strict';
import { getMainMenuText } from '../src/commands/menu.js';
import { routeCommand } from '../src/core/commandRouter.js';
import { initDatabase } from '../src/database/database.js';
import { getBotSetting, setBotSetting } from '../src/database/repositories/settingsRepository.js';
import { getUsageStats } from '../src/database/repositories/usageLogRepository.js';
import { normalizePhoneNumber } from '../src/database/repositories/userRepository.js';
import { checkRateLimit, resetRateLimits } from '../src/middleware/rateLimit.js';

const OWNER_JID = '6281111111111@s.whatsapp.net';
const ADMIN_JID = '6282222222222:5@s.whatsapp.net';
const USER_JID = '6283333333333@s.whatsapp.net';
const SPAM_JID = '6284444444444@s.whatsapp.net';

test('normalizePhoneNumber membersihkan JID multi-perangkat dengan akurat', () => {
  assert.equal(normalizePhoneNumber('6281234567890:14@s.whatsapp.net'), '6281234567890');
  assert.equal(normalizePhoneNumber('6281234567890@s.whatsapp.net'), '6281234567890');
  assert.equal(normalizePhoneNumber('+62 812-3456-7890'), '6281234567890');
});

test('Menu utama dan pilihan menu 1-9 berjalan sesuai spesifikasi Bagian 8 Railey.md', async () => {
  const db = initDatabase(':memory:');
  resetRateLimits();

  const menuRes = await routeCommand({
    text: '!menu',
    senderJid: USER_JID,
    pushName: 'Budi',
    ownerNumber: '6281111111111',
    db
  });

  assert.equal(menuRes.handled, true);
  assert.equal(menuRes.status, 'success');
  assert.equal(menuRes.reply, getMainMenuText());
  assert.ok(menuRes.reply.includes('🤖 Railey'));
  assert.ok(menuRes.reply.includes('1. Sticker Maker'));
  assert.ok(menuRes.reply.includes('9. Bantuan'));

  const option1Res = await routeCommand({
    text: '1',
    senderJid: USER_JID,
    pushName: 'Budi',
    ownerNumber: '6281111111111',
    db
  });
  assert.equal(option1Res.handled, true);
  assert.ok(option1Res.reply.includes('1. Sticker Maker'));

  db.close();
});

test('Access control superadmin, admin, user, dan pemblokiran bekerja sesuai role', async () => {
  const db = initDatabase(':memory:');
  resetRateLimits();
  const ownerNumber = '6281111111111';

  // 1. User biasa ditolak saat menjalankan !stats atau !addadmin
  const userStatsTry = await routeCommand({
    text: '!stats',
    senderJid: USER_JID,
    ownerNumber,
    db
  });
  assert.equal(userStatsTry.status, 'forbidden');

  // 2. Superadmin menambahkan ADMIN_JID sebagai admin
  const addAdminRes = await routeCommand({
    text: '!addadmin 6282222222222',
    senderJid: OWNER_JID,
    ownerNumber,
    db
  });
  assert.equal(addAdminRes.status, 'success');
  assert.ok(addAdminRes.reply.includes('berhasil ditambahkan sebagai Admin'));

  // 3. Admin yang baru ditambahkan sekarang bisa mengakses !stats, tetapi tidak bisa !addadmin
  const adminStatsRes = await routeCommand({
    text: '!stats',
    senderJid: ADMIN_JID,
    ownerNumber,
    db
  });
  assert.equal(adminStatsRes.status, 'success');
  assert.ok(adminStatsRes.reply.includes('Statistik Bot Railey'));

  const adminPromoteTry = await routeCommand({
    text: '!addadmin 6283333333333',
    senderJid: ADMIN_JID,
    ownerNumber,
    db
  });
  assert.equal(adminPromoteTry.status, 'forbidden');

  // 4. Admin memblokir USER_JID
  const blockRes = await routeCommand({
    text: '!block 6283333333333 Spamming bot',
    senderJid: ADMIN_JID,
    ownerNumber,
    db
  });
  assert.equal(blockRes.status, 'success');

  // 5. User yang diblokir ditolak saat mengirim perintah
  const blockedUserTry = await routeCommand({
    text: '!menu',
    senderJid: USER_JID,
    ownerNumber,
    db
  });
  assert.equal(blockedUserTry.status, 'blocked');
  assert.ok(blockedUserTry.reply.includes('dibatasi'));

  // 6. Admin membuka blokir USER_JID
  const unblockRes = await routeCommand({
    text: '!unblock 6283333333333',
    senderJid: ADMIN_JID,
    ownerNumber,
    db
  });
  assert.equal(unblockRes.status, 'success');

  const unblockedUserTry = await routeCommand({
    text: '!ping',
    senderJid: USER_JID,
    ownerNumber,
    db
  });
  assert.equal(unblockedUserTry.status, 'success');
  assert.equal(unblockedUserTry.reply, 'Bot aktif');

  // 7. Pastikan usage_logs dan settings repository berfungsi
  const stats = getUsageStats(db);
  assert.ok(stats.totalCommands >= 7);
  assert.equal(stats.blockedCount, 0);

  setBotSetting('maintenance_mode', 'false', db);
  assert.equal(getBotSetting('maintenance_mode', null, db), 'false');

  db.close();
});

test('Rate limit membatasi spam command per user', () => {
  resetRateLimits();
  const now = 100000;

  for (let i = 0; i < 3; i += 1) {
    const res = checkRateLimit(SPAM_JID, { windowMs: 10000, maxRequests: 3, now: now + i * 100 });
    assert.equal(res.allowed, true);
  }

  const blockedRes = checkRateLimit(SPAM_JID, { windowMs: 10000, maxRequests: 3, now: now + 500 });
  assert.equal(blockedRes.allowed, false);
  assert.ok(blockedRes.retryAfterSeconds >= 1);

  resetRateLimits();
});
