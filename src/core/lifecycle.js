import logger from '../utils/logger.js';

let isRegistered = false;
let isShuttingDown = false;

/**
 * Mendaftarkan handler proses untuk graceful shutdown dan penangkapan error fatal.
 * @param {object} [options]
 * @param {() => Promise<void> | void} [options.onShutdown]
 */
export function registerLifecycleHandlers({ onShutdown } = {}) {
  if (isRegistered) {
    return;
  }
  isRegistered = true;

  async function handleShutdown(signal) {
    if (isShuttingDown) {
      return;
    }
    isShuttingDown = true;
    logger.info({ signal }, 'Menerima sinyal penghentian. Menutup aplikasi secara aman...');

    try {
      if (typeof onShutdown === 'function') {
        await onShutdown();
      }
      logger.info('Aplikasi berhasil dihentikan dengan bersih.');
      process.exit(0);
    } catch (error) {
      logger.error({ err: error }, 'Gagal menutup aplikasi dengan bersih.');
      process.exit(1);
    }
  }

  process.on('SIGINT', () => handleShutdown('SIGINT'));
  process.on('SIGTERM', () => handleShutdown('SIGTERM'));

  process.on('uncaughtException', (error) => {
    logger.fatal({ err: error }, 'Terjadi uncaughtException.');
    handleShutdown('uncaughtException');
  });

  process.on('unhandledRejection', (reason) => {
    logger.error({ err: reason }, 'Terjadi unhandledRejection.');
  });
}
