import settings from '../../config/settings.js';

const userTimestamps = new Map();

/**
 * Memeriksa apakah user masih berada dalam batas rate limit.
 * Menggunakan sliding window per nomor pengirim.
 *
 * @param {string} userKey Nomor pengirim yang sudah dinormalisasi
 * @param {object} [options]
 * @param {number} [options.windowMs=settings.limits.rateLimitWindowMs]
 * @param {number} [options.maxRequests=settings.limits.rateLimitMaxRequests]
 * @param {number} [options.now=Date.now()]
 * @returns {{
 *   allowed: boolean,
 *   remaining: number,
 *   retryAfterSeconds: number
 * }}
 */
export function checkRateLimit(
  userKey,
  {
    windowMs = settings.limits.rateLimitWindowMs,
    maxRequests = settings.limits.rateLimitMaxRequests,
    now = Date.now()
  } = {}
) {
  const key = String(userKey || 'anonymous');
  const windowStart = now - windowMs;

  const existing = userTimestamps.get(key) || [];
  const recent = existing.filter((ts) => ts > windowStart);

  if (recent.length >= maxRequests) {
    const oldestInWindow = recent[0];
    const retryAfterMs = Math.max(0, oldestInWindow + windowMs - now);
    userTimestamps.set(key, recent);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000))
    };
  }

  recent.push(now);
  userTimestamps.set(key, recent);

  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - recent.length),
    retryAfterSeconds: 0
  };
}

/**
 * Mengosongkan state rate limit (berguna untuk pengujian unit atau pembersihan berkala).
 */
export function resetRateLimits() {
  userTimestamps.clear();
}
