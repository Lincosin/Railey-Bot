export class AppError extends Error {
  /**
   * @param {string} message
   * @param {object} [options]
   * @param {string} [options.code='APP_ERROR']
   * @param {boolean} [options.isOperational=true]
   * @param {Error} [options.cause]
   */
  constructor(message, { code = 'APP_ERROR', isOperational = true, cause } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = this.constructor.name;
    this.code = code;
    this.isOperational = isOperational;
    Error.captureStackTrace?.(this, this.constructor);
  }
}

export class ConfigurationError extends AppError {
  constructor(message, options = {}) {
    super(message, { ...options, code: options.code || 'CONFIG_ERROR' });
  }
}

export class ValidationError extends AppError {
  constructor(message, options = {}) {
    super(message, { ...options, code: options.code || 'VALIDATION_ERROR' });
  }
}

export class ResourceLimitError extends AppError {
  constructor(message, options = {}) {
    super(message, { ...options, code: options.code || 'RESOURCE_LIMIT_ERROR' });
  }
}
