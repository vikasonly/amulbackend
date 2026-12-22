const mongoose = require('mongoose');
const CommissionSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  fromUser: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order' },
  level: { type: Number, required: true },
  percent: { type: Number, required: true },
  amount: { type: Number, required: true },
  status: { type: String, default: 'pending' }
}, { timestamps: true });
CommissionSchema.index({ orderId: 1, level: 1 }, { unique: true, partialFilterExpression: { orderId: { $exists: true } } });
module.exports = mongoose.model('Commission', CommissionSchema);
