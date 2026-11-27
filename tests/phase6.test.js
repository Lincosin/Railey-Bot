import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import sharp from 'sharp';
import {
  evaluateSafeMathExpression,
  generateQrCodeBuffer,
  generateSecurePassword
} from '../src/commands/tools.js';
import { routeCommand } from '../src/core/commandRouter.js';
import { calculateReconnectDelay, evaluateDisconnect } from '../src/core/connection.js';
import { initDatabase } from '../src/database/database.js';
import { getUsageStats } from '../src/database/repositories/usageLogRepository.js';
import { resetRateLimits } from '../src/middleware/rateLimit.js';
import { ValidationError } from '../src/utils/errors.js';
import {
  MediaJobQueue,
  cleanupExpiredTempFiles,
  generateTempFilePath
} from '../src/utils/fileManager.js';
import { PATHS } from '../src/utils/paths.js';

test('Fase 6: Tools tambahan (QR Code, Kalkulator aman, Password Generator) bekerja dan menolak input tidak valid', async () => {
  // 1. Kalkulator aman
  assert.equal(evaluateSafeMathExpression('(25 + 15) * 3 - 10 / 2'), 115);
  assert.equal(evaluateSafeMathExpression('2 ^ 8'), 256);
  assert.equal(evaluateSafeMathExpression('-10 + 4.5'), -5.5);

  assert.throws(
    () => evaluateSafeMathExpression('10 / 0'),
    (err) => err instanceof ValidationError && err.message.includes('nol')
  );
  assert.throws(
    () => evaluateSafeMathExpression('process.exit(1)'),
    (err) => err instanceof ValidationError && err.message.includes('karakter tidak valid')
  );

  // 2. Generator password acak
  const pwd = generateSecurePassword(20);
  assert.equal(pwd.length, 20);
  assert.throws(
    () => generateSecurePassword(4),
    (err) => err instanceof ValidationError && err.message.includes('8 hingga 64')
  );

  // 3. QR Code generator
  const qrBuf = await generateQrCodeBuffer('https://example.com/railey');
  const qrMeta = await sharp(qrBuf).metadata();
  assert.equal(qrMeta.format, 'png');
  assert.equal(qrMeta.width, 512);
});

test('Fase 6: Uji beban ringan (multiple users & antrean pekerjaan media berurutan)', async () => {
  const db = initDatabase(':memory:');
  resetRateLimits();

  // Simulasikan 10 request bersamaan dari beberapa user ke commandRouter
  const requests = Array.from({ length: 10 }, (_, idx) => {
    const userJid = `62899000000${idx}@s.whatsapp.net`;
    const cmdText = idx % 2 === 0 ? `!calc ${idx + 1} * 10` : `!passgen 12`;
    return routeCommand({
      text: cmdText,
      senderJid: userJid,
      pushName: `User-${idx}`,
      db
    });
  });

  const responses = await Promise.all(requests);
  for (const res of responses) {
    assert.equal(res.handled, true);
    assert.equal(res.status, 'success');
  }

  // Simulasikan beban antrean MediaJobQueue (maxConcurrent: 1, 5 pekerjaan beruntun)
  const queue = new MediaJobQueue({ maxConcurrent: 1, maxQueueSize: 10 });
  const executionOrder = [];
  const jobs = [1, 2, 3, 4, 5].map((id) =>
    queue.enqueue(async () => {
      executionOrder.push(`start-${id}`);
      await new Promise((r) => setTimeout(r, 10));
      executionOrder.push(`end-${id}`);
      return id;
    })
  );

  const jobResults = await Promise.all(jobs);
  assert.deepEqual(jobResults, [1, 2, 3, 4, 5]);
  // Pastikan tidak ada pekerjaan yang tumpang tindih (start-1, end-1, start-2, end-2, dst.)
  assert.deepEqual(executionOrder, [
    'start-1',
    'end-1',
    'start-2',
    'end-2',
    'start-3',
    'end-3',
    'start-4',
    'end-4',
    'start-5',
    'end-5'
  ]);

  const stats = getUsageStats(db);
  assert.equal(stats.totalUsers, 10);
  assert.equal(stats.totalCommands, 10);
  assert.equal(stats.successCommands, 10);

  db.close();
});

test('Fase 6: Uji pembersihan temporary files menjaga file aktif dan melindungi storage/sessions', async () => {
  const expiredFile = generateTempFilePath('tmp');
  const activeFile = generateTempFilePath('tmp');

  fs.writeFileSync(expiredFile, 'old-temp-data');
  fs.writeFileSync(activeFile, 'fresh-temp-data');

  // Ubah mtime expiredFile menjadi 45 menit yang lalu
  const fortyFiveMinsAgo = new Date(Date.now() - 45 * 60 * 1000);
  fs.utimesSync(expiredFile, fortyFiveMinsAgo, fortyFiveMinsAgo);

  const cleanup = await cleanupExpiredTempFiles({ ttlMinutes: 30 });
  assert.ok(cleanup.deletedCount >= 1);
  assert.equal(fs.existsSync(expiredFile), false);
  assert.equal(fs.existsSync(activeFile), true);

  // Bersihkan activeFile setelah verifikasi
  fs.unlinkSync(activeFile);

  // Pastikan folder storage/sessions tetap utuh
  assert.equal(fs.existsSync(PATHS.sessions), true);
  assert.equal(fs.existsSync(`${PATHS.sessions}\\.gitkeep`), true);
});

test('Fase 6: Uji simulasi restart koneksi dan pemulihan state database', async () => {
  // Simulasi putus koneksi berturut-turut dan pemulihan backoff
  const attempt1 = evaluateDisconnect({ error: { output: { statusCode: 408 } } }, 1, 10);
  const attempt2 = evaluateDisconnect({ error: { output: { statusCode: 428 } } }, 2, 10);
  assert.equal(attempt1.shouldReconnect, true);
  assert.equal(attempt2.shouldReconnect, true);
  assert.ok(calculateReconnectDelay(2) > calculateReconnectDelay(1));
});
