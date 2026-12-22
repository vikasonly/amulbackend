const Product = require('../models/Product');

exports.list = async (req, res, next) => {
  try { res.json(await Product.find({ isActive: true })); }
  catch (e) { next(e); }
};
exports.getOne = async (req, res, next) => {
  try { const p = await Product.findById(req.params.id); if (!p) return res.status(404).json({ error: 'Not found' }); res.json(p); }
  catch (e) { next(e); }
};
exports.create = async (req, res, next) => {
  try { res.status(201).json(await Product.create(req.body)); }
  catch (e) { next(e); }
};
