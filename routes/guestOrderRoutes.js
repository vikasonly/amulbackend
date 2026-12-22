const express = require('express');
const c = require('../controllers/guestOrderController');
const r = express.Router();
r.post('/guest', c.guestCreate);
r.get('/guest/:orderId', c.guestGet);
module.exports = r;
