const express = require('express');
const c = require('../controllers/paymentController');
const recharge = require('../controllers/rechargeController');
const auth = require('../middleware/authMiddleware');
const r = express.Router();
r.post('/create-order', auth, c.createOrder);
r.post('/verify', auth, c.verify);
r.get('/mine', auth, recharge.mine);
module.exports = r;
