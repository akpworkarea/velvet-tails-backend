import jwt from 'jsonwebtoken';
import User from '../models/User.js';

/** A token carries the user's tokenVersion at issue time. After a password change/reset the number moves on, so every older token (access AND refresh) is rejected. Tokens issued before this feature have no number and count as 0. */
export const isSessionRevoked = (payload, user) => (payload.tv ?? 0) !== (user.tokenVersion ?? 0);

/**
 * Like authenticate, but anonymous visitors are fine: sets req.user when a valid token is sent, otherwise carries on as a guest.
 */
export const optionalAuthenticate = async (req, res, next) => {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return next();
  try {
    const payload = jwt.verify(auth.split(' ')[1], process.env.JWT_ACCESS_SECRET);
    const user = await User.findById(payload.id);
    if (user && !isSessionRevoked(payload, user)) req.user = user;
  } catch { /* invalid/expired token: treat as guest */ }
  next();
};

// Middleware to verify access token and attach user to request
export const authenticate = async (req, res, next) => {
  try {
    const auth = req.headers.authorization;
    
    if (!auth) {
      return res.status(401).json({ error: 'Authorization header required. Please provide access token.' });
    }
    
    if (!auth.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Invalid authorization format. Use: Bearer <token>' });
    }
    
    const token = auth.split(' ')[1];
    
    if (!token) {
      return res.status(401).json({ error: 'Access token missing in authorization header' });
    }
    
    try {
      const payload = jwt.verify(token, process.env.JWT_ACCESS_SECRET);
      const user = await User.findById(payload.id);
      
      if (!user) {
        return res.status(401).json({ error: 'User account no longer exists. Please login again.' });
      }
      
      if (isSessionRevoked(payload, user)) {
        return res.status(401).json({ error: 'Your password was changed. Please login again.' });
      }

      req.user = user;  // Attach user to request
      next();  // Continue to route handler
    } catch (err) {
      if (err.name === 'TokenExpiredError') {
        return res.status(401).json({ error: 'Access token has expired. Please refresh your token.' });
      }
      if (err.name === 'JsonWebTokenError') {
        return res.status(401).json({ error: 'Invalid access token. Please login again.' });
      }
      return res.status(401).json({ error: 'Token verification failed. Please login again.' });
    }
  } catch (err) {
    console.error('Auth middleware error:', err);
    res.status(500).json({ error: 'Authentication service error. Please try again later.' });
  }
};

// Middleware to check if user is admin
export const requireAdmin = async (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required. Please login first.' });
  }
  
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Access denied. Admin privileges required for this action.' });
  }
  
  next();
};
