const mongoose = require('mongoose');
const User = require('../models/User');
const PaymentTransaction = require('../models/PaymentTransaction');
const Order = require('../models/Order');
const SpinReward = require('../models/SpinReward');

exports.getProfile = async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id).select('walletBalance fullName mobileNumber referralCode').lean();
    if (!user) return res.status(404).json({ error: 'User not found' });

    const userId = new mongoose.Types.ObjectId(req.user.id);

    const [rechargeAgg, incomeAgg, purchasedOrders] = await Promise.all([
      PaymentTransaction.aggregate([
        { $match: { userId, type: 'recharge', status: 'paid' } },
        { $group: { _id: null, total: { $sum: '$amount' } } }
      ]),
      SpinReward.aggregate([
        { $match: { userId } },
        { $group: { _id: null, total: { $sum: '$amount' } } }
      ]),
      Order.find({ userId: req.user.id, paymentStatus: 'Paid' }).sort({ createdAt: -1 }).lean()
    ]);

    const rechargeBalance = rechargeAgg[0]?.total || 0;
    const totalIncome = incomeAgg[0]?.total || 0;

    return res.json({
      success: true,
      profile: {
        availableBalance: user.walletBalance,
        rechargeBalance,
        totalIncome,
        activePlans: purchasedOrders.length,
        totalPurchasedPlans: purchasedOrders.length,
        purchasedPlans: purchasedOrders.map(o => ({
          name: o.productName,
          amount: o.totalAmount,
          purchaseDate: o.createdAt,
          status: o.paymentStatus
        }))
      }
    });
  } catch (e) { next(e); }
};
