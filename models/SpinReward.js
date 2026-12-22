const mongoose = require('mongoose');

const SpinRewardSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  amount: { type: Number, required: true },
  spinDate: { type: String, required: true }
}, { timestamps: true });

SpinRewardSchema.index({ userId: 1, spinDate: 1 }, { unique: true });

module.exports = mongoose.model('SpinReward', SpinRewardSchema);
