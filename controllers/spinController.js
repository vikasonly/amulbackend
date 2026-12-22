const SpinReward = require('../models/SpinReward');
const Order = require('../models/Order');

const PRIZES = [200, 250, 300, 400];
const PLAN_REQUIRED_MESSAGE = 'Buy any plan before using the lucky spin.';

function todayStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

exports.go = async (req, res, next) => {
  try {
    const hasPurchasedPlan = await Order.exists({ userId: req.user.id, paymentStatus: 'Paid' });
    if (!hasPurchasedPlan) return res.status(403).json({ error: PLAN_REQUIRED_MESSAGE });

    const spinDate = todayStr();
    const existing = await SpinReward.findOne({ userId: req.user.id, spinDate });
    if (existing) return res.json({ already: true, amount: existing.amount, spinDate, reward: existing });
    const amount = PRIZES[Math.floor(Math.random() * PRIZES.length)];
    const reward = await SpinReward.create({ userId: req.user.id, amount, spinDate });
    res.status(201).json({ already: false, amount, spinDate, reward });
  } catch (e) {
    if (e && e.code === 11000) {
      const existing = await SpinReward.findOne({ userId: req.user.id, spinDate: todayStr() });
      return res.json({ already: true, amount: existing ? existing.amount : 0, spinDate: todayStr(), reward: existing });
    }
    next(e);
  }
};

exports.mine = async (req, res, next) => {
  try {
    const spinDate = todayStr();
    const hasPurchasedPlan = Boolean(await Order.exists({ userId: req.user.id, paymentStatus: 'Paid' }));
    const rewards = await SpinReward.find({ userId: req.user.id }).sort({ createdAt: -1 }).limit(30);
    const today = rewards.find(r => r.spinDate === spinDate) || null;
    const totalPoints = rewards.reduce((s, r) => s + r.amount, 0);
    res.json({
      todayAmount: today ? today.amount : 0,
      hasSpunToday: !!today,
      hasPurchasedPlan,
      spinDate,
      totalPoints,
      rewards
    });
  } catch (e) { next(e); }
};
