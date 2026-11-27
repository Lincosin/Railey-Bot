import pino from 'pino';
import settings from '../../config/settings.js';

/**
 * Logger terpusat dengan sensor otomatis (redact) untuk mencegah kebocoran
 * nomor telepon, session, token, atau kredensial di log publik (Bagian 6 & 7 Railey.md).
 */
const logger = pino({
  name: settings.appName.toLowerCase(),
  level: settings.logLevel,
  redact: {
    paths: [
      'password',
      'token',
      'secret',
      'session',
      'creds',
      'ownerNumber',
      'phoneNumber',
      '*.password',
      '*.token',
      '*.secret',
      '*.session',
      '*.creds',
      '*.ownerNumber',
      '*.phoneNumber',
      'req.headers.authorization'
    ],
    censor: '[REDACTED]'
  },
  timestamp: pino.stdTimeFunctions.isoTime
});

export default logger;
