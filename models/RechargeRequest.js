const mongoose = require('mongoose');

const RechargeRequestSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  amount: { type: Number, required: true },
  currency: { type: String, default: 'INR' },
  razorpayOrderId: { type: String, unique: true, index: true },
  razorpayPaymentId: { type: String, default: '' },
  paymentMethod: String,
  status: { type: String, enum: ['pending', 'paid', 'failed', 'cancelled'], default: 'pending', index: true }
}, { timestamps: true });

// Unique index on razorpayPaymentId for paid/failed payments to prevent duplicate credits
RechargeRequestSchema.index(
  { razorpayPaymentId: 1 },
  { unique: true, partialFilterExpression: { razorpayPaymentId: { $ne: '' } } }
);

module.exports = mongoose.model('RechargeRequest', RechargeRequestSchema);
