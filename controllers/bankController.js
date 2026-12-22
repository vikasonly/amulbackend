const BankAccount = require('../models/BankAccount');

exports.getMine = async (req, res, next) => {
  try {
    const acc = await BankAccount.findOne({ userId: req.user.id });
    if (!acc) return res.json({ bank: null });
    res.json({ bank: acc.toSafeJSON() });
  } catch (e) { next(e); }
};

exports.saveMine = async (req, res, next) => {
  try {
    const realName = (req.body.realName || '').trim();
    const ifsc = (req.body.ifsc || '').trim().toUpperCase();
    const accountNumber = (req.body.accountNumber || '').replace(/\D/g, '');
    if (!realName) return res.status(400).json({ error: 'Please enter your real name' });
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) return res.status(400).json({ error: 'Enter a valid 11-character IFSC code' });
    if (accountNumber.length < 9 || accountNumber.length > 20) return res.status(400).json({ error: 'Enter a valid account number' });
    const acc = await BankAccount.findOneAndUpdate(
      { userId: req.user.id },
      { $set: { realName, ifsc, accountNumber } },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );
    res.json({ bank: acc.toSafeJSON() });
  } catch (e) { next(e); }
};
