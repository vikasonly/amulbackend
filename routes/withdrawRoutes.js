const express = require('express');
const c = require('../controllers/withdrawController');
const auth = require('../middleware/authMiddleware');
const r = express.Router();
r.post('/', auth, c.create);
r.get('/mine', auth, c.mine);
module.exports = r;
