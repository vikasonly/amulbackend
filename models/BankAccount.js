const mongoose = require('mongoose');

const BankAccountSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  realName: { type: String, required: true },
  ifsc: { type: String, required: true },
  accountNumber: { type: String, required: true }
}, { timestamps: true });

BankAccountSchema.methods.toSafeJSON = function () {
  const acc = this.accountNumber || '';
  return {
    id: this._id,
    realName: this.realName,
    ifsc: this.ifsc,
    accountLast4: acc.slice(-4),
    accountMasked: acc.length > 4 ? 'XXXXXX' + acc.slice(-4) : acc,
    updatedAt: this.updatedAt
  };
};

module.exports = mongoose.model('BankAccount', BankAccountSchema);
