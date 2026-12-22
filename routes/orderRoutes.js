const express = require('express');
const c = require('../controllers/orderController');
const auth = require('../middleware/authMiddleware');
const r = express.Router();
r.post('/', auth, c.create);
r.get('/my-orders', auth, c.myOrders);
r.get('/:id', auth, c.getOne);
module.exports = r;
