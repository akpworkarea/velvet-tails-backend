// middleware/rateLimiter.js
import rateLimit from 'express-rate-limit';

const isProd = process.env.NODE_ENV === 'production';

// Production limits are real; outside production they are effectively off so load tests
// and local development aren't throttled. Every limit can be overridden via env.
const limit = (envKey, prodDefault) => {
  if (process.env[envKey]) return Number(process.env[envKey]);
  return isProd ? prodDefault : 1_000_000;
};

// 1. Global - applies to all routes (per IP)
export const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: limit('RATE_LIMIT_GLOBAL', 1000),
  message: 'Too many requests from this IP, please try again later.',
  standardHeaders: true,
  legacyHeaders: false,
});

// 2. Auth - strict for login/register (only failed attempts count)
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: limit('RATE_LIMIT_AUTH', 10),
  skipSuccessfulRequests: true,
  message: 'Too many authentication attempts, please try again after 15 minutes'
});

// 3. Admin
export const adminLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: limit('RATE_LIMIT_ADMIN', 300),
  message: 'Too many admin requests, please slow down'
});

// 4. Public API reads
export const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: limit('RATE_LIMIT_API', 300)
});

// 5. Sensitive public forms (forgot password, contact, guest order tracking): few requests per IP
const formLimiter = (envKey, prodMax, windowMin, message) => rateLimit({
  windowMs: windowMin * 60 * 1000,
  max: limit(envKey, prodMax),
  message: { error: message },
  standardHeaders: true,
  legacyHeaders: false
});

export const forgotPasswordLimiter = formLimiter('RATE_LIMIT_FORGOT', 5, 60, 'Too many reset requests. Please try again in an hour.');
export const contactLimiter = formLimiter('RATE_LIMIT_CONTACT', 5, 60, 'Too many messages. Please try again later.');
export const trackLimiter = formLimiter('RATE_LIMIT_TRACK', 20, 15, 'Too many tracking requests. Please try again in a few minutes.');
export const newsletterLimiter = formLimiter('RATE_LIMIT_NEWSLETTER', 10, 15, 'Too many newsletter requests. Please try again in a few minutes.');
