const mongoose = require('mongoose');

const PaymentTransactionSchema = new mongoose.Schema({
  receipt: { type: String, required: true, unique: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  type: { type: String, enum: ['product', 'recharge'], required: true },
  productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
  orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order' },
  rechargeRequestId: { type: mongoose.Schema.Types.ObjectId, ref: 'RechargeRequest' },
  productName: { type: String, required: true },
  quantity: { type: Number, default: 1 },
  amount: { type: Number, required: true },
  amountPaise: { type: Number, required: true },
  currency: { type: String, default: 'INR' },
  razorpayOrderId: { type: String, unique: true, sparse: true },
  razorpayPaymentId: { type: String, unique: true, sparse: true },
  paymentMethod: String,
  status: { type: String, enum: ['pending', 'paid', 'failed', 'cancelled'], default: 'pending', index: true },
  failureReason: String,
  paidAt: Date
}, { timestamps: true });

PaymentTransactionSchema.index({ userId: 1, createdAt: -1 });

module.exports = mongoose.model('PaymentTransaction', PaymentTransactionSchema);
