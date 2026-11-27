import { normalizePhoneNumber } from '../database/repositories/userRepository.js';
import { ValidationError } from '../utils/errors.js';

const MENU_NAME_TO_NUMBER = new Map([
  ['1', '1'],
  ['sticker', '1'],
  ['sticker maker', '1'],
  ['stiker', '1'],
  ['2', '2'],
  ['converter', '2'],
  ['file converter', '2'],
  ['3', '3'],
  ['image', '3'],
  ['image tools', '3'],
  ['4', '4'],
  ['video', '4'],
  ['video & gif tools', '4'],
  ['video tools', '4'],
  ['gif tools', '4'],
  ['5', '5'],
  ['audio', '5'],
  ['audio tools', '5'],
  ['6', '6'],
  ['pdf', '6'],
  ['pdf tools', '6'],
  ['7', '7'],
  ['qr', '7'],
  ['qr code', '7'],
  ['qrcode', '7'],
  ['8', '8'],
  ['ai', '8'],
  ['ai assistant', '8'],
  ['9', '9'],
  ['bantuan', '9'],
  ['help', '9']
]);

const DIRECT_KEYWORDS = new Set(['menu', 'halo', 'hi', 'mulai', 'start', 'ping', 'tes', 'test', 'cek']);

/**
 * Mengurai teks pesan menjadi struktur command yang tervalidasi.
 * Mendukung command berprefiks (!, /, .), angka menu (1-9), serta nama fitur sesuai Bagian 8 Railey.md.
 *
 * @param {string} rawText
 * @returns {{
 *   isCommand: boolean,
 *   command: string,
 *   args: string[],
 *   rawArgs: string,
 *   menuOption: string | null
 * }}
 */
export function parseCommandInput(rawText) {
  if (typeof rawText !== 'string') {
    return { isCommand: false, command: '', args: [], rawArgs: '', menuOption: null };
  }

  const trimmed = rawText.trim();
  if (!trimmed || trimmed.length > 500) {
    return { isCommand: false, command: '', args: [], rawArgs: '', menuOption: null };
  }

  const lower = trimmed.toLowerCase();

  // 1. Cek apakah pengguna memilih angka 1-9 atau nama fitur dari menu utama
  if (MENU_NAME_TO_NUMBER.has(lower)) {
    const option = MENU_NAME_TO_NUMBER.get(lower);
    return {
      isCommand: true,
      command: 'menu_option',
      args: [option],
      rawArgs: option,
      menuOption: option
    };
  }

  // 2. Cek apakah kata kunci langsung tanpa prefix (menu, ping, tes, dll.)
  if (DIRECT_KEYWORDS.has(lower)) {
    return {
      isCommand: true,
      command: lower,
      args: [],
      rawArgs: '',
      menuOption: null
    };
  }

  // 3. Cek command dengan prefix (!, /, .)
  const prefix = trimmed[0];
  if (prefix === '!' || prefix === '/' || prefix === '.') {
    const withoutPrefix = trimmed.slice(1).trim();
    if (!withoutPrefix) {
      return { isCommand: false, command: '', args: [], rawArgs: '', menuOption: null };
    }

    const parts = withoutPrefix.split(/\s+/);
    const command = parts[0].toLowerCase();
    const args = parts.slice(1);
    const rawArgs = withoutPrefix.slice(parts[0].length).trim();

    if (MENU_NAME_TO_NUMBER.has(command) && args.length === 0) {
      const option = MENU_NAME_TO_NUMBER.get(command);
      return {
        isCommand: true,
        command: 'menu_option',
        args: [option],
        rawArgs: option,
        menuOption: option
      };
    }

    return {
      isCommand: true,
      command,
      args,
      rawArgs,
      menuOption: null
    };
  }

  return { isCommand: false, command: '', args: [], rawArgs: '', menuOption: null };
}

/**
 * Memvalidasi argumen nomor telepon WhatsApp (8-15 digit).
 * @param {string} rawPhone
 * @returns {string}
 */
export function validateTargetPhoneArg(rawPhone) {
  const normalized = normalizePhoneNumber(rawPhone);
  if (!normalized || normalized.length < 8 || normalized.length > 15) {
    throw new ValidationError(
      'Nomor tujuan tidak valid. Gunakan format nomor internasional hanya angka (contoh: 6281234567890).'
    );
  }
  return normalized;
}
