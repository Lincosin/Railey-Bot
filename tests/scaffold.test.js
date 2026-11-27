import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import settings, { validateSettings } from '../config/settings.js';
import { PATHS, ensureRuntimeDirectories, resolveSafePath } from '../src/utils/paths.js';
import { ValidationError } from '../src/utils/errors.js';
import { runHealthCheck } from '../src/index.js';

test('Konfigurasi default sesuai spesifikasi RAM 8 GB (Bagian 5 Railey.md)', () => {
  assert.equal(validateSettings(settings), true);
  assert.equal(settings.limits.maxFileSizeMb, 30);
  assert.equal(settings.limits.maxConcurrentMediaJobs, 1);
  assert.equal(settings.limits.tempStorageLimitMb, 2048);
  assert.equal(settings.limits.tempFileTtlMinutes, 30);
  assert.equal(settings.limits.processTimeoutSeconds, 180);
  assert.equal(settings.limits.maxQueueSize, 10);
});

test('Proteksi path traversal menolak akses di luar direktori target', () => {
  const safeTarget = resolveSafePath(PATHS.temp, 'sample-image.png');
  assert.equal(safeTarget, path.join(PATHS.temp, 'sample-image.png'));

  assert.throws(
    () => resolveSafePath(PATHS.temp, '../sessions/creds.json'),
    (err) => err instanceof ValidationError
  );
});

test('Health check lokal Fase 1 berjalan dan menyiapkan direktori runtime', async () => {
  const dirs = ensureRuntimeDirectories();
  assert.ok(dirs.length >= 4);

  const report = await runHealthCheck();
  assert.equal(report.appName, 'Railey');
  assert.equal(report.directoriesOk, true);
  assert.equal(typeof report.ffmpeg.available, 'boolean');
});
