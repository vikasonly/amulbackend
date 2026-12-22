const express = require('express');
const c = require('../controllers/bankController');
const auth = require('../middleware/authMiddleware');
const r = express.Router();
r.get('/me', auth, c.getMine);
r.post('/', auth, c.saveMine);
r.put('/', auth, c.saveMine);
module.exports = r;
