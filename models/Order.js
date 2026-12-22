const mongoose = require('mongoose');

const OrderSchema = new mongoose.Schema({
  orderId: { type: String, required: true, unique: true, sparse: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  guestName: String,
  guestEmail: String,
  guestPhone: String,
  address: String,
  productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  productName: String,
  productPrice: Number,
  quantity: { type: Number, default: 1 },
  totalAmount: Number,
  status: { type: String, enum: ['Pending', 'Confirmed', 'Processing', 'Completed', 'Cancelled', 'Failed'], default: 'Pending' },
  paymentStatus: { type: String, enum: ['Pending', 'Paid', 'Failed', 'Cancelled'], default: 'Pending' },
  paymentRef: String,
  guestSessionId: String,
  stockReserved: { type: Boolean, default: false },
  stockReleased: { type: Boolean, default: false }
}, { timestamps: true });

module.exports = mongoose.model('Order', OrderSchema);
