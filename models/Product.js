const mongoose = require('mongoose');

const ProductSchema = new mongoose.Schema({
  catalogId: { type: String, unique: true, sparse: true },
  name: { type: String, required: true },
  price: { type: Number, required: true },
  image: String,
  description: String,
  category: String,
  isActive: { type: Boolean, default: true },
  stock: { type: Number, default: 0 },
  hasLimitedStock: { type: Boolean, default: true }
}, { timestamps: true });

module.exports = mongoose.model('Product', ProductSchema);
