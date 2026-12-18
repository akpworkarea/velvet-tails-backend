
// import dns from "node:dns";


// // Configure DNS before MongoDB connection
// dns.setServers(["8.8.8.8", "1.1.1.1"]);

// import express from "express";
// import 'dotenv/config';
// import crypto from 'crypto';
// import newsletterRoutes from './routes/newsletter.js';
// import cors from 'cors';
// import cookieParser from 'cookie-parser';
// import helmet from 'helmet';
// import 'express-async-errors';
// import morgan from 'morgan';
// import mongoose from 'mongoose';


// import connectDB from './config/database.js';
// import { globalLimiter, authLimiter, adminLimiter, apiLimiter } from './middleware/rateLimiter.js';
// import authRoutes from './routes/auth.js';
// import productRoutes from './routes/products.js';
// import orderRoutes from './routes/orders.js';
// import paymentRoutes from './routes/payments.js';
// import adminRoutes from './routes/admin.js';
// import discountRoutes from './routes/discounts.js';
// import catalogRoutes from './routes/catalog.js';
// import adminCatalogRoutes from './routes/adminCatalog.js';
// import adminVariantRoutes from './routes/adminVariants.js';
// import adminReviewRoutes from './routes/adminReviews.js';
// import cartRoutes from './routes/cart.js';
// import collectionRoutes from './routes/collections.js';
// import contentRoutes from './routes/content.js';
// import searchRoutes from './routes/search.js';
// import waitlistRoutes from './routes/waitlist.js';
// import contactRoutes from './routes/contact.js';
// import trackRoutes from './routes/track.js';
// import accountRoutes from './routes/account.js';
// import adminCollectionRoutes from './routes/adminCollections.js';
// import adminBannerRoutes from './routes/adminBanners.js';
// import { contactAdmin, waitlistAdmin } from './routes/adminSupport.js';
// import wishlistRoutes from './routes/wishlist.js';
// import { productReviewRoutes, myReviewRoutes } from './routes/reviews.js';
// import { authenticate, requireAdmin } from './middleware/auth.js';
// // Shiprocket tracking via cron job (jobs/shiprocketTrackingCron.js)
// import './jobs/shiprocketTrackingCron.js';
// import './cron.js';



// const app = express();
// let server;


// app.use(express.json({ limit: '10mb' }));
// app.use(express.urlencoded({ extended: true }));

// app.use(cookieParser());

// // Configure Helmet security headers
// app.use(helmet({
//   contentSecurityPolicy: {
//     directives: {
//       defaultSrc: ["'self'"],
//       styleSrc: ["'self'", "'unsafe-inline'"],
//       scriptSrc: ["'self'"],
//       imgSrc: ["'self'", "data:", "https://res.cloudinary.com"],
//     },
//   },
//   crossOriginEmbedderPolicy: false, // Required for PayU integration
//   hsts: {
//     maxAge: 31536000,
//     includeSubDomains: true,
//     preload: true
//   }
// }));

// if (process.env.NODE_ENV === 'development') {
//   app.use(morgan('dev'));
// } else {
//   app.use(morgan('combined'));
// }


// // Validate critical environment variables in production
// if (process.env.NODE_ENV === 'production') {
//   // Critical variables that MUST be set
//   const criticalVars = ['MONGO_URI', 'PAYU_MERCHANT_KEY', 'PAYU_MERCHANT_SALT'];
//   const missing = criticalVars.filter(varName => !process.env[varName]);

//   if (missing.length > 0) {
//     throw new Error(`CRITICAL: Missing required environment variables in production: ${missing.join(', ')}`);
//   }

//   // Warn about URLs but don't fail (can be set after initial deployment)
//   if (!process.env.FRONTEND_URL) {
//     console.warn('WARNING: FRONTEND_URL not set. CORS and payment redirects may not work correctly.');
//     console.warn('Set this to your frontend domain after deployment.');
//   }
//   if (!process.env.BACKEND_URL) {
//     console.warn('WARNING: BACKEND_URL not set. PayU payment callbacks may not work correctly.');
//     console.warn('Set this to your backend domain after deployment.');
//   }
// }

// // CORS configuration
// const FRONT = process.env.FRONTEND_URL || 'http://localhost:5173';

// const corsOptions = {
//   origin: process.env.NODE_ENV === 'production'
//     ? FRONT  // Production: only allow the exact frontend URL from env
//     : [      // Development: allow multiple localhost ports for flexibility
//       'http://localhost:5173',
//       'http://localhost:5174',
//       FRONT
//     ],
//   credentials: true,
//   optionsSuccessStatus: 200
// };

// app.use(cors(corsOptions));


// app.use(express.static('public'));

// // Add request ID tracking for better debugging
// app.use((req, res, next) => {
//   req.id = crypto.randomUUID();
//   res.setHeader('X-Request-ID', req.id);
//   next();
// });

// // Always enable trust proxy - needed for Render and other PaaS deployments
// app.set('trust proxy', 1);



// // Apply rate limiters
// app.use(globalLimiter);  // Global rate limit for all routes

// // Apply specific rate limiters to route groups
// app.use('/api/auth', authLimiter, authRoutes);
// app.use('/api/catalog', apiLimiter, catalogRoutes);        // animals / categories / mega-menu tree
// app.use('/api/products', apiLimiter, productReviewRoutes);  // /:id/reviews... (before the products router)
// app.use('/api/products', apiLimiter, productRoutes);
// app.use('/api/reviews', apiLimiter, myReviewRoutes);
// app.use('/api/cart', apiLimiter, cartRoutes);
// app.use('/api/wishlist', apiLimiter, wishlistRoutes);
// app.use('/api/collections', apiLimiter, collectionRoutes);
// app.use('/api/content', apiLimiter, contentRoutes);
// app.use('/api/search', apiLimiter, searchRoutes);
// app.use('/api/waitlist', apiLimiter, waitlistRoutes);
// app.use('/api/contact', apiLimiter, contactRoutes);
// app.use('/api/track', apiLimiter, trackRoutes);
// app.use('/api/account', apiLimiter, accountRoutes);
// app.use('/api/discounts', apiLimiter, discountRoutes); // Public discounts endpoint
// app.use('/api/newsletter', apiLimiter, newsletterRoutes);
// app.use('/api/orders', orderRoutes);
// app.use('/api/payments', paymentRoutes);
// app.use('/api/admin/catalog', adminLimiter, authenticate, requireAdmin, adminCatalogRoutes); // must come before /api/admin
// app.use('/api/admin/reviews', adminLimiter, authenticate, requireAdmin, adminReviewRoutes);
// app.use('/api/admin/collections', adminLimiter, authenticate, requireAdmin, adminCollectionRoutes);
// app.use('/api/admin/banners', adminLimiter, authenticate, requireAdmin, adminBannerRoutes);
// app.use('/api/admin/contact', adminLimiter, authenticate, requireAdmin, contactAdmin);
// app.use('/api/admin/waitlist', adminLimiter, authenticate, requireAdmin, waitlistAdmin);
// app.use('/api/admin/products/:productId/variants', adminLimiter, authenticate, requireAdmin, adminVariantRoutes);
// app.use('/api/admin', adminLimiter, adminRoutes);

// app.get('/api/ping', (req, res) => res.json({ ok: true, time: new Date() }));

// app.get('/api/health', async (req, res) => {
//   const checks = {
//     mongodb: mongoose.connection.readyState === 1,
//   };

//   const allHealthy = Object.values(checks).every(v => v === true);

//   const health = {
//     status: allHealthy ? 'OK' : 'DEGRADED',
//     timestamp: new Date(),
//     uptime: process.uptime(),
//     mongodb: checks.mongodb ? 'connected' : 'disconnected',
//     environment: process.env.NODE_ENV || 'development'
//   };

//   res.status(allHealthy ? 200 : 503).json(health);
// });

// // 404 handler for undefined routes
// app.use((req, res, next) => {
//   res.status(404).json({
//     error: 'Not Found',
//     message: `Cannot ${req.method} ${req.path}`,
//     path: req.path
//   });
// });

// // Error handler
// app.use((err, req, res, next) => {
//   // Log error with request ID
//   console.error(`[${req.id || 'unknown'}] Error:`, process.env.NODE_ENV === 'development' ? err : err.message);

//   const status = err.statusCode || err.status || 500;
//   const message = process.env.NODE_ENV === 'production'
//     ? (status < 500 ? err.message : 'Internal server error')
//     : err.message;

//   res.status(status).json({
//     error: message,
//     requestId: req.id
//   });
// });

// // Server configuration
// const PORT = process.env.PORT || 5000;

// // Connect to database and start server
// connectDB()
//   .then(() => {
//     server = app.listen(PORT, () => {
//       console.log(`Server running on http://localhost:${PORT}`);
//       console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
//     });
//   })
//   .catch(err => {
//     console.error('Failed to start server:', err.message);
//     process.exit(1);
//   });






// // Process error handlers
// process.on('uncaughtException', (err) => {
//   console.error('UNCAUGHT EXCEPTION! Shutting down...');
//   console.error(err.name, err.message);
//   process.exit(1);
// });

// process.on('unhandledRejection', (err) => {
//   console.error('UNHANDLED REJECTION! Shutting down...');
//   console.error(err.name, err.message);
//   if (server) {
//     server.close(() => {
//       process.exit(1);
//     });
//   } else {
//     process.exit(1);
//   }
// });

// const gracefulShutdown = async (signal) => {
//   console.log(`\n Received ${signal}. Shutting down gracefully...`);

//   if (server) {
//     server.close(() => {
//       console.log('✓ HTTP server closed');
//     });
//   }

//   try {
//     await mongoose.connection.close(false);
//     console.log('✓ MongoDB connection closed');
//     process.exit(0);
//   } catch (err) {
//     console.error('✗ Error during shutdown:', err);
//     process.exit(1);
//   }
// };

// process.on('SIGINT', gracefulShutdown);
// process.on('SIGTERM', gracefulShutdown);



// comment out the following line once done with google ai studio

import dns from "node:dns";

// Configure DNS before MongoDB connection
dns.setServers(["8.8.8.8", "1.1.1.1"]);

import express from "express";
import 'dotenv/config';
import crypto from 'crypto';
import newsletterRoutes from './routes/newsletter.js';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import 'express-async-errors';
import morgan from 'morgan';
import mongoose from 'mongoose';

import connectDB from './config/database.js';
import { markInterruptedImports } from './utils/bulkImport/recover.js'; // ADDED: marks imports cut off by a restart
import { globalLimiter, authLimiter, adminLimiter, apiLimiter } from './middleware/rateLimiter.js';
import authRoutes from './routes/auth.js';
import productRoutes from './routes/products.js';
import orderRoutes from './routes/orders.js';
import paymentRoutes from './routes/payments.js';
import adminRoutes from './routes/admin.js';
import discountRoutes from './routes/discounts.js';
import catalogRoutes from './routes/catalog.js';
import adminCatalogRoutes from './routes/adminCatalog.js';
import adminVariantRoutes from './routes/adminVariants.js';
import adminReviewRoutes from './routes/adminReviews.js';
import cartRoutes from './routes/cart.js';
import collectionRoutes from './routes/collections.js';
import contentRoutes from './routes/content.js';
import searchRoutes from './routes/search.js';
import waitlistRoutes from './routes/waitlist.js';
import contactRoutes from './routes/contact.js';
import trackRoutes from './routes/track.js';
import accountRoutes from './routes/account.js';
import adminCollectionRoutes from './routes/adminCollections.js';
import adminBannerRoutes from './routes/adminBanners.js';
import adminImportRoutes from './routes/adminImport.js';
import { contactAdmin, waitlistAdmin } from './routes/adminSupport.js';
import wishlistRoutes from './routes/wishlist.js';
import { productReviewRoutes, myReviewRoutes } from './routes/reviews.js';
import { authenticate, requireAdmin } from './middleware/auth.js';
// Shiprocket tracking via cron job (jobs/shiprocketTrackingCron.js)
import './jobs/shiprocketTrackingCron.js';
import './cron.js';

const app = express();
let server;

const isProduction = process.env.NODE_ENV === 'production';

// Always enable trust proxy - needed for Render and other PaaS deployments
app.set('trust proxy', 1);

// Validate critical environment variables in production
if (isProduction) {
  // Critical variables that MUST be set
  const criticalVars = ['MONGO_URI', 'PAYU_MERCHANT_KEY', 'PAYU_MERCHANT_SALT'];
  const missing = criticalVars.filter(varName => !process.env[varName]);

  if (missing.length > 0) {
    throw new Error(`CRITICAL: Missing required environment variables in production: ${missing.join(', ')}`);
  }

  // Warn about URLs but don't fail (can be set after initial deployment)
  if (!process.env.FRONTEND_URL) {
    console.warn('WARNING: FRONTEND_URL not set. CORS and payment redirects may not work correctly.');
    console.warn('Set this to your frontend domain after deployment.');
  }
  if (!process.env.BACKEND_URL) {
    console.warn('WARNING: BACKEND_URL not set. PayU payment callbacks may not work correctly.');
    console.warn('Set this to your backend domain after deployment.');
  }
}

/* =====================================================================
 * CORS  (single config, placed BEFORE everything else so that
 * preflight requests and error responses always get CORS headers)
 * ===================================================================== */

const FRONT = process.env.FRONTEND_URL || 'http://localhost:5173';

// Base allowed origins
const allowedOrigins = isProduction
  ? [FRONT] // Production: only the exact frontend URL from env
  : [       // Development: several localhost ports for flexibility
      'http://localhost:5173',
      'http://localhost:5174',
      FRONT,
    ];

// ---------------------------------------------------------------------
// >>> REMOVE LATER (GOOGLE AI STUDIO) - START of block 1 of 3 <<<
// Origins used by Google AI Studio preview. Delete this whole block
// (through the "END of block 1" marker) when you are done testing.
// By default these are only allowed outside production. To test against
// a deployed production backend, set ALLOW_AI_STUDIO=true in env
// (and remove that env var when finished).
// ---------------------------------------------------------------------
const AI_STUDIO_ORIGINS = [
  'http://localhost:3000',
  'https://ais-dev-kb4dyaxnzega3i5fgt3ocy-655039072169.asia-east1.run.app',
  'https://ais-pre-kb4dyaxnzega3i5fgt3ocy-655039072169.asia-east1.run.app',
];

if (!isProduction || process.env.ALLOW_AI_STUDIO === 'true') {
  allowedOrigins.push(...AI_STUDIO_ORIGINS);
}
// >>> REMOVE LATER (GOOGLE AI STUDIO) - END of block 1 of 3 <<<

// ---------------------------------------------------------------------
// >>> REMOVE LATER (GOOGLE AI STUDIO) - START of block 2 of 3 <<<
// Private Network Access preflight header. Only needed if the browser
// shows a "Private Network Access" error. Delete this whole block when
// you are done testing with AI Studio.
// ---------------------------------------------------------------------
app.use((req, res, next) => {
  if (
    req.headers['access-control-request-private-network'] &&
    (!isProduction || process.env.ALLOW_AI_STUDIO === 'true')
  ) {
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
  }
  next();
});
// >>> REMOVE LATER (GOOGLE AI STUDIO) - END of block 2 of 3 <<<

app.use(cors({
  origin: allowedOrigins,
  credentials: true,
  optionsSuccessStatus: 200,
}));

/* ===================================================================== */

// Add request ID tracking for better debugging
app.use((req, res, next) => {
  req.id = crypto.randomUUID();
  res.setHeader('X-Request-ID', req.id);
  next();
});

// Configure Helmet security headers
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      scriptSrc: ["'self'"],
      imgSrc: ["'self'", "data:", "https://res.cloudinary.com"],
    },
  },
  crossOriginEmbedderPolicy: false, // Required for PayU integration
  crossOriginResourcePolicy: { policy: 'cross-origin' }, // frontend is on another origin (logo/static files)
  hsts: {
    maxAge: 31536000,
    includeSubDomains: true,
    preload: true
  }
}));

if (process.env.NODE_ENV === 'development') {
  app.use(morgan('dev'));
} else {
  app.use(morgan('combined'));
}

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

app.use(express.static('public'));

// Apply rate limiters
app.use(globalLimiter);  // Global rate limit for all routes

// Apply specific rate limiters to route groups
app.use('/api/auth', authLimiter, authRoutes);
app.use('/api/catalog', apiLimiter, catalogRoutes);        // animals / categories / mega-menu tree
app.use('/api/products', apiLimiter, productReviewRoutes);  // /:id/reviews... (before the products router)
app.use('/api/products', apiLimiter, productRoutes);
app.use('/api/reviews', apiLimiter, myReviewRoutes);
app.use('/api/cart', apiLimiter, cartRoutes);
app.use('/api/wishlist', apiLimiter, wishlistRoutes);
app.use('/api/collections', apiLimiter, collectionRoutes);
app.use('/api/content', apiLimiter, contentRoutes);
app.use('/api/search', apiLimiter, searchRoutes);
app.use('/api/waitlist', apiLimiter, waitlistRoutes);
app.use('/api/contact', apiLimiter, contactRoutes);
app.use('/api/track', apiLimiter, trackRoutes);
app.use('/api/account', apiLimiter, accountRoutes);
app.use('/api/discounts', apiLimiter, discountRoutes); // Public discounts endpoint
app.use('/api/newsletter', apiLimiter, newsletterRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/admin/catalog', adminLimiter, authenticate, requireAdmin, adminCatalogRoutes); // must come before /api/admin
app.use('/api/admin/reviews', adminLimiter, authenticate, requireAdmin, adminReviewRoutes);
app.use('/api/admin/collections', adminLimiter, authenticate, requireAdmin, adminCollectionRoutes);
app.use('/api/admin/banners', adminLimiter, authenticate, requireAdmin, adminBannerRoutes);
app.use('/api/admin/import', adminLimiter, authenticate, requireAdmin, adminImportRoutes); // bulk product import (must come before /api/admin)
app.use('/api/admin/contact', adminLimiter, authenticate, requireAdmin, contactAdmin);
app.use('/api/admin/waitlist', adminLimiter, authenticate, requireAdmin, waitlistAdmin);
app.use('/api/admin/products/:productId/variants', adminLimiter, authenticate, requireAdmin, adminVariantRoutes);
app.use('/api/admin', adminLimiter, adminRoutes);

app.get('/api/ping', (req, res) => res.json({ ok: true, time: new Date() }));

app.get('/api/health', async (req, res) => {
  const checks = {
    mongodb: mongoose.connection.readyState === 1,
  };

  const allHealthy = Object.values(checks).every(v => v === true);

  const health = {
    status: allHealthy ? 'OK' : 'DEGRADED',
    timestamp: new Date(),
    uptime: process.uptime(),
    mongodb: checks.mongodb ? 'connected' : 'disconnected',
    environment: process.env.NODE_ENV || 'development'
  };

  res.status(allHealthy ? 200 : 503).json(health);
});

// 404 handler for undefined routes
app.use((req, res, next) => {
  res.status(404).json({
    error: 'Not Found',
    message: `Cannot ${req.method} ${req.path}`,
    path: req.path
  });
});

// Error handler
app.use((err, req, res, next) => {
  // Log error with request ID
  console.error(`[${req.id || 'unknown'}] Error:`, process.env.NODE_ENV === 'development' ? err : err.message);

  const status = err.statusCode || err.status || 500;
  const message = isProduction
    ? (status < 500 ? err.message : 'Internal server error')
    : err.message;

  res.status(status).json({
    error: message,
    requestId: req.id
  });
});

// Server configuration
const PORT = process.env.PORT || 5000;

// Connect to database and start server
connectDB()
  .then(async () => {
    await markInterruptedImports(); // ADDED: runs once at startup, before the server accepts requests
    server = app.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
      console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
    });
  })
  .catch(err => {
    console.error('Failed to start server:', err.message);
    process.exit(1);
  });

// Process error handlers
process.on('uncaughtException', (err) => {
  console.error('UNCAUGHT EXCEPTION! Shutting down...');
  console.error(err.name, err.message);
  process.exit(1);
});

process.on('unhandledRejection', (err, promise) => {
  // cloudinary 1.x (via its "q" promise library) emits this event BY HAND every time Cloudinary refuses a file,
  // even though the error was already returned to the caller (an admin gets a normal 400). It is a false alarm and
  // must never stop the server. Rejections of NATIVE promises (real bugs in our own code) still shut down as before.
  if (promise && !(promise instanceof Promise)) {
    console.warn('Ignored a non-native unhandled rejection (library noise):', err && err.message);
    return;
  }
  console.error('UNHANDLED REJECTION! Shutting down...');
  console.error(err && err.stack ? err.stack : `${err && err.name} ${err && err.message}`);
  if (server) {
    server.close(() => {
      process.exit(1);
    });
  } else {
    process.exit(1);
  }
});

const gracefulShutdown = async (signal) => {
  console.log(`\n Received ${signal}. Shutting down gracefully...`);

  if (server) {
    server.close(() => {
      console.log('✓ HTTP server closed');
    });
  }

  try {
    await mongoose.connection.close(false);
    console.log('✓ MongoDB connection closed');
    process.exit(0);
  } catch (err) {
    console.error('✗ Error during shutdown:', err);
    process.exit(1);
  }
};

process.on('SIGINT', gracefulShutdown);
process.on('SIGTERM', gracefulShutdown);

// ---------------------------------------------------------------------
// >>> REMOVE LATER (GOOGLE AI STUDIO) - block 3 of 3 <<<
// Not code: also delete the ALLOW_AI_STUDIO env variable from your
// .env / hosting dashboard (Render) once you remove blocks 1 and 2,
// and revert the 2 marked spots in routes/auth.js (cookie flags).
// ---------------------------------------------------------------------