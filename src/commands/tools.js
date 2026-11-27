import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { ValidationError } from '../utils/errors.js';

/**
 * Menghitung ekspresi matematika dasar secara aman menggunakan algoritma Shunting-Yard
 * tanpa pernah menggunakan `eval` atau `new Function` (Bagian 2.7 & 7 Railey.md).
 *
 * Operator yang didukung: +, -, *, /, %, ^ dan tanda kurung ( )
 * @param {string} rawExpression
 * @returns {number}
 */
export function evaluateSafeMathExpression(rawExpression) {
  if (typeof rawExpression !== 'string' || rawExpression.trim() === '') {
    throw new ValidationError('Masukkan ekspresi matematika. Contoh: `!calc (125 + 75) * 4`');
  }

  const expr = rawExpression.trim().replace(/,/g, '.');
  if (expr.length > 100) {
    throw new ValidationError('Ekspresi matematika terlalu panjang (maksimum 100 karakter).');
  }

  if (!/^[0-9.+\-*/%^()\s]+$/.test(expr)) {
    throw new ValidationError(
      'Ekspresi mengandung karakter tidak valid. Hanya angka, tanda kurung, dan operator (+, -, *, /, %, ^) yang diizinkan.'
    );
  }

  // Tokenisasi
  const tokens = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      let dotCount = 0;
      while (i < expr.length && /[0-9.]/.test(expr[i])) {
        if (expr[i] === '.') {
          dotCount += 1;
          if (dotCount > 1) {
            throw new ValidationError('Format angka desimal tidak valid.');
          }
        }
        numStr += expr[i];
        i += 1;
      }
      const val = Number.parseFloat(numStr);
      if (!Number.isFinite(val)) {
        throw new ValidationError(`Angka "${numStr}" tidak valid.`);
      }
      tokens.push({ type: 'number', value: val });
      continue;
    }

    if ('+-*/%^()'.includes(ch)) {
      // Deteksi unary minus / plus
      const prev = tokens[tokens.length - 1];
      const isUnary =
        (ch === '-' || ch === '+') &&
        (!prev || prev.type === 'operator' || (prev.type === 'paren' && prev.value === '('));

      if (isUnary) {
        if (ch === '-') {
          tokens.push({ type: 'number', value: 0 });
          tokens.push({ type: 'operator', value: '-' });
        }
      } else if (ch === '(' || ch === ')') {
        tokens.push({ type: 'paren', value: ch });
      } else {
        tokens.push({ type: 'operator', value: ch });
      }
      i += 1;
      continue;
    }

    throw new ValidationError(`Karakter "${ch}" tidak dikenali.`);
  }

  const precedence = { '+': 1, '-': 1, '*': 2, '/': 2, '%': 2, '^': 3 };
  const rightAssociative = new Set(['^']);
  const outputQueue = [];
  const operatorStack = [];

  for (const token of tokens) {
    if (token.type === 'number') {
      outputQueue.push(token);
    } else if (token.type === 'operator') {
      while (operatorStack.length > 0) {
        const top = operatorStack[operatorStack.length - 1];
        if (top.type !== 'operator') {
          break;
        }
        const topPrec = precedence[top.value];
        const currPrec = precedence[token.value];
        if (
          topPrec > currPrec ||
          (topPrec === currPrec && !rightAssociative.has(token.value))
        ) {
          outputQueue.push(operatorStack.pop());
        } else {
          break;
        }
      }
      operatorStack.push(token);
    } else if (token.type === 'paren' && token.value === '(') {
      operatorStack.push(token);
    } else if (token.type === 'paren' && token.value === ')') {
      let foundOpen = false;
      while (operatorStack.length > 0) {
        const popped = operatorStack.pop();
        if (popped.type === 'paren' && popped.value === '(') {
          foundOpen = true;
          break;
        }
        outputQueue.push(popped);
      }
      if (!foundOpen) {
        throw new ValidationError('Tanda kurung pada ekspresi tidak seimbang.');
      }
    }
  }

  while (operatorStack.length > 0) {
    const popped = operatorStack.pop();
    if (popped.type === 'paren') {
      throw new ValidationError('Tanda kurung pada ekspresi tidak seimbang.');
    }
    outputQueue.push(popped);
  }

  // Evaluasi RPN
  const evalStack = [];
  for (const token of outputQueue) {
    if (token.type === 'number') {
      evalStack.push(token.value);
    } else if (token.type === 'operator') {
      if (evalStack.length < 2) {
        throw new ValidationError('Susunan operator matematika tidak lengkap.');
      }
      const b = evalStack.pop();
      const a = evalStack.pop();
      let res = 0;

      switch (token.value) {
        case '+':
          res = a + b;
          break;
        case '-':
          res = a - b;
          break;
        case '*':
          res = a * b;
          break;
        case '/':
          if (b === 0) {
            throw new ValidationError('Tidak dapat membagi dengan angka nol.');
          }
          res = a / b;
          break;
        case '%':
          if (b === 0) {
            throw new ValidationError('Tidak dapat melakukan operasi modulo dengan angka nol.');
          }
          res = a % b;
          break;
        case '^':
          if (Math.abs(b) > 1000) {
            throw new ValidationError('Pangkat terlalu besar (maksimum 1000).');
          }
          res = Math.pow(a, b);
          break;
        default:
          throw new ValidationError('Operator tidak didukung.');
      }

      if (!Number.isFinite(res)) {
        throw new ValidationError('Hasil perhitungan melebihi batas angka yang diizinkan.');
      }
      evalStack.push(res);
    }
  }

  if (evalStack.length !== 1) {
    throw new ValidationError('Ekspresi matematika tidak valid.');
  }

  return Number(evalStack[0].toFixed(8));
}

/**
 * Membuat password acak kriptografis yang aman menggunakan `crypto.randomInt` (`!passgen`).
 * @param {number} [length=16] Panjang password (8-64)
 * @returns {string}
 */
export function generateSecurePassword(length = 16) {
  const parsedLen = Number.parseInt(String(length), 10);
  if (Number.isNaN(parsedLen) || parsedLen < 8 || parsedLen > 64) {
    throw new ValidationError('Panjang password harus berupa angka antara 8 hingga 64 karakter.');
  }

  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%^&*-_=+?';
  const allChars = upper + lower + digits + symbols;

  // Pastikan minimal ada 1 karakter dari setiap kategori
  const chars = [
    upper[crypto.randomInt(0, upper.length)],
    lower[crypto.randomInt(0, lower.length)],
    digits[crypto.randomInt(0, digits.length)],
    symbols[crypto.randomInt(0, symbols.length)]
  ];

  for (let i = chars.length; i < parsedLen; i += 1) {
    chars.push(allChars[crypto.randomInt(0, allChars.length)]);
  }

  // Acak urutan (Fisher-Yates dengan crypto.randomInt)
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }

  return chars.join('');
}

/**
 * Membuat gambar PNG QR Code dari teks atau URL (`!qr`).
 * @param {string} text
 * @returns {Promise<Buffer>}
 */
export async function generateQrCodeBuffer(text) {
  const cleaned = typeof text === 'string' ? text.trim() : '';
  if (!cleaned) {
    throw new ValidationError('Masukkan teks atau URL untuk dibuat QR Code. Contoh: `!qr https://example.com`');
  }
  if (cleaned.length > 500) {
    throw new ValidationError('Teks untuk QR Code terlalu panjang (maksimum 500 karakter).');
  }

  return QRCode.toBuffer(cleaned, {
    type: 'png',
    width: 512,
    margin: 2,
    errorCorrectionLevel: 'M'
  });
}

/**
 * Handler untuk command Tools Tambahan (Bagian 2.7 Railey.md):
 * - `!qr <teks atau url>`
 * - `!calc <ekspresi matematika>`
 * - `!passgen [panjang 8-64]`
 *
 * @param {object} params
 * @param {string} params.commandName
 * @param {string[]} params.args
 * @param {string} params.rawArgs
 */
export async function handleToolsCommand({ commandName, args, rawArgs }) {
  switch (commandName) {
    case 'qr':
    case 'qrcode': {
      const pngBuffer = await generateQrCodeBuffer(rawArgs);
      return {
        mediaReply: {
          image: pngBuffer,
          caption: '🔳 Berikut QR Code Anda.'
        },
        fileSizeBytes: pngBuffer.length
      };
    }

    case 'calc':
    case 'hitung': {
      const result = evaluateSafeMathExpression(rawArgs);
      return {
        reply: `🧮 *Hasil Perhitungan*\n\`${rawArgs.trim()}\` = *${result}*`,
        fileSizeBytes: 0
      };
    }

    case 'passgen':
    case 'password': {
      const length = args[0] !== undefined ? args[0] : 16;
      const password = generateSecurePassword(length);
      return {
        reply: `🔐 *Password Acak (${password.length} karakter):*\n\`${password}\`\n\n_Simpan di tempat aman dan hapus pesan ini bila perlu._`,
        fileSizeBytes: 0
      };
    }

    default:
      return {
        reply: 'Perintah tools tidak dikenali.',
        fileSizeBytes: 0
      };
  }
}
