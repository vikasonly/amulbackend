const User = require('../models/User');
const RechargeRequest = require('../models/RechargeRequest');

exports.mine = async (req, res, next) => {
  try {
    const [requests, user] = await Promise.all([
      RechargeRequest.find({ userId: req.user.id }).sort({ createdAt: -1 }).limit(50),
      User.findById(req.user.id).select('walletBalance')
    ]);
    return res.json({ requests, walletBalance: user ? user.walletBalance : 0 });
  } catch (error) {
    return next(error);
  }
};
