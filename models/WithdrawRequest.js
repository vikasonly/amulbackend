const mongoose = require('mongoose');

const WithdrawRequestSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  amount: { type: Number, required: true },
  status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending', index: true },
  bankSnapshot: {
    realName: String,
    ifsc: String,
    accountMasked: String
  },
  note: { type: String, default: '' }
}, { timestamps: true });

module.exports = mongoose.model('WithdrawRequest', WithdrawRequestSchema);
