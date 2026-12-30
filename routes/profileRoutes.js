const express = require('express');
const c = require('../controllers/profileController');
const auth = require('../middleware/authMiddleware');
const r = express.Router();
r.get('/', auth, c.getProfile);
module.exports = r;

