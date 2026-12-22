const express = require('express');
const c = require('../controllers/spinController');
const auth = require('../middleware/authMiddleware');
const r = express.Router();
r.post('/go', auth, c.go);
r.get('/mine', auth, c.mine);
module.exports = r;
