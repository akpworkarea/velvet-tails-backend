// import express from 'express';
// import User from '../models/User.js';
// import PendingRegistration from '../models/PendingRegistration.js';
// import bcrypt from 'bcryptjs';
// import jwt from 'jsonwebtoken';
// import crypto from 'crypto';
// import { authenticate, isSessionRevoked } from '../middleware/auth.js';
// import { forgotPasswordLimiter } from '../middleware/rateLimiter.js';
// import { normalizePhone } from '../utils/address.js';
// import { sendPasswordReset, sendPasswordChanged } from '../services/notifyEmails.js';
// import { sendVerificationEmail } from '../services/emailService.js';

// const router = express.Router();

// // Validate JWT secrets are set (critical for security)
// const JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET;
// const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET;

// if (!JWT_ACCESS_SECRET || !JWT_REFRESH_SECRET) {
//   throw new Error('CRITICAL: JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be set in environment variables');
// }

// const signAccess = (payload) => jwt.sign(payload, JWT_ACCESS_SECRET, { expiresIn: process.env.ACCESS_TOKEN_EXPIRES || '15m' });
// const signRefresh = (payload) => jwt.sign(payload, JWT_REFRESH_SECRET, { expiresIn: process.env.REFRESH_TOKEN_EXPIRES || '7d' });

// // helper to decide cookie flags based on environment
// const cookieOptions = () => {
//   const isProd = process.env.NODE_ENV === 'production';
//   return {
//     httpOnly: true,
//     sameSite: isProd ? 'none' : 'lax', // in prod with cross-site use 'none'
//     secure: isProd,                    // only true in production (requires HTTPS)
//     maxAge: 1000 * 60 * 60 * 24 * 7    // 7 days
//   };
// };

// /**
//  * POST /register
//  * Creates a pending registration and sends verification email.
//  * User is NOT added to DB until email is verified.
//  */
// router.post('/register', async (req, res) => {
//   try {
//     const { name, email, password } = req.body;

//     // Validate inputs
//     if (!name || name.trim().length < 2) {
//       return res.status(400).json({ error: 'Name must be at least 2 characters' });
//     }
//     if (!email || !password) {
//       return res.status(400).json({ error: 'Email and password required' });
//     }
//     if (password.length < 6) {
//       return res.status(400).json({ error: 'Password must be at least 6 characters' });
//     }

//     // Check if user already exists
//     const existingUser = await User.findOne({ email });
//     if (existingUser) {
//       return res.status(400).json({ error: 'An account with this email already exists. Please login.' });
//     }

//     // Check if pending registration exists
//     const existingPending = await PendingRegistration.findOne({ email });
//     if (existingPending) {
//       // Resend verification email
//       await sendVerificationEmail(email, name, existingPending.verificationToken);
//       return res.json({
//         message: 'Verification email resent. Please check your inbox.',
//         requiresVerification: true
//       });
//     }

//     // Hash password
//     const passwordHash = await bcrypt.hash(password, 10);

//     // Generate verification token
//     const verificationToken = PendingRegistration.generateToken();

//     // Create pending registration
//     await PendingRegistration.create({
//       name: name.trim(),
//       email,
//       passwordHash,
//       verificationToken
//     });

//     // Send verification email
//     await sendVerificationEmail(email, name, verificationToken);

//     res.status(201).json({
//       message: 'Registration successful! Please check your email to verify your account.',
//       requiresVerification: true
//     });
//   } catch (err) {
//     console.error('Register error:', err);

//     // Handle MongoDB duplicate key error (race condition)
//     if (err.code === 11000) {
//       return res.status(400).json({ error: 'An account with this email already exists.' });
//     }

//     // Handle mongoose validation errors
//     if (err.name === 'ValidationError') {
//       const messages = Object.values(err.errors).map(e => e.message);
//       return res.status(400).json({ error: `Validation failed: ${messages.join(', ')}` });
//     }

//     res.status(500).json({ error: 'Failed to create account. Please try again later.' });
//   }
// });

// /**
//  * GET /verify-email/:token
//  * Verifies email and creates the actual user account.
//  */
// router.get(['/verify-email', '/verify-email/:token'], async (req, res) => {
//   try {
//     const token = req.params.token || req.query.token;

//     if (!token) {
//       return res.status(400).json({ error: 'Verification token is required' });
//     }

//     // Find pending registration
//     const pending = await PendingRegistration.findOne({ verificationToken: token });

//     if (!pending) {
//       return res.status(400).json({ error: 'Invalid or expired verification link. Please register again.' });
//     }

//     // Check if user already exists (edge case)
//     const existingUser = await User.findOne({ email: pending.email });
//     if (existingUser) {
//       // Delete pending registration
//       await PendingRegistration.deleteOne({ _id: pending._id });
//       return res.status(400).json({ error: 'This email is already verified. Please login.' });
//     }

//     // Create the actual user
//     const user = await User.create({
//       name: pending.name,
//       email: pending.email,
//       passwordHash: pending.passwordHash // Already hashed
//     });

//     // Delete pending registration
//     await PendingRegistration.deleteOne({ _id: pending._id });

//     // Auto-login: generate tokens
//     const access = signAccess({ id: user._id, tv: user.tokenVersion || 0 });
//     const refresh = signRefresh({ id: user._id, tv: user.tokenVersion || 0 });

//     res.cookie('refreshToken', refresh, cookieOptions());
//     res.json({
//       message: 'Email verified successfully! You are now logged in.',
//       user: user.toJSON(),
//       accessToken: access,
//       verified: true
//     });
//   } catch (err) {
//     console.error('Verify email error:', err);
//     res.status(500).json({ error: 'Verification failed. Please try again later.' });
//   }
// });

// /**
//  * POST /resend-verification
//  * Resends verification email for pending registrations.
//  */
// router.post('/resend-verification', async (req, res) => {
//   try {
//     const { email } = req.body;

//     if (!email) {
//       return res.status(400).json({ error: 'Email is required' });
//     }

//     // Check if user already exists
//     const existingUser = await User.findOne({ email });
//     if (existingUser) {
//       return res.status(400).json({ error: 'This email is already verified. Please login.' });
//     }

//     // Find pending registration
//     const pending = await PendingRegistration.findOne({ email });
//     if (!pending) {
//       return res.status(400).json({ error: 'No pending registration found. Please register first.' });
//     }

//     // Generate new token
//     const newToken = PendingRegistration.generateToken();
//     pending.verificationToken = newToken;
//     pending.expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // Reset expiry
//     await pending.save();

//     // Send verification email
//     await sendVerificationEmail(email, pending.name, newToken);

//     res.json({ message: 'Verification email sent. Please check your inbox.' });
//   } catch (err) {
//     console.error('Resend verification error:', err);
//     res.status(500).json({ error: 'Failed to resend verification email. Please try again later.' });
//   }
// });

// router.post('/login', async (req, res) => {
//   try {
//     const { email, password } = req.body;

//     if (!email || !password) {
//       return res.status(400).json({ error: 'Email and password required' });
//     }

//     const user = await User.findOne({ email }).select('+passwordHash');
//     if (!user) {
//       // Check if there's a pending registration
//       const pending = await PendingRegistration.findOne({ email });
//       if (pending) {
//         return res.status(400).json({
//           error: 'Please verify your email first. Check your inbox for the verification link.',
//           requiresVerification: true,
//           email: email
//         });
//       }
//       return res.status(400).json({ error: 'Email not found' });
//     }

//     const ok = await user.comparePassword(password);
//     if (!ok) return res.status(400).json({ error: 'Invalid password' });

//     const access = signAccess({ id: user._id, tv: user.tokenVersion || 0 });
//     const refresh = signRefresh({ id: user._id, tv: user.tokenVersion || 0 });

//     res.cookie('refreshToken', refresh, cookieOptions());
//     res.json({ user, accessToken: access });
//   } catch (err) {
//     console.error('Login error:', err);
//     res.status(500).json({ error: 'Login service error. Please try again later.' });
//   }
// });

// router.post('/logout', async (req, res) => {
//   try {
//     // clear using same flags so browsers clear properly
//     const isProd = process.env.NODE_ENV === 'production';
//     res.clearCookie('refreshToken', {
//       httpOnly: true,
//       sameSite: isProd ? 'none' : 'lax',
//       secure: isProd
//     });
//     res.json({ ok: true, message: 'Logged out successfully' });
//   } catch (err) {
//     console.error('Logout error:', err);
//     res.status(500).json({ error: 'Logout failed. Please try again.' });
//   }
// });

// // refresh endpoint - reads refreshToken cookie and returns new access token
// router.post('/refresh', async (req, res) => {
//   try {
//     // prefer cookie; allow dev-only fallback from request body for debugging
//     const fromCookie = req.cookies?.refreshToken;
//     const fromBody = req.body?.refreshToken;
//     const token = fromCookie || (process.env.NODE_ENV !== 'production' ? fromBody : undefined);

//     if (process.env.NODE_ENV === 'development') {
//       console.log('POST /api/auth/refresh — cookiePresent=', !!fromCookie);
//     }

//     if (!token) {
//       return res.status(401).json({ error: 'Refresh token not found. Please login again.' });
//     }

//     try {
//       const payload = jwt.verify(token, JWT_REFRESH_SECRET);
//       const user = await User.findById(payload.id);
//       if (!user || isSessionRevoked(payload, user)) {
//         return res.status(401).json({ error: 'Session is no longer valid. Please login again.' });
//       }
//       const access = signAccess({ id: payload.id, tv: user.tokenVersion || 0 });
//       res.json({ accessToken: access });
//     } catch (e) {
//       console.error('Refresh token verify error:', e.message);

//       if (e.name === 'TokenExpiredError') {
//         return res.status(401).json({ error: 'Refresh token has expired. Please login again.' });
//       }
//       if (e.name === 'JsonWebTokenError') {
//         return res.status(401).json({ error: 'Invalid refresh token. Please login again.' });
//       }
//       return res.status(401).json({ error: 'Token refresh failed. Please login again.' });
//     }
//   } catch (err) {
//     console.error('Refresh handler error:', err);
//     res.status(500).json({ error: 'Token refresh service error. Please try again later.' });
//   }
// });


// const MIN_PASSWORD = 6;               // same rule as registration
// const RESET_MINUTES = 60;
// const sha256 = (v) => crypto.createHash('sha256').update(v).digest('hex');

// const startSession = (res, user) => {
//   const access = signAccess({ id: user._id, tv: user.tokenVersion || 0 });
//   res.cookie('refreshToken', signRefresh({ id: user._id, tv: user.tokenVersion || 0 }), cookieOptions());
//   return access;
// };

// /**
//  * POST /forgot-password  { email }
//  * Always answers the same way (never reveals whether an account exists).
//  */
// router.post('/forgot-password', forgotPasswordLimiter, async (req, res) => {
//   const generic = { message: 'If an account exists for that email, a password reset link is on its way.' };
//   try {
//     const email = String(req.body.email || '').trim().toLowerCase();
//     if (!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email address' });

//     const user = await User.findOne({ email });
//     if (user) {
//       const token = crypto.randomBytes(32).toString('hex');
//       user.passwordReset = { tokenHash: sha256(token), expiresAt: new Date(Date.now() + RESET_MINUTES * 60 * 1000) };
//       await user.save();
//       sendPasswordReset(user, token, RESET_MINUTES).catch((e) => console.error('Reset email failed:', e.message)); // not awaited: same response time either way
//     }
//     res.json(generic);
//   } catch (err) {
//     console.error('Forgot password error:', err);
//     res.status(500).json({ error: 'Could not process the request. Please try again later.' });
//   }
// });

// /**
//  * POST /reset-password  { token, password }
//  * One-time token (expires in 60 min). Signs the user in and signs every other session out.
//  */
// router.post('/reset-password', async (req, res) => {
//   try {
//     const { token, password } = req.body;
//     if (!token || typeof token !== 'string') return res.status(400).json({ error: 'Reset token is required' });
//     if (!password || String(password).length < MIN_PASSWORD) {
//       return res.status(400).json({ error: `Password must be at least ${MIN_PASSWORD} characters` });
//     }

//     const user = await User.findOne({
//       'passwordReset.tokenHash': sha256(token),
//       'passwordReset.expiresAt': { $gt: new Date() }
//     }).select('+passwordHash +passwordReset');
//     if (!user) return res.status(400).json({ error: 'This reset link is invalid or has expired. Please request a new one.' });

//     user.passwordHash = await bcrypt.hash(String(password), 10);   // hashed explicitly (the model hook skips values starting with "$2")
//     user.passwordReset = undefined;                                // single use
//     user.passwordChangedAt = new Date();
//     user.tokenVersion = (user.tokenVersion || 0) + 1;              // every older session (access + refresh tokens) stops working
//     await user.save();
//     sendPasswordChanged(user).catch((e) => console.error('Password-changed email failed:', e.message));

//     res.json({ message: 'Your password has been reset.', user: user.toJSON(), accessToken: startSession(res, user) });
//   } catch (err) {
//     console.error('Reset password error:', err);
//     res.status(500).json({ error: 'Could not reset the password. Please try again later.' });
//   }
// });

// /**
//  * POST /change-password  { currentPassword, newPassword }   (logged in)
//  * Other devices are signed out; this one continues with fresh tokens.
//  */
// router.post('/change-password', authenticate, async (req, res) => {
//   try {
//     const { currentPassword, newPassword } = req.body;
//     if (!currentPassword || !newPassword) return res.status(400).json({ error: 'Current and new password are required' });
//     if (String(newPassword).length < MIN_PASSWORD) return res.status(400).json({ error: `New password must be at least ${MIN_PASSWORD} characters` });

//     const user = await User.findById(req.user._id).select('+passwordHash');
//     if (!(await user.comparePassword(currentPassword))) return res.status(400).json({ error: 'Current password is incorrect' });
//     if (currentPassword === newPassword) return res.status(400).json({ error: 'New password must be different from the current one' });

//     user.passwordHash = await bcrypt.hash(String(newPassword), 10);
//     user.passwordChangedAt = new Date();
//     user.tokenVersion = (user.tokenVersion || 0) + 1;
//     await user.save();
//     sendPasswordChanged(user).catch((e) => console.error('Password-changed email failed:', e.message));

//     res.json({ message: 'Password changed.', accessToken: startSession(res, user) });
//   } catch (err) {
//     console.error('Change password error:', err);
//     res.status(500).json({ error: 'Could not change the password. Please try again later.' });
//   }
// });

// /** PATCH /me  { name?, phone? } */
// router.patch('/me', authenticate, async (req, res) => {
//   try {
//     const { name, phone } = req.body;
//     if (name !== undefined) {
//       const n = String(name).replace(/\s+/g, ' ').trim();
//       if (n.length < 2 || n.length > 50) return res.status(400).json({ error: 'Name must be 2-50 characters' });
//       req.user.name = n;
//     }
//     if (phone !== undefined) {
//       if (phone === '' || phone === null) req.user.phone = '';
//       else {
//         const p = normalizePhone(phone);
//         if (!p) return res.status(400).json({ error: 'Enter a valid 10-digit mobile number' });
//         req.user.phone = p;
//       }
//     }
//     await req.user.save();
//     res.json({ user: req.user });
//   } catch (err) {
//     console.error('Update profile error:', err);
//     res.status(500).json({ error: 'Could not update your profile. Please try again.' });
//   }
// });

// router.get('/me', authenticate, async (req, res) => {
//   try {
//     res.json({ user: req.user });
//   } catch (err) {
//     console.error('Get user profile error:', err);
//     res.status(500).json({ error: 'Failed to retrieve user profile. Please try again.' });
//   }
// });

// export default router;


//delete the above code and replace with the following
import express from 'express';
import User from '../models/User.js';
import PendingRegistration from '../models/PendingRegistration.js';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { authenticate, isSessionRevoked } from '../middleware/auth.js';
import { forgotPasswordLimiter } from '../middleware/rateLimiter.js';
import { normalizePhone } from '../utils/address.js';
import { sendPasswordReset, sendPasswordChanged } from '../services/notifyEmails.js';
import { sendVerificationEmail } from '../services/emailService.js';

const router = express.Router();

// Validate JWT secrets are set (critical for security)
const JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET;
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET;

if (!JWT_ACCESS_SECRET || !JWT_REFRESH_SECRET) {
  throw new Error('CRITICAL: JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be set in environment variables');
}

const signAccess = (payload) => jwt.sign(payload, JWT_ACCESS_SECRET, { expiresIn: process.env.ACCESS_TOKEN_EXPIRES || '15m' });
const signRefresh = (payload) => jwt.sign(payload, JWT_REFRESH_SECRET, { expiresIn: process.env.REFRESH_TOKEN_EXPIRES || '7d' });

// helper to decide cookie flags based on environment
// >>> REMOVE LATER (GOOGLE AI STUDIO) - block A of 2 <<<
// When ALLOW_AI_STUDIO=true the frontend runs on another HTTPS site (AI Studio
// preview), so the refresh cookie must be SameSite=None; Secure even in dev.
// When you finish with AI Studio: delete the next line and use only `isProd`
// below (replace `crossSite()` with the original NODE_ENV check in cookieOptions and /logout).
const crossSite = () => process.env.NODE_ENV === 'production' || process.env.ALLOW_AI_STUDIO === 'true';
// >>> END REMOVE LATER (block A) <<<

const cookieOptions = () => {
  const isProd = crossSite(); // original: process.env.NODE_ENV === 'production'
  return {
    httpOnly: true,
    sameSite: isProd ? 'none' : 'lax', // cross-site (prod / AI Studio) needs 'none'
    secure: isProd,                    // 'none' requires HTTPS (Secure)
    maxAge: 1000 * 60 * 60 * 24 * 7    // 7 days
  };
};

/**
 * POST /register
 * Creates a pending registration and sends verification email.
 * User is NOT added to DB until email is verified.
 */
router.post('/register', async (req, res) => {
  try {
    const { name, email, password } = req.body;

    // Validate inputs
    if (!name || name.trim().length < 2) {
      return res.status(400).json({ error: 'Name must be at least 2 characters' });
    }
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password required' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }

    // Check if user already exists
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(400).json({ error: 'An account with this email already exists. Please login.' });
    }

    // Check if pending registration exists
    const existingPending = await PendingRegistration.findOne({ email });
    if (existingPending) {
      // Resend verification email
      await sendVerificationEmail(email, name, existingPending.verificationToken);
      return res.json({
        message: 'Verification email resent. Please check your inbox.',
        requiresVerification: true
      });
    }

    // Hash password
    const passwordHash = await bcrypt.hash(password, 10);

    // Generate verification token
    const verificationToken = PendingRegistration.generateToken();

    // Create pending registration
    await PendingRegistration.create({
      name: name.trim(),
      email,
      passwordHash,
      verificationToken
    });

    // Send verification email
    await sendVerificationEmail(email, name, verificationToken);

    res.status(201).json({
      message: 'Registration successful! Please check your email to verify your account.',
      requiresVerification: true
    });
  } catch (err) {
    console.error('Register error:', err);

    // Handle MongoDB duplicate key error (race condition)
    if (err.code === 11000) {
      return res.status(400).json({ error: 'An account with this email already exists.' });
    }

    // Handle mongoose validation errors
    if (err.name === 'ValidationError') {
      const messages = Object.values(err.errors).map(e => e.message);
      return res.status(400).json({ error: `Validation failed: ${messages.join(', ')}` });
    }

    res.status(500).json({ error: 'Failed to create account. Please try again later.' });
  }
});

/**
 * GET /verify-email/:token
 * Verifies email and creates the actual user account.
 */
router.get(['/verify-email', '/verify-email/:token'], async (req, res) => {
  try {
    const token = req.params.token || req.query.token;

    if (!token) {
      return res.status(400).json({ error: 'Verification token is required' });
    }

    // Find pending registration
    const pending = await PendingRegistration.findOne({ verificationToken: token });

    if (!pending) {
      return res.status(400).json({ error: 'Invalid or expired verification link. Please register again.' });
    }

    // Check if user already exists (edge case)
    const existingUser = await User.findOne({ email: pending.email });
    if (existingUser) {
      // Delete pending registration
      await PendingRegistration.deleteOne({ _id: pending._id });
      return res.status(400).json({ error: 'This email is already verified. Please login.' });
    }

    // Create the actual user
    const user = await User.create({
      name: pending.name,
      email: pending.email,
      passwordHash: pending.passwordHash // Already hashed
    });

    // Delete pending registration
    await PendingRegistration.deleteOne({ _id: pending._id });

    // Auto-login: generate tokens
    const access = signAccess({ id: user._id, tv: user.tokenVersion || 0 });
    const refresh = signRefresh({ id: user._id, tv: user.tokenVersion || 0 });

    res.cookie('refreshToken', refresh, cookieOptions());
    res.json({
      message: 'Email verified successfully! You are now logged in.',
      user: user.toJSON(),
      accessToken: access,
      verified: true
    });
  } catch (err) {
    console.error('Verify email error:', err);
    res.status(500).json({ error: 'Verification failed. Please try again later.' });
  }
});

/**
 * POST /resend-verification
 * Resends verification email for pending registrations.
 */
router.post('/resend-verification', async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({ error: 'Email is required' });
    }

    // Check if user already exists
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(400).json({ error: 'This email is already verified. Please login.' });
    }

    // Find pending registration
    const pending = await PendingRegistration.findOne({ email });
    if (!pending) {
      return res.status(400).json({ error: 'No pending registration found. Please register first.' });
    }

    // Generate new token
    const newToken = PendingRegistration.generateToken();
    pending.verificationToken = newToken;
    pending.expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // Reset expiry
    await pending.save();

    // Send verification email
    await sendVerificationEmail(email, pending.name, newToken);

    res.json({ message: 'Verification email sent. Please check your inbox.' });
  } catch (err) {
    console.error('Resend verification error:', err);
    res.status(500).json({ error: 'Failed to resend verification email. Please try again later.' });
  }
});

router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password required' });
    }

    const user = await User.findOne({ email }).select('+passwordHash');
    if (!user) {
      // Check if there's a pending registration
      const pending = await PendingRegistration.findOne({ email });
      if (pending) {
        return res.status(400).json({
          error: 'Please verify your email first. Check your inbox for the verification link.',
          requiresVerification: true,
          email: email
        });
      }
      return res.status(400).json({ error: 'Email not found' });
    }

    const ok = await user.comparePassword(password);
    if (!ok) return res.status(400).json({ error: 'Invalid password' });

    const access = signAccess({ id: user._id, tv: user.tokenVersion || 0 });
    const refresh = signRefresh({ id: user._id, tv: user.tokenVersion || 0 });

    res.cookie('refreshToken', refresh, cookieOptions());
    res.json({ user, accessToken: access });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Login service error. Please try again later.' });
  }
});

router.post('/logout', async (req, res) => {
  try {
    // clear using same flags so browsers clear properly
    // >>> REMOVE LATER (GOOGLE AI STUDIO) - block B of 2: revert to process.env.NODE_ENV === 'production' <<<
    const isProd = crossSite();
    res.clearCookie('refreshToken', {
      httpOnly: true,
      sameSite: isProd ? 'none' : 'lax',
      secure: isProd
    });
    res.json({ ok: true, message: 'Logged out successfully' });
  } catch (err) {
    console.error('Logout error:', err);
    res.status(500).json({ error: 'Logout failed. Please try again.' });
  }
});

// refresh endpoint - reads refreshToken cookie and returns new access token
router.post('/refresh', async (req, res) => {
  try {
    // prefer cookie; allow dev-only fallback from request body for debugging
    const fromCookie = req.cookies?.refreshToken;
    const fromBody = req.body?.refreshToken;
    const token = fromCookie || (process.env.NODE_ENV !== 'production' ? fromBody : undefined);

    if (process.env.NODE_ENV === 'development') {
      console.log('POST /api/auth/refresh — cookiePresent=', !!fromCookie);
    }

    if (!token) {
      return res.status(401).json({ error: 'Refresh token not found. Please login again.' });
    }

    try {
      const payload = jwt.verify(token, JWT_REFRESH_SECRET);
      const user = await User.findById(payload.id);
      if (!user || isSessionRevoked(payload, user)) {
        return res.status(401).json({ error: 'Session is no longer valid. Please login again.' });
      }
      const access = signAccess({ id: payload.id, tv: user.tokenVersion || 0 });
      res.json({ accessToken: access });
    } catch (e) {
      console.error('Refresh token verify error:', e.message);

      if (e.name === 'TokenExpiredError') {
        return res.status(401).json({ error: 'Refresh token has expired. Please login again.' });
      }
      if (e.name === 'JsonWebTokenError') {
        return res.status(401).json({ error: 'Invalid refresh token. Please login again.' });
      }
      return res.status(401).json({ error: 'Token refresh failed. Please login again.' });
    }
  } catch (err) {
    console.error('Refresh handler error:', err);
    res.status(500).json({ error: 'Token refresh service error. Please try again later.' });
  }
});


const MIN_PASSWORD = 6;               // same rule as registration
const RESET_MINUTES = 60;
const sha256 = (v) => crypto.createHash('sha256').update(v).digest('hex');

const startSession = (res, user) => {
  const access = signAccess({ id: user._id, tv: user.tokenVersion || 0 });
  res.cookie('refreshToken', signRefresh({ id: user._id, tv: user.tokenVersion || 0 }), cookieOptions());
  return access;
};

/**
 * POST /forgot-password  { email }
 * Always answers the same way (never reveals whether an account exists).
 */
router.post('/forgot-password', forgotPasswordLimiter, async (req, res) => {
  const generic = { message: 'If an account exists for that email, a password reset link is on its way.' };
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email address' });

    const user = await User.findOne({ email });
    if (user) {
      const token = crypto.randomBytes(32).toString('hex');
      user.passwordReset = { tokenHash: sha256(token), expiresAt: new Date(Date.now() + RESET_MINUTES * 60 * 1000) };
      await user.save();
      sendPasswordReset(user, token, RESET_MINUTES).catch((e) => console.error('Reset email failed:', e.message)); // not awaited: same response time either way
    }
    res.json(generic);
  } catch (err) {
    console.error('Forgot password error:', err);
    res.status(500).json({ error: 'Could not process the request. Please try again later.' });
  }
});

/**
 * POST /reset-password  { token, password }
 * One-time token (expires in 60 min). Signs the user in and signs every other session out.
 */
router.post('/reset-password', async (req, res) => {
  try {
    const { token, password } = req.body;
    if (!token || typeof token !== 'string') return res.status(400).json({ error: 'Reset token is required' });
    if (!password || String(password).length < MIN_PASSWORD) {
      return res.status(400).json({ error: `Password must be at least ${MIN_PASSWORD} characters` });
    }

    const user = await User.findOne({
      'passwordReset.tokenHash': sha256(token),
      'passwordReset.expiresAt': { $gt: new Date() }
    }).select('+passwordHash +passwordReset');
    if (!user) return res.status(400).json({ error: 'This reset link is invalid or has expired. Please request a new one.' });

    user.passwordHash = await bcrypt.hash(String(password), 10);   // hashed explicitly (the model hook skips values starting with "$2")
    user.passwordReset = undefined;                                // single use
    user.passwordChangedAt = new Date();
    user.tokenVersion = (user.tokenVersion || 0) + 1;              // every older session (access + refresh tokens) stops working
    await user.save();
    sendPasswordChanged(user).catch((e) => console.error('Password-changed email failed:', e.message));

    res.json({ message: 'Your password has been reset.', user: user.toJSON(), accessToken: startSession(res, user) });
  } catch (err) {
    console.error('Reset password error:', err);
    res.status(500).json({ error: 'Could not reset the password. Please try again later.' });
  }
});

/**
 * POST /change-password  { currentPassword, newPassword }   (logged in)
 * Other devices are signed out; this one continues with fresh tokens.
 */
router.post('/change-password', authenticate, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) return res.status(400).json({ error: 'Current and new password are required' });
    if (String(newPassword).length < MIN_PASSWORD) return res.status(400).json({ error: `New password must be at least ${MIN_PASSWORD} characters` });

    const user = await User.findById(req.user._id).select('+passwordHash');
    if (!(await user.comparePassword(currentPassword))) return res.status(400).json({ error: 'Current password is incorrect' });
    if (currentPassword === newPassword) return res.status(400).json({ error: 'New password must be different from the current one' });

    user.passwordHash = await bcrypt.hash(String(newPassword), 10);
    user.passwordChangedAt = new Date();
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();
    sendPasswordChanged(user).catch((e) => console.error('Password-changed email failed:', e.message));

    res.json({ message: 'Password changed.', accessToken: startSession(res, user) });
  } catch (err) {
    console.error('Change password error:', err);
    res.status(500).json({ error: 'Could not change the password. Please try again later.' });
  }
});

/** PATCH /me  { name?, phone? } */
router.patch('/me', authenticate, async (req, res) => {
  try {
    const { name, phone } = req.body;
    if (name !== undefined) {
      const n = String(name).replace(/\s+/g, ' ').trim();
      if (n.length < 2 || n.length > 50) return res.status(400).json({ error: 'Name must be 2-50 characters' });
      req.user.name = n;
    }
    if (phone !== undefined) {
      if (phone === '' || phone === null) req.user.phone = '';
      else {
        const p = normalizePhone(phone);
        if (!p) return res.status(400).json({ error: 'Enter a valid 10-digit mobile number' });
        req.user.phone = p;
      }
    }
    await req.user.save();
    res.json({ user: req.user });
  } catch (err) {
    console.error('Update profile error:', err);
    res.status(500).json({ error: 'Could not update your profile. Please try again.' });
  }
});

router.get('/me', authenticate, async (req, res) => {
  try {
    res.json({ user: req.user });
  } catch (err) {
    console.error('Get user profile error:', err);
    res.status(500).json({ error: 'Failed to retrieve user profile. Please try again.' });
  }
});

export default router;