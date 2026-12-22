const User = require('../models/User');
const BankAccount = require('../models/BankAccount');
const WithdrawRequest = require('../models/WithdrawRequest');

exports.create = async (req, res, next) => {
  try {
    const amount = Math.floor(Number(req.body.amount));
    if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ error: 'Please enter points to redeem' });
    const bank = await BankAccount.findOne({ userId: req.user.id });
    if (!bank) return res.status(400).json({ error: 'Please add a bank account first' });
    const user = await User.findById(req.user.id);
    if (!user) return res.status(401).json({ error: 'User not found' });
    const balance = Math.floor(Number(user.walletBalance || 0));
    if (amount > balance) return res.status(400).json({ error: 'Insufficient withdrawable balance' });
    const updated = await User.findOneAndUpdate(
      { _id: req.user.id, walletBalance: { $gte: amount } },
      { $inc: { walletBalance: -amount } },
      { new: true }
    );
    if (!updated) return res.status(400).json({ error: 'Insufficient withdrawable balance' });
    const request = await WithdrawRequest.create({
      userId: req.user.id,
      amount,
      status: 'pending',
      bankSnapshot: {
        realName: bank.realName,
        ifsc: bank.ifsc,
        accountMasked: bank.toSafeJSON().accountMasked
      }
    });
    res.status(201).json({ request, walletBalance: updated.walletBalance });
  } catch (e) { next(e); }
};

exports.mine = async (req, res, next) => {
  try {
    const requests = await WithdrawRequest.find({ userId: req.user.id }).sort({ createdAt: -1 }).limit(20);
    const user = await User.findById(req.user.id).select('walletBalance');
    res.json({ requests, walletBalance: user ? user.walletBalance : 0 });
  } catch (e) { next(e); }
};
