const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const UserSchema = new mongoose.Schema({
  fullName: { type: String, required: true },
  mobileNumber: { type: String, required: true, unique: true, index: true },
  passwordHash: { type: String, required: true },
  accountStatus: { type: String, default: 'active' },
  isMobileVerified: { type: Boolean, default: false },
  lastLoginAt: Date,
  walletBalance: { type: Number, default: 0 },
  referralCode: { type: String, unique: true, index: true },
  referredBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
}, { timestamps: true });

UserSchema.methods.comparePassword = function(pw) {
  return bcrypt.compare(pw, this.passwordHash);
};

module.exports = mongoose.model('User', UserSchema);
