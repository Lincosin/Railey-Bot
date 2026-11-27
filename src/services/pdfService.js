import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import settings from '../../config/settings.js';
import { ValidationError } from '../utils/errors.js';
import { assertCanAcceptFile, mediaQueue } from '../utils/fileManager.js';
import { withProcessTimeout } from './fileService.js';
import { validateImageBuffer } from './imageService.js';

/**
 * Memvalidasi bahwa buffer adalah dokumen PDF berdasarkan magic bytes (`%PDF-`) dan batas ukuran.
 * @param {Buffer} pdfBuffer
 */
export async function validatePdfBuffer(pdfBuffer) {
  await assertCanAcceptFile(pdfBuffer?.length ?? 0);
  if (!Buffer.isBuffer(pdfBuffer) || pdfBuffer.length < 8) {
    throw new ValidationError('File PDF kosong atau rusak.');
  }

  const header = pdfBuffer.subarray(0, 5).toString('ascii');
  if (header !== '%PDF-') {
    throw new ValidationError('File yang dikirim bukan dokumen PDF yang valid.');
  }
  return true;
}

/**
 * Mengurai spesifikasi halaman (contoh: "1", "1-3", "1,3,5") menjadi array indeks berbasis 0.
 * @param {string} pageSpec
 * @param {number} totalPages
 * @returns {number[]}
 */
export function parsePageSpecification(pageSpec, totalPages) {
  const raw = String(pageSpec || '').trim();
  if (!raw) {
    throw new ValidationError(
      `Masukkan nomor atau rentang halaman (1 s/d ${totalPages}). Contoh: *1*, *1-3*, atau *1,3*.`
    );
  }

  const selected = new Set();
  const parts = raw.split(',').map((p) => p.trim()).filter(Boolean);

  if (parts.length === 0) {
    throw new ValidationError('Format halaman tidak valid.');
  }

  for (const part of parts) {
    if (/^\d+$/.test(part)) {
      const pageNum = Number.parseInt(part, 10);
      if (pageNum < 1 || pageNum > totalPages) {
        throw new ValidationError(
          `Halaman ${pageNum} berada di luar jangkauan dokumen (total ${totalPages} halaman).`
        );
      }
      selected.add(pageNum - 1);
    } else if (/^\d+-\d+$/.test(part)) {
      const [startStr, endStr] = part.split('-');
      const start = Number.parseInt(startStr, 10);
      const end = Number.parseInt(endStr, 10);

      if (start < 1 || end < start || end > totalPages) {
        throw new ValidationError(
          `Rentang halaman "${part}" tidak valid untuk dokumen dengan ${totalPages} halaman.`
        );
      }

      for (let p = start; p <= end; p += 1) {
        selected.add(p - 1);
      }
    } else {
      throw new ValidationError(
        `Format halaman "${part}" tidak dikenali. Gunakan angka atau rentang seperti *1-3* atau *1,3*.`
      );
    }
  }

  return Array.from(selected).sort((a, b) => a - b);
}

/**
 * Mengubah gambar JPG/PNG/WEBP menjadi dokumen PDF (`!img2pdf`).
 * @param {Buffer} imageBuffer
 */
export async function convertImageToPdf(imageBuffer) {
  const sig = await validateImageBuffer(imageBuffer);

  return mediaQueue.enqueue(() =>
    withProcessTimeout(async () => {
      const pdfDoc = await PDFDocument.create();
      let embeddedImage;

      if (sig.mimeType === 'image/jpeg') {
        embeddedImage = await pdfDoc.embedJpg(imageBuffer);
      } else if (sig.mimeType === 'image/png') {
        embeddedImage = await pdfDoc.embedPng(imageBuffer);
      } else {
        // Konversi WebP ke PNG terlebih dahulu agar dapat di-embed ke PDF
        const pngBuffer = await sharp(imageBuffer).png().toBuffer();
        embeddedImage = await pdfDoc.embedPng(pngBuffer);
      }

      const page = pdfDoc.addPage([embeddedImage.width, embeddedImage.height]);
      page.drawImage(embeddedImage, {
        x: 0,
        y: 0,
        width: embeddedImage.width,
        height: embeddedImage.height
      });

      const pdfBytes = await pdfDoc.save({ useObjectStreams: true });
      const outBuffer = Buffer.from(pdfBytes);

      return {
        buffer: outBuffer,
        mimeType: 'application/pdf',
        pageCount: 1,
        width: embeddedImage.width,
        height: embeddedImage.height,
        sizeBytes: outBuffer.length
      };
    }, settings.limits.processTimeoutMs)
  );
}

/**
 * Mengambil informasi metadata dan jumlah halaman dari dokumen PDF (`!pdfinfo`).
 * @param {Buffer} pdfBuffer
 */
export async function getPdfMetadata(pdfBuffer) {
  await validatePdfBuffer(pdfBuffer);

  return mediaQueue.enqueue(() =>
    withProcessTimeout(async () => {
      let pdfDoc;
      try {
        pdfDoc = await PDFDocument.load(pdfBuffer);
      } catch {
        throw new ValidationError(
          'Gagal membaca dokumen PDF. Dokumen mungkin terenkripsi (terkunci password) atau rusak.'
        );
      }

      return {
        pageCount: pdfDoc.getPageCount(),
        title: pdfDoc.getTitle() || null,
        author: pdfDoc.getAuthor() || null,
        sizeBytes: pdfBuffer.length
      };
    }, settings.limits.processTimeoutMs)
  );
}

/**
 * Memisahkan halaman tertentu dari dokumen PDF (`!pdfsplit <halaman/rentang>`).
 * @param {Buffer} pdfBuffer
 * @param {string} pageSpec
 */
export async function splitPdfPages(pdfBuffer, pageSpec = '1') {
  await validatePdfBuffer(pdfBuffer);

  return mediaQueue.enqueue(() =>
    withProcessTimeout(async () => {
      let srcDoc;
      try {
        srcDoc = await PDFDocument.load(pdfBuffer);
      } catch {
        throw new ValidationError(
          'Gagal memuat dokumen PDF. Pastikan file tidak terkunci password atau rusak.'
        );
      }

      const totalPages = srcDoc.getPageCount();
      const pageIndices = parsePageSpecification(pageSpec, totalPages);

      const newDoc = await PDFDocument.create();
      const copiedPages = await newDoc.copyPages(srcDoc, pageIndices);
      for (const page of copiedPages) {
        newDoc.addPage(page);
      }

      const pdfBytes = await newDoc.save({ useObjectStreams: true });
      const outBuffer = Buffer.from(pdfBytes);

      return {
        buffer: outBuffer,
        mimeType: 'application/pdf',
        extractedPages: pageIndices.map((idx) => idx + 1),
        totalSourcePages: totalPages,
        sizeBytes: outBuffer.length
      };
    }, settings.limits.processTimeoutMs)
  );
}

/**
 * Menggabungkan dua atau lebih buffer dokumen PDF menjadi satu dokumen (`!pdfmerge`).
 * @param {Buffer[]} pdfBuffers
 */
export async function mergePdfBuffers(pdfBuffers) {
  if (!Array.isArray(pdfBuffers) || pdfBuffers.length < 2) {
    throw new ValidationError('Minimal diperlukan 2 dokumen PDF untuk digabungkan.');
  }
  if (pdfBuffers.length > 10) {
    throw new ValidationError('Maksimal 10 dokumen PDF dalam satu kali penggabungan.');
  }

  let totalInputBytes = 0;
  for (const buf of pdfBuffers) {
    await validatePdfBuffer(buf);
    totalInputBytes += buf.length;
  }
  await assertCanAcceptFile(totalInputBytes);

  return mediaQueue.enqueue(() =>
    withProcessTimeout(async () => {
      const mergedDoc = await PDFDocument.create();

      for (const buf of pdfBuffers) {
        let srcDoc;
        try {
          srcDoc = await PDFDocument.load(buf);
        } catch {
          throw new ValidationError(
            'Salah satu dokumen PDF tidak dapat dibaca (mungkin terkunci password atau rusak).'
          );
        }

        const indices = srcDoc.getPageIndices();
        const copied = await mergedDoc.copyPages(srcDoc, indices);
        for (const page of copied) {
          mergedDoc.addPage(page);
        }
      }

      const pdfBytes = await mergedDoc.save({ useObjectStreams: true });
      const outBuffer = Buffer.from(pdfBytes);

      return {
        buffer: outBuffer,
        mimeType: 'application/pdf',
        documentCount: pdfBuffers.length,
        pageCount: mergedDoc.getPageCount(),
        sizeBytes: outBuffer.length
      };
    }, settings.limits.processTimeoutMs)
  );
}

/**
 * Mengoptimalkan struktur objek PDF secara aman (`!pdfcompress`).
 * @param {Buffer} pdfBuffer
 */
export async function optimizePdfBuffer(pdfBuffer) {
  await validatePdfBuffer(pdfBuffer);

  return mediaQueue.enqueue(() =>
    withProcessTimeout(async () => {
      let srcDoc;
      try {
        srcDoc = await PDFDocument.load(pdfBuffer);
      } catch {
        throw new ValidationError('Gagal membaca dokumen PDF. Pastikan file tidak terkunci password.');
      }

      const cleanDoc = await PDFDocument.create();
      const copied = await cleanDoc.copyPages(srcDoc, srcDoc.getPageIndices());
      for (const page of copied) {
        cleanDoc.addPage(page);
      }

      const savedBytes = await cleanDoc.save({
        useObjectStreams: true,
        addDefaultPage: false
      });
      const candidateBuffer = Buffer.from(savedBytes);
      const finalBuffer =
        candidateBuffer.length < pdfBuffer.length ? candidateBuffer : pdfBuffer;

      return {
        buffer: finalBuffer,
        mimeType: 'application/pdf',
        pageCount: cleanDoc.getPageCount(),
        originalBytes: pdfBuffer.length,
        compressedBytes: finalBuffer.length
      };
    }, settings.limits.processTimeoutMs)
  );
}
