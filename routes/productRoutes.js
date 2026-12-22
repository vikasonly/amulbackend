const express = require('express');
const c = require('../controllers/productController');
const r = express.Router();
r.get('/', c.list);
r.get('/:id', c.getOne);
r.post('/', c.create);
module.exports = r;
