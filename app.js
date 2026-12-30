const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
require('dotenv').config();
const { connectDB } = require('./config/database');

const app = express();
const configuredOrigins = (process.env.CORS_ORIGIN || '').split(',').map(s => s.trim()).filter(Boolean);
const allowedOrigins = [...new Set([
  'https://amulfrontend-gilt.vercel.app',
  ...(process.env.NODE_ENV === 'production' ? [] : ['http://localhost:5500', 'http://127.0.0.1:5500']),
  ...configuredOrigins
])];
app.use(helmet());
app.use(cors({
  origin(origin, callback) {
    let isLocalDevelopmentOrigin = false;
    if (origin && process.env.NODE_ENV !== 'production') {
      try {
        const { hostname, protocol } = new URL(origin);
        isLocalDevelopmentOrigin = ['localhost', '127.0.0.1', '[::1]'].includes(hostname)
          && ['http:', 'https:'].includes(protocol);
      } catch {
        isLocalDevelopmentOrigin = false;
      }
    }

    callback(null, !origin || allowedOrigins.includes(origin) || isLocalDevelopmentOrigin);
  },
  credentials: true
}));
const cookieParser = require('cookie-parser');
app.use(cookieParser());
const paymentController = require('./controllers/paymentController');
app.post('/api/payment/webhook', express.raw({ type: 'application/json' }), paymentController.webhook);
app.post('/api/payments/webhook', express.raw({ type: 'application/json' }), paymentController.webhook);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(rateLimit({ windowMs: 15 * 60 * 1000, max: 300 }));

app.get('/', (req, res) => res.json({ status: 'ok' }));

app.use('/api/products', require('./routes/productRoutes'));
app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/payment', require('./routes/paymentRoutes'));
app.use('/api/payments', require('./routes/paymentRoutes'));
app.use('/api/orders', require('./routes/orderRoutes'));
app.use('/api/orders', require('./routes/guestOrderRoutes'));
app.use('/api/bank', require('./routes/bankRoutes'));
app.use('/api/withdraw', require('./routes/withdrawRoutes'));
app.use('/api/spin', require('./routes/spinRoutes'));
app.use('/api/recharge', require('./routes/rechargeRoutes'));
app.use('/api/profile', require('./routes/profileRoutes'));

app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: 'Server error' }); });

module.exports = app;

