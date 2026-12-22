const { v4: uuidv4 } = require('uuid');
const Product = require('../models/Product');
const Order = require('../models/Order');

exports.guestCreate = async (req, res, next) => {
  try {
    const { productId, quantity, guestName, guestEmail, guestPhone, address } = req.body;
    if (!guestName || !guestPhone || !address) return res.status(400).json({ error: 'Missing customer details' });
    const q = Math.max(1, parseInt(quantity, 10) || 1);
    const product = await Product.findById(productId);
    if (!product || !product.isActive) return res.status(400).json({ error: 'Invalid product' });
    if (product.stock < q) return res.status(400).json({ error: 'Insufficient stock' });
    const total = product.price * q;
    const order = await Order.create({
      orderId: uuidv4(),
      productId: product._id,
      productName: product.name,
      productPrice: product.price,
      quantity: q,
      totalAmount: total,
      status: 'Pending',
      paymentStatus: 'Pending',
      guestName, guestEmail, guestPhone, address
    });
    res.status(201).json(order);
  } catch (e) { next(e); }
};

exports.guestGet = async (req, res, next) => {
  try {
    const order = await Order.findOne({ orderId: req.params.orderId });
    if (!order) return res.status(404).json({ error: 'Not found' });
    res.json(order);
  } catch (e) { next(e); }
};
