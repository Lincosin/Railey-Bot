import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import sharp from 'sharp';
import { handleIncomingMessage } from '../src/core/messageHandler.js';
import { initDatabase } from '../src/database/database.js';
import { resetRateLimits } from '../src/middleware/rateLimit.js';
import { resolveFfmpegBinary, runFfmpeg } from '../src/services/ffmpegService.js';
import {
  convertStickerToImageBuffer,
  createAnimatedStickerFromBuffer,
  createStaticStickerFromBuffer,
  detectMediaSignature
} from '../src/services/stickerService.js';
import { ResourceLimitError, ValidationError } from '../src/utils/errors.js';
import {
  MediaJobQueue,
  assertCanAcceptFile,
  cleanupExpiredTempFiles,
  generateTempFilePath,
  safeUnlinkTempFile,
  withTempFiles
} from '../src/utils/fileManager.js';
import { PATHS } from '../src/utils/paths.js';

test('fileManager membuat file temporary acak, membersihkan di blok finally, dan melindungi storage/sessions', async () => {
  let capturedPath = '';
  await withTempFiles(['png'], async ([tempPng]) => {
    capturedPath = tempPng;
    fs.writeFileSync(tempPng, Buffer.from('test-data'));
    assert.equal(fs.existsSync(tempPng), true);
  });

  // Pastikan file otomatis dihapus pada blok finally
  assert.equal(fs.existsSync(capturedPath), false);

  // Pastikan safeUnlinkTempFile menolak menghapus file di dalam storage/sessions
  const fakeSessionFile = `${PATHS.sessions}\\creds.json`;
  const refused = await safeUnlinkTempFile(fakeSessionFile);
  assert.equal(refused, false);

  // Pastikan assertCanAcceptFile menolak file > 30 MB
  await assert.rejects(
    () => assertCanAcceptFile(35 * 1024 * 1024),
    (err) => err instanceof ValidationError
  );

  // Pastikan cleanupExpiredTempFiles menghapus file yang sudah kedaluwarsa
  const oldTemp = generateTempFilePath('txt');
  fs.writeFileSync(oldTemp, 'expired-content');
  const pastTime = new Date(Date.now() - 60 * 60 * 1000);
  fs.utimesSync(oldTemp, pastTime, pastTime);

  const cleanupRes = await cleanupExpiredTempFiles({ ttlMinutes: 30 });
  assert.ok(cleanupRes.deletedCount >= 1);
  assert.equal(fs.existsSync(oldTemp), false);
});

test('MediaJobQueue membatasi jumlah proses paralel dan menolak antrean yang melebihi batas', async () => {
  const queue = new MediaJobQueue({ maxConcurrent: 1, maxQueueSize: 2 });
  let active = 0;
  let maxObservedActive = 0;

  const makeJob = (delayMs, value) => () =>
    new Promise((resolve) => {
      active += 1;
      maxObservedActive = Math.max(maxObservedActive, active);
      setTimeout(() => {
        active -= 1;
        resolve(value);
      }, delayMs);
    });

  const p1 = queue.enqueue(makeJob(30, 'job1'));
  const p2 = queue.enqueue(makeJob(30, 'job2'));
  const p3 = queue.enqueue(makeJob(30, 'job3'));

  // Job ke-4 harus ditolak karena 1 sedang aktif + 2 di antrean (maxQueueSize: 2)
  assert.throws(
    () => queue.enqueue(makeJob(10, 'job4')),
    (err) => err instanceof ResourceLimitError
  );

  const results = await Promise.all([p1, p2, p3]);
  assert.deepEqual(results, ['job1', 'job2', 'job3']);
  assert.equal(maxObservedActive, 1);
});

test('Sticker Maker mengubah gambar PNG/JPG menjadi stiker statis WebP 512x512 dan kembali ke PNG (!toimg)', async () => {
  const samplePng = await sharp({
    create: {
      width: 800,
      height: 600,
      channels: 4,
      background: { r: 40, g: 120, b: 220, alpha: 1 }
    }
  })
    .png()
    .toBuffer();

  const sig = detectMediaSignature(samplePng);
  assert.equal(sig.mimeType, 'image/png');
  assert.equal(sig.category, 'image');

  const stickerResult = await createStaticStickerFromBuffer(samplePng);
  assert.equal(stickerResult.mimeType, 'image/webp');
  assert.equal(stickerResult.isAnimated, false);
  assert.ok(stickerResult.buffer.length > 0);

  const stickerMeta = await sharp(stickerResult.buffer).metadata();
  assert.equal(stickerMeta.format, 'webp');
  assert.equal(stickerMeta.width, 512);
  assert.equal(stickerMeta.height, 512);

  // Konversi balik stiker WebP menjadi gambar PNG (!toimg)
  const pngBack = await convertStickerToImageBuffer(stickerResult.buffer);
  assert.equal(pngBack.mimeType, 'image/png');
  const pngMeta = await sharp(pngBack.buffer).metadata();
  assert.equal(pngMeta.format, 'png');
  assert.equal(pngMeta.width, 512);
  assert.equal(pngMeta.height, 512);
});

test('Sticker Maker menolak file yang bukan media valid dengan pesan error yang jelas', async () => {
  const invalidBuffer = Buffer.from('Ini bukan file gambar atau video melainkan teks biasa.');
  assert.throws(
    () => detectMediaSignature(invalidBuffer),
    (err) => err instanceof ValidationError && err.message.includes('Format file tidak didukung')
  );
});

test('Alur pesan WhatsApp !sticker dan !toimg memproses media dan mengirim balasan stiker/gambar', async () => {
  const db = initDatabase(':memory:');
  resetRateLimits();

  const sampleJpg = await sharp({
    create: {
      width: 400,
      height: 400,
      channels: 3,
      background: { r: 200, g: 80, b: 80 }
    }
  })
    .jpeg()
    .toBuffer();

  const sentPayloads = [];
  const mockSocket = {
    sendMessage: async (jid, content) => {
      sentPayloads.push({ jid, content });
      return { key: { id: 'SENT-STICKER-1' } };
    }
  };

  const incomingImageMsg = {
    key: {
      remoteJid: '6281234567890@s.whatsapp.net',
      fromMe: false,
      id: 'IMG-MSG-1'
    },
    message: {
      imageMessage: {
        caption: '!sticker',
        mimetype: 'image/jpeg',
        fileLength: sampleJpg.length
      }
    }
  };

  const stickerRes = await handleIncomingMessage(mockSocket, incomingImageMsg, 'notify', {
    db,
    downloadMediaFn: async () => sampleJpg
  });

  assert.equal(stickerRes.handled, true);
  assert.equal(stickerRes.status, 'success');
  assert.equal(sentPayloads.length, 1);
  assert.ok(Buffer.isBuffer(sentPayloads[0].content.sticker));

  // Uji !toimg dengan membalas pesan stiker tadi
  const generatedStickerBuf = sentPayloads[0].content.sticker;
  const incomingToImgMsg = {
    key: {
      remoteJid: '6281234567890@s.whatsapp.net',
      fromMe: false,
      id: 'TOIMG-MSG-1'
    },
    message: {
      extendedTextMessage: {
        text: '!toimg',
        contextInfo: {
          stanzaId: 'SENT-STICKER-1',
          quotedMessage: {
            stickerMessage: {
              mimetype: 'image/webp',
              fileLength: generatedStickerBuf.length
            }
          }
        }
      }
    }
  };

  const toImgRes = await handleIncomingMessage(mockSocket, incomingToImgMsg, 'notify', {
    db,
    downloadMediaFn: async () => generatedStickerBuf
  });

  assert.equal(toImgRes.handled, true);
  assert.equal(toImgRes.status, 'success');
  assert.equal(sentPayloads.length, 2);
  assert.ok(Buffer.isBuffer(sentPayloads[1].content.image));

  db.close();
});

test('Sticker Maker mengubah GIF/video pendek menjadi stiker animasi WebP bila FFmpeg tersedia', async (t) => {
  const ffmpegBin = resolveFfmpegBinary('ffmpeg');
  let ffmpegReady = false;
  try {
    await runFfmpeg(['-version'], { binaryPath: ffmpegBin, timeoutMs: 5000 });
    ffmpegReady = true;
  } catch {
    ffmpegReady = false;
  }

  if (!ffmpegReady) {
    t.skip('FFmpeg belum selesai dipasang');
    return;
  }

  // Buat GIF 2 frame sederhana menggunakan sharp / FFmpeg di file temporary
  await withTempFiles(['gif'], async ([sampleGifPath]) => {
    await runFfmpeg([
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=blue:s=120x120:d=1',
      '-vf',
      'fps=5',
      sampleGifPath
    ]);

    const gifBuffer = fs.readFileSync(sampleGifPath);
    const animatedSticker = await createAnimatedStickerFromBuffer(gifBuffer);
    assert.equal(animatedSticker.mimeType, 'image/webp');
    assert.equal(animatedSticker.isAnimated, true);
    assert.ok(animatedSticker.buffer.length > 0);

    const meta = await sharp(animatedSticker.buffer).metadata();
    assert.equal(meta.format, 'webp');
    assert.equal(meta.width, 512);
    assert.equal(meta.height, 512);
  });
});
