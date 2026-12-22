const mongoose = require('mongoose');
const SessionSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref:'User', required:true },
  refreshTokenHash: { type: String, required:true },
  expiresAt: { type: Date, required:true }
}, { timestamps: true });
module.exports = mongoose.model('Session', SessionSchema);
