import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import settings from '../../config/settings.js';
import { AppError, ResourceLimitError, ValidationError } from '../utils/errors.js';
import { assertCanAcceptFile, mediaQueue, withTempFiles } from '../utils/fileManager.js';

const execFileAsync = promisify(execFile);

/**
 * Mencari lokasi binary `ffmpeg` atau `ffprobe` di Windows (termasuk instalasi WinGet)
 * apabila variabel PATH terminal saat ini belum dimuat ulang.
 *
 * @param {'ffmpeg' | 'ffprobe'} binaryName
 * @returns {string}
 */
export function resolveFfmpegBinary(binaryName = 'ffmpeg') {
  const configured =
    binaryName === 'ffprobe' ? settings.binaries.ffprobePath : settings.binaries.ffmpegPath;

  if (configured && configured !== binaryName && fs.existsSync(configured)) {
    return configured;
  }

  if (process.platform === 'win32') {
    const exeName = `${binaryName}.exe`;
    const localAppData = process.env.LOCALAPPDATA || '';

    if (localAppData) {
      const wingetLink = path.join(localAppData, 'Microsoft', 'WinGet', 'Links', exeName);
      if (fs.existsSync(wingetLink)) {
        return wingetLink;
      }

      const wingetPkgsDir = path.join(localAppData, 'Microsoft', 'WinGet', 'Packages');
      if (fs.existsSync(wingetPkgsDir)) {
        try {
          const pkgFolders = fs
            .readdirSync(wingetPkgsDir)
            .filter((name) => name.toLowerCase().startsWith('gyan.ffmpeg'));

          for (const pkgFolder of pkgFolders) {
            const pkgPath = path.join(wingetPkgsDir, pkgFolder);
            const subDirs = fs.readdirSync(pkgPath, { withFileTypes: true });
            for (const sub of subDirs) {
              if (sub.isDirectory()) {
                const candidate = path.join(pkgPath, sub.name, 'bin', exeName);
                if (fs.existsSync(candidate)) {
                  return candidate;
                }
              }
            }
          }
        } catch {
          // Lanjutkan ke fallback berikutnya
        }
      }
    }

    const commonPath = path.join('C:\\', 'ffmpeg', 'bin', exeName);
    if (fs.existsSync(commonPath)) {
      return commonPath;
    }
  }

  return configured || binaryName;
}

/**
 * Menjalankan perintah FFmpeg dengan argumen array dan `shell: false` (Bagian 2.5 & 7 Railey.md).
 * Dilengkapi penghentian otomatis jika melewati batas waktu (`PROCESS_TIMEOUT_SECONDS`).
 *
 * @param {string[]} args Daftar argumen FFmpeg dalam bentuk array
 * @param {object} [options]
 * @param {number} [options.timeoutMs=settings.limits.processTimeoutMs]
 * @param {string} [options.binaryPath]
 * @returns {Promise<{stdout: string, stderr: string}>}
 */
export function runFfmpeg(
  args,
  { timeoutMs = settings.limits.processTimeoutMs, binaryPath = resolveFfmpegBinary('ffmpeg') } = {}
) {
  if (!Array.isArray(args) || args.length === 0) {
    throw new ValidationError('Argumen FFmpeg harus berupa array yang tidak kosong.');
  }

  return new Promise((resolve, reject) => {
    const child = spawn(binaryPath, args, {
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    });

    let stdout = '';
    let stderr = '';
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      if (stdout.length < 16384) {
        stdout += chunk.toString();
      }
    });

    child.stderr.on('data', (chunk) => {
      if (stderr.length < 32768) {
        stderr += chunk.toString();
      }
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      if (err.code === 'ENOENT') {
        reject(
          new AppError(
            'Program FFmpeg belum ditemukan di sistem. Pastikan FFmpeg sudah terpasang.',
            { code: 'FFMPEG_NOT_FOUND', cause: err }
          )
        );
        return;
      }
      reject(new AppError(`Gagal menjalankan FFmpeg: ${err.message}`, { code: 'FFMPEG_ERROR', cause: err }));
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) {
        reject(
          new ResourceLimitError(
            `Pemrosesan media dihentikan karena melewati batas waktu (${Math.round(timeoutMs / 1000)} detik).`
          )
        );
        return;
      }

      if (code !== 0) {
        reject(
          new AppError('Gagal memproses file media dengan FFmpeg. File mungkin rusak atau format tidak didukung.', {
            code: 'FFMPEG_EXIT_ERROR'
          })
        );
        return;
      }

      resolve({ stdout, stderr });
    });
  });
}

/**
 * Mengekstrak metadata dasar media (durasi, dimensi, codec) menggunakan `ffprobe` (`shell: false`).
 *
 * @param {string} inputPath
 * @param {object} [options]
 * @param {number} [options.timeoutMs=15000]
 * @param {string} [options.binaryPath]
 * @returns {Promise<{
 *   durationSeconds: number,
 *   width: number | null,
 *   height: number | null,
 *   hasVideo: boolean,
 *   hasAudio: boolean,
 *   videoCodec: string | null,
 *   audioCodec: string | null,
 *   formatName: string
 * }>}
 */
export async function probeMedia(
  inputPath,
  { timeoutMs = 15000, binaryPath = resolveFfmpegBinary('ffprobe') } = {}
) {
  try {
    const { stdout } = await execFileAsync(
      binaryPath,
      [
        '-v',
        'error',
        '-show_entries',
        'format=duration,size,format_name:stream=codec_type,codec_name,width,height',
        '-of',
        'json',
        inputPath
      ],
      {
        shell: false,
        timeout: timeoutMs,
        windowsHide: true
      }
    );

    const parsed = JSON.parse(stdout || '{}');
    const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
    const format = parsed.format || {};

    const videoStream = streams.find((s) => s.codec_type === 'video');
    const audioStream = streams.find((s) => s.codec_type === 'audio');
    const rawDuration = Number.parseFloat(format.duration ?? videoStream?.duration ?? audioStream?.duration ?? '0');

    return {
      durationSeconds: Number.isFinite(rawDuration) && rawDuration >= 0 ? rawDuration : 0,
      width: videoStream?.width ? Number(videoStream.width) : null,
      height: videoStream?.height ? Number(videoStream.height) : null,
      hasVideo: Boolean(videoStream),
      hasAudio: Boolean(audioStream),
      videoCodec: videoStream?.codec_name ? String(videoStream.codec_name) : null,
      audioCodec: audioStream?.codec_name ? String(audioStream.codec_name) : null,
      formatName: String(format.format_name || '')
    };
  } catch (error) {
    if (error?.code === 'ENOENT') {
      throw new AppError(
        'Program FFprobe belum ditemukan di sistem. Pastikan FFmpeg/FFprobe sudah terpasang.',
        { code: 'FFPROBE_NOT_FOUND', cause: error }
      );
    }
    throw new ValidationError(
      'Gagal membaca informasi file media. Pastikan file tidak rusak dan formatnya didukung.'
    );
  }
}

/**
 * Mendeteksi tanda tangan biner (magic bytes) untuk file video, GIF, dan audio.
 * @param {Buffer} buffer
 * @returns {{
 *   mimeType: string,
 *   extension: string,
 *   kind: 'video' | 'gif' | 'audio'
 * }}
 */
export function detectAVSignature(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    throw new ValidationError('File media kosong, terlalu kecil, atau rusak.');
  }

  // GIF: GIF87a / GIF89a
  const header6 = buffer.subarray(0, 6).toString('ascii');
  if (header6 === 'GIF87a' || header6 === 'GIF89a') {
    return { mimeType: 'image/gif', extension: 'gif', kind: 'gif' };
  }

  // MP4 / MOV / M4A / 3GP: "ftyp" di offset 4..8
  if (buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buffer.subarray(8, 12).toString('ascii').toLowerCase();
    if (brand.startsWith('m4a')) {
      return { mimeType: 'audio/mp4', extension: 'm4a', kind: 'audio' };
    }
    return { mimeType: 'video/mp4', extension: 'mp4', kind: 'video' };
  }

  // WebM / MKV: 1A 45 DF A3
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) {
    return { mimeType: 'video/webm', extension: 'webm', kind: 'video' };
  }

  // WAV: "RIFF" .... "WAVE"
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WAVE'
  ) {
    return { mimeType: 'audio/wav', extension: 'wav', kind: 'audio' };
  }

  // OGG / Opus: "OggS"
  if (buffer.subarray(0, 4).toString('ascii') === 'OggS') {
    return { mimeType: 'audio/ogg', extension: 'ogg', kind: 'audio' };
  }

  // FLAC: "fLaC"
  if (buffer.subarray(0, 4).toString('ascii') === 'fLaC') {
    return { mimeType: 'audio/flac', extension: 'flac', kind: 'audio' };
  }

  // MP3: "ID3" atau frame sync FF FB / FF F3 / FF F2 / FF E3
  if (
    buffer.subarray(0, 3).toString('ascii') === 'ID3' ||
    (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0)
  ) {
    return { mimeType: 'audio/mpeg', extension: 'mp3', kind: 'audio' };
  }

  throw new ValidationError(
    'Format media tidak dikenali atau rusak. Gunakan file MP4, WebM, GIF, MP3, WAV, OGG, atau M4A.'
  );
}

/**
 * Mengubah video pendek menjadi GIF (`!vid2gif`).
 * @param {Buffer} videoBuffer
 * @param {object} [options]
 * @param {number} [options.maxDurationSeconds=10]
 */
export async function convertVideoToGif(videoBuffer, { maxDurationSeconds = 10 } = {}) {
  await assertCanAcceptFile(videoBuffer?.length ?? 0);
  const sig = detectAVSignature(videoBuffer);

  if (sig.kind !== 'video') {
    throw new ValidationError('File yang dikirim bukan video (MP4/WebM) yang valid.');
  }

  return mediaQueue.enqueue(() =>
    withTempFiles([sig.extension, 'gif'], async ([inputPath, outputPath]) => {
      await fsp.writeFile(inputPath, videoBuffer);
      const meta = await probeMedia(inputPath);

      if (!meta.hasVideo) {
        throw new ValidationError('File tidak memiliki stream video yang valid.');
      }

      if (meta.durationSeconds > maxDurationSeconds) {
        throw new ValidationError(
          `Durasi video terlalu panjang (${meta.durationSeconds.toFixed(1)} detik). Maksimum ${maxDurationSeconds} detik untuk konversi ke GIF.`
        );
      }

      await runFfmpeg([
        '-y',
        '-i',
        inputPath,
        '-t',
        String(maxDurationSeconds),
        '-vf',
        'fps=10,scale=360:-1:flags=lanczos',
        '-loop',
        '0',
        outputPath
      ]);

      const outBuffer = await fsp.readFile(outputPath);
      return {
        buffer: outBuffer,
        mimeType: 'image/gif',
        extension: 'gif',
        durationSeconds: meta.durationSeconds,
        sizeBytes: outBuffer.length
      };
    })
  );
}

/**
 * Mengubah file GIF menjadi video MP4 (`!gif2mp4`).
 * @param {Buffer} gifBuffer
 */
export async function convertGifToMp4(gifBuffer) {
  await assertCanAcceptFile(gifBuffer?.length ?? 0);
  const sig = detectAVSignature(gifBuffer);

  if (sig.kind !== 'gif') {
    throw new ValidationError('File yang dikirim bukan GIF yang valid.');
  }

  return mediaQueue.enqueue(() =>
    withTempFiles(['gif', 'mp4'], async ([inputPath, outputPath]) => {
      await fsp.writeFile(inputPath, gifBuffer);

      await runFfmpeg([
        '-y',
        '-i',
        inputPath,
        '-movflags',
        '+faststart',
        '-pix_fmt',
        'yuv420p',
        '-vf',
        'scale=trunc(iw/2)*2:trunc(ih/2)*2',
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '26',
        outputPath
      ]);

      const outBuffer = await fsp.readFile(outputPath);
      return {
        buffer: outBuffer,
        mimeType: 'video/mp4',
        extension: 'mp4',
        sizeBytes: outBuffer.length
      };
    })
  );
}

/**
 * Memotong (trim) video dengan batas waktu mulai dan durasi yang tervalidasi (`!vidtrim`).
 * @param {Buffer} videoBuffer
 * @param {object} options
 * @param {number} options.startSeconds
 * @param {number} options.durationSeconds
 */
export async function trimVideoBuffer(videoBuffer, { startSeconds = 0, durationSeconds = 10 } = {}) {
  await assertCanAcceptFile(videoBuffer?.length ?? 0);
  const sig = detectAVSignature(videoBuffer);

  if (sig.kind !== 'video') {
    throw new ValidationError('File yang dikirim bukan video yang valid.');
  }

  const start = Number.parseFloat(String(startSeconds));
  const duration = Number.parseFloat(String(durationSeconds));

  if (!Number.isFinite(start) || start < 0 || start > 3600) {
    throw new ValidationError('Waktu mulai potong (start) harus antara 0 hingga 3600 detik.');
  }
  if (!Number.isFinite(duration) || duration < 1 || duration > 120) {
    throw new ValidationError('Durasi potong video harus antara 1 hingga 120 detik.');
  }

  return mediaQueue.enqueue(() =>
    withTempFiles([sig.extension, 'mp4'], async ([inputPath, outputPath]) => {
      await fsp.writeFile(inputPath, videoBuffer);
      const meta = await probeMedia(inputPath);

      if (meta.durationSeconds > 0 && start >= meta.durationSeconds) {
        throw new ValidationError(
          `Waktu mulai (${start}s) melebihi durasi video (${meta.durationSeconds.toFixed(1)}s).`
        );
      }

      await runFfmpeg([
        '-y',
        '-ss',
        String(start),
        '-i',
        inputPath,
        '-t',
        String(duration),
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '26',
        '-c:a',
        'aac',
        '-movflags',
        '+faststart',
        outputPath
      ]);

      const outBuffer = await fsp.readFile(outputPath);
      return {
        buffer: outBuffer,
        mimeType: 'video/mp4',
        extension: 'mp4',
        startSeconds: start,
        durationSeconds: duration,
        sizeBytes: outBuffer.length
      };
    })
  );
}

/**
 * Mengompres ukuran video (`!vidcompress`).
 * @param {Buffer} videoBuffer
 */
export async function compressVideoBuffer(videoBuffer) {
  await assertCanAcceptFile(videoBuffer?.length ?? 0);
  const sig = detectAVSignature(videoBuffer);

  if (sig.kind !== 'video') {
    throw new ValidationError('File yang dikirim bukan video yang valid.');
  }

  return mediaQueue.enqueue(() =>
    withTempFiles([sig.extension, 'mp4'], async ([inputPath, outputPath]) => {
      await fsp.writeFile(inputPath, videoBuffer);
      const meta = await probeMedia(inputPath);

      if (meta.durationSeconds > 180) {
        throw new ValidationError(
          `Durasi video terlalu panjang (${meta.durationSeconds.toFixed(1)} detik). Maksimum 180 detik untuk kompresi video.`
        );
      }

      await runFfmpeg([
        '-y',
        '-i',
        inputPath,
        '-vf',
        "scale='min(640,iw)':-2",
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '30',
        '-c:a',
        'aac',
        '-b:a',
        '96k',
        '-movflags',
        '+faststart',
        outputPath
      ]);

      const outBuffer = await fsp.readFile(outputPath);
      return {
        buffer: outBuffer,
        mimeType: 'video/mp4',
        extension: 'mp4',
        originalBytes: videoBuffer.length,
        compressedBytes: outBuffer.length
      };
    })
  );
}

/**
 * Mengambil gambar thumbnail dari video (`!thumbnail`).
 * @param {Buffer} videoBuffer
 * @param {object} [options]
 * @param {number} [options.atSeconds=0]
 */
export async function extractVideoThumbnail(videoBuffer, { atSeconds = 0 } = {}) {
  await assertCanAcceptFile(videoBuffer?.length ?? 0);
  const sig = detectAVSignature(videoBuffer);

  if (sig.kind !== 'video' && sig.kind !== 'gif') {
    throw new ValidationError('File yang dikirim bukan video atau GIF yang valid.');
  }

  const timestamp = Math.max(0, Number.parseFloat(String(atSeconds)) || 0);

  return mediaQueue.enqueue(() =>
    withTempFiles([sig.extension, 'jpg'], async ([inputPath, outputPath]) => {
      await fsp.writeFile(inputPath, videoBuffer);

      await runFfmpeg([
        '-y',
        '-ss',
        String(timestamp),
        '-i',
        inputPath,
        '-frames:v',
        '1',
        '-q:v',
        '3',
        outputPath
      ]);

      const outBuffer = await fsp.readFile(outputPath);
      return {
        buffer: outBuffer,
        mimeType: 'image/jpeg',
        extension: 'jpg',
        sizeBytes: outBuffer.length
      };
    })
  );
}

/**
 * Mengekstrak informasi metadata lengkap dari buffer video/audio/GIF (`!mediainfo`).
 * @param {Buffer} mediaBuffer
 */
export async function extractMediaInfo(mediaBuffer) {
  await assertCanAcceptFile(mediaBuffer?.length ?? 0);
  const sig = detectAVSignature(mediaBuffer);

  return mediaQueue.enqueue(() =>
    withTempFiles([sig.extension], async ([inputPath]) => {
      await fsp.writeFile(inputPath, mediaBuffer);
      const info = await probeMedia(inputPath);
      return {
        ...info,
        mimeType: sig.mimeType,
        extension: sig.extension,
        kind: sig.kind,
        sizeBytes: mediaBuffer.length
      };
    })
  );
}

const AUDIO_FORMATS = Object.freeze({
  mp3: { codec: 'libmp3lame', mimeType: 'audio/mpeg', extension: 'mp3', extraArgs: ['-b:a', '128k'] },
  wav: { codec: 'pcm_s16le', mimeType: 'audio/wav', extension: 'wav', extraArgs: [] },
  aac: { codec: 'aac', mimeType: 'audio/aac', extension: 'aac', extraArgs: ['-b:a', '128k'] }
});

/**
 * Mengonversi video (MP4/WebM) atau audio (WAV/MP3/OGG/M4A) ke format audio tujuan (`!tomp3`, `!audioconvert`).
 * @param {Buffer} mediaBuffer
 * @param {object} [options]
 * @param {'mp3' | 'wav' | 'aac'} [options.targetFormat='mp3']
 */
export async function convertMediaToAudio(mediaBuffer, { targetFormat = 'mp3' } = {}) {
  await assertCanAcceptFile(mediaBuffer?.length ?? 0);
  const sig = detectAVSignature(mediaBuffer);

  if (sig.kind !== 'video' && sig.kind !== 'audio') {
    throw new ValidationError('File harus berupa video (MP4/WebM) atau audio (MP3/WAV/OGG/M4A).');
  }

  const fmtKey = String(targetFormat || 'mp3').trim().toLowerCase();
  const fmt = AUDIO_FORMATS[fmtKey];
  if (!fmt) {
    throw new ValidationError('Format audio tujuan tidak didukung. Pilih: *mp3*, *wav*, atau *aac*.');
  }

  return mediaQueue.enqueue(() =>
    withTempFiles([sig.extension, fmt.extension], async ([inputPath, outputPath]) => {
      await fsp.writeFile(inputPath, mediaBuffer);
      const meta = await probeMedia(inputPath);

      if (!meta.hasAudio) {
        throw new ValidationError('File media ini tidak memiliki track suara (audio).');
      }

      if (meta.durationSeconds > 600) {
        throw new ValidationError(
          `Durasi media terlalu panjang (${Math.round(meta.durationSeconds)} detik). Maksimum 600 detik.`
        );
      }

      await runFfmpeg([
        '-y',
        '-i',
        inputPath,
        '-vn',
        '-c:a',
        fmt.codec,
        ...fmt.extraArgs,
        outputPath
      ]);

      const outBuffer = await fsp.readFile(outputPath);
      return {
        buffer: outBuffer,
        mimeType: fmt.mimeType,
        extension: fmt.extension,
        durationSeconds: meta.durationSeconds,
        sizeBytes: outBuffer.length
      };
    })
  );
}

/**
 * Memotong (trim) file audio (`!audiotrim <mulai> <durasi>`).
 * @param {Buffer} mediaBuffer
 * @param {object} options
 * @param {number} options.startSeconds
 * @param {number} options.durationSeconds
 */
export async function trimAudioBuffer(mediaBuffer, { startSeconds = 0, durationSeconds = 30 } = {}) {
  await assertCanAcceptFile(mediaBuffer?.length ?? 0);
  const sig = detectAVSignature(mediaBuffer);

  if (sig.kind !== 'audio' && sig.kind !== 'video') {
    throw new ValidationError('File yang dikirim bukan audio atau video yang valid.');
  }

  const start = Number.parseFloat(String(startSeconds));
  const duration = Number.parseFloat(String(durationSeconds));

  if (!Number.isFinite(start) || start < 0 || start > 3600) {
    throw new ValidationError('Waktu mulai potong audio harus antara 0 hingga 3600 detik.');
  }
  if (!Number.isFinite(duration) || duration < 1 || duration > 300) {
    throw new ValidationError('Durasi potong audio harus antara 1 hingga 300 detik.');
  }

  return mediaQueue.enqueue(() =>
    withTempFiles([sig.extension, 'mp3'], async ([inputPath, outputPath]) => {
      await fsp.writeFile(inputPath, mediaBuffer);
      const meta = await probeMedia(inputPath);

      if (!meta.hasAudio) {
        throw new ValidationError('File media tidak memiliki stream audio.');
      }

      if (meta.durationSeconds > 0 && start >= meta.durationSeconds) {
        throw new ValidationError(
          `Waktu mulai (${start}s) melebihi durasi audio (${meta.durationSeconds.toFixed(1)}s).`
        );
      }

      await runFfmpeg([
        '-y',
        '-ss',
        String(start),
        '-i',
        inputPath,
        '-t',
        String(duration),
        '-vn',
        '-c:a',
        'libmp3lame',
        '-b:a',
        '128k',
        outputPath
      ]);

      const outBuffer = await fsp.readFile(outputPath);
      return {
        buffer: outBuffer,
        mimeType: 'audio/mpeg',
        extension: 'mp3',
        startSeconds: start,
        durationSeconds: duration,
        sizeBytes: outBuffer.length
      };
    })
  );
}

/**
 * Mengompres file audio menjadi MP3 64 kbps (`!audiocompress`).
 * @param {Buffer} mediaBuffer
 */
export async function compressAudioBuffer(mediaBuffer) {
  await assertCanAcceptFile(mediaBuffer?.length ?? 0);
  const sig = detectAVSignature(mediaBuffer);

  if (sig.kind !== 'audio' && sig.kind !== 'video') {
    throw new ValidationError('File yang dikirim bukan audio yang valid.');
  }

  return mediaQueue.enqueue(() =>
    withTempFiles([sig.extension, 'mp3'], async ([inputPath, outputPath]) => {
      await fsp.writeFile(inputPath, mediaBuffer);
      const meta = await probeMedia(inputPath);

      if (!meta.hasAudio) {
        throw new ValidationError('File tidak memiliki stream audio.');
      }

      await runFfmpeg([
        '-y',
        '-i',
        inputPath,
        '-vn',
        '-c:a',
        'libmp3lame',
        '-b:a',
        '64k',
        '-ac',
        '1',
        outputPath
      ]);

      const outBuffer = await fsp.readFile(outputPath);
      return {
        buffer: outBuffer,
        mimeType: 'audio/mpeg',
        extension: 'mp3',
        originalBytes: mediaBuffer.length,
        compressedBytes: outBuffer.length
      };
    })
  );
}
