const crypto = require('crypto');
const mongoose = require('mongoose');
const Commission = require('../models/Commission');
const Order = require('../models/Order');
const PaymentTransaction = require('../models/PaymentTransaction');
const Product = require('../models/Product');
const RechargeRequest = require('../models/RechargeRequest');
const User = require('../models/User');
const { v4: uuidv4 } = require('uuid');

function getPayuConfig() {
  const key = process.env.PAYU_MERCHANT_KEY;
  const salt = process.env.PAYU_MERCHANT_SALT;
  if (!key || !salt) {
    const error = new Error('Payment gateway is not configured');
    error.statusCode = 503;
    throw error;
  }
  const mode = process.env.PAYU_MODE || 'test';
  const payuUrl = mode === 'production'
    ? 'https://secure.payu.in/_payment'
    : 'https://test.payu.in/_payment';
  const verifyUrl = mode === 'production'
    ? 'https://info.payu.in/merchant/postservice.php?form=2'
    : 'https://test.payu.in/merchant/postservice.php?form=2';
  return { key, salt, payuUrl, verifyUrl, mode };
}

function generatePayuHash(key, txnid, amount, productinfo, firstname, email, salt) {
  const fields = [
    key,
    txnid,
    amount,
    productinfo,
    firstname,
    email,
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    salt
  ];
  const hashString = fields.join('|');
  return crypto.createHash('sha512').update(hashString).digest('hex');
}

function verifyPayuHash(key, txnid, amount, productinfo, firstname, email, status, salt, receivedHash, udf1, udf2, udf3, udf4, udf5) {
  const reverseFields = [
    salt,
    status,
    '',
    '',
    '',
    '',
    '',
    '',
    udf5 || '',
    udf4 || '',
    udf3 || '',
    udf2 || '',
    udf1 || '',
    email,
    firstname,
    productinfo,
    amount,
    txnid,
    key
  ];
  const reverseHashString = reverseFields.join('|');
  const expectedHash = crypto.createHash('sha512').update(reverseHashString).digest('hex');
  return expectedHash === receivedHash;
}

function getRechargeLimits() {
  const min = Number(process.env.RECHARGE_MIN_AMOUNT || 150);
  const max = Number(process.env.RECHARGE_MAX_AMOUNT || 50000);
  if (!Number.isInteger(min) || !Number.isInteger(max) || min < 1 || max < min) {
    const error = new Error('Recharge limits are incorrectly configured');
    error.statusCode = 500;
    throw error;
  }
  return { min, max };
}

async function findProduct(productId) {
  if (mongoose.isValidObjectId(productId)) return Product.findById(productId);
  return Product.findOne({ catalogId: String(productId) });
}

async function releaseReservedStock(order) {
  const released = await Order.findOneAndUpdate(
    { _id: order._id, stockReserved: true, stockReleased: false },
    { $set: { stockReleased: true } },
    { new: true }
  );
  if (released) {
    await Product.findByIdAndUpdate(released.productId, { $inc: { stock: released.quantity } });
  }
}

async function setTransactionStatus(transaction, status, failureReason) {
  const updated = await PaymentTransaction.findOneAndUpdate(
    { _id: transaction._id, status: { $ne: 'paid' } },
    { $set: { status, failureReason } },
    { new: true }
  );
  if (!updated) return PaymentTransaction.findById(transaction._id);

  if (updated.type === 'product' && updated.orderId) {
    const order = await Order.findByIdAndUpdate(
      updated.orderId,
      { $set: { status: status === 'cancelled' ? 'Cancelled' : 'Failed', paymentStatus: status === 'cancelled' ? 'Cancelled' : 'Failed' } },
      { new: true }
    );
    if (order) await releaseReservedStock(order);
  } else if (updated.rechargeRequestId) {
    await RechargeRequest.findByIdAndUpdate(updated.rechargeRequestId, { $set: { status } });
  }
  return updated;
}

async function finalizePayment(transaction, payuResponse) {
  const paymentMethod = payuResponse.mode || payuResponse.PG_TYPE || 'online';

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const current = await PaymentTransaction.findById(transaction._id).session(session);
      if (!current) throw new Error('Payment transaction not found');
      if (current.status === 'paid') return;

      current.status = 'paid';
      current.razorpayPaymentId = payuResponse.mihpayid || payuResponse.payuMoneyId || '';
      current.paymentMethod = paymentMethod;
      current.failureReason = undefined;
      current.paidAt = new Date();

      if (current.type === 'recharge') {
        const recharge = await RechargeRequest.findById(current.rechargeRequestId).session(session);
        if (!recharge) throw new Error('Recharge request not found');
        if (recharge.status !== 'paid') {
          recharge.status = 'paid';
          recharge.razorpayPaymentId = payuResponse.mihpayid || '';
          recharge.paymentMethod = paymentMethod;
          await recharge.save({ session });
          await User.findByIdAndUpdate(
            current.userId,
            { $inc: { walletBalance: current.amount } },
            { session }
          );
        }
      } else {
        const order = await Order.findById(current.orderId).session(session);
        if (!order) throw new Error('Product order not found');
        order.status = 'Confirmed';
        order.paymentStatus = 'Paid';
        order.paymentRef = payuResponse.mihpayid || '';
        await order.save({ session });

        let referredUser = await User.findById(current.userId).session(session);
        const percentages = [10, 3, 1];
        for (let level = 1; level <= percentages.length && referredUser && referredUser.referredBy; level += 1) {
          const referrerId = referredUser.referredBy;
          const amount = current.amount * percentages[level - 1] / 100;
          const commission = await Commission.findOne({ orderId: order._id, level }).session(session);
          if (!commission) {
            await Commission.create([{
              userId: referrerId,
              fromUser: current.userId,
              orderId: order._id,
              level,
              percent: percentages[level - 1],
              amount
            }], { session });
            await User.findByIdAndUpdate(referrerId, { $inc: { walletBalance: amount } }, { session });
          }
          referredUser = await User.findById(referrerId).session(session);
        }
      }

      await current.save({ session });
    });
  } finally {
    await session.endSession();
  }
  return PaymentTransaction.findById(transaction._id);
}

async function verifyPayuPayment(txnid) {
  try {
    const { key, salt, verifyUrl } = getPayuConfig();
    const hash = crypto.createHash('sha512').update(`${key}|verify_payment|${txnid}|${salt}`).digest('hex');
    const params = new URLSearchParams({ key, command: 'verify_payment', var1: txnid, hash });
    const res = await fetch(verifyUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString()
    });
    const data = await res.json();
    const details = data.transaction_details && data.transaction_details[txnid];
    return details || null;
  } catch (e) {
    console.error('PayU verify failed:', e.message);
    return null;
  }
}

function sendError(res, error) {
  const status = Number.isInteger(error.statusCode) ? error.statusCode : 500;
  if (status >= 500) console.error('Payment error:', error.message);
  return res.status(status).json({ error: status < 500 ? error.message : 'Payment could not be processed' });
}

exports.createOrder = async (req, res) => {
  let transaction;
  let reservedProduct;
  try {
    const { key, salt, payuUrl } = getPayuConfig();
    const kind = req.body.type || (req.body.productId ? 'product' : 'recharge');
    if (!['product', 'recharge'].includes(kind)) {
      return res.status(400).json({ error: 'Invalid payment type' });
    }

    let product;
    let amount;
    let quantity = 1;
    let productName = 'Wallet recharge';

    if (kind === 'product') {
      quantity = Number(req.body.quantity ?? 1);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
        return res.status(400).json({ error: 'Quantity must be between 1 and 10' });
      }
      product = await findProduct(req.body.productId);
      if (!product || !product.isActive) return res.status(404).json({ error: 'Product not found' });
      amount = product.price * quantity;
      productName = product.name;
      if (!Number.isSafeInteger(amount) || amount < 1) {
        return res.status(400).json({ error: 'Product price is invalid' });
      }
    } else {
      amount = Number(req.body.amount);
      const { min, max } = getRechargeLimits();
      if (!Number.isSafeInteger(amount) || amount < min || amount > max) {
        return res.status(400).json({ error: `Recharge amount must be between ₹${min} and ₹${max}` });
      }
    }

    const receipt = uuidv4();
    const txnid = receipt.replace(/-/g, '').substring(0, 30);

    const user = await User.findById(req.user.id);
    if (!user) return res.status(401).json({ error: 'User not found' });

    const firstname = user.fullName;
    const email = `${user.mobileNumber}@amul.com`;
    const phone = user.mobileNumber;
    const productinfo = productName;
    const amountStr = amount.toFixed(2);

    const hash = generatePayuHash(key, txnid, amountStr, productinfo, firstname, email, salt);

    transaction = await PaymentTransaction.create({
      receipt,
      userId: req.user.id,
      type: kind,
      productId: product ? product._id : undefined,
      productName,
      quantity,
      amount,
      amountPaise: amount * 100,
      currency: 'INR',
      razorpayOrderId: txnid,
      status: 'pending'
    });

    if (kind === 'product') {
      const order = await Order.create({
        orderId: receipt,
        userId: req.user.id,
        productId: product._id,
        productName: product.name,
        productPrice: product.price,
        quantity,
        totalAmount: amount,
        status: 'Pending',
        paymentStatus: 'Pending',
        paymentRef: txnid,
        stockReserved: false
      });
      transaction.orderId = order._id;
    } else {
      const recharge = await RechargeRequest.create({
        userId: req.user.id,
        amount,
        currency: 'INR',
        razorpayOrderId: txnid,
        status: 'pending'
      });
      transaction.rechargeRequestId = recharge._id;
    }

    transaction.razorpayOrderId = txnid;
    await transaction.save();

    const backendUrl = process.env.BACKEND_URL || 'https://amulbackend.onrender.com';
    const frontendUrl = process.env.FRONTEND_URL || 'https://amulfrontend-gilt.vercel.app';
    const surl = `${backendUrl}/api/payment/callback`;
    const furl = `${backendUrl}/api/payment/callback`;

    return res.status(201).json({
      key,
      txnid,
      amount: amountStr,
      productinfo,
      firstname,
      email,
      phone,
      surl,
      furl,
      hash,
      payuUrl
    });
  } catch (error) {
    if (transaction) {
      await PaymentTransaction.findByIdAndUpdate(transaction._id, { $set: { status: 'failed', failureReason: 'Order creation failed' } });
      if (transaction.rechargeRequestId) {
        await RechargeRequest.findByIdAndUpdate(transaction.rechargeRequestId, { $set: { status: 'failed' } });
      }
      if (transaction.orderId) {
        await Order.findByIdAndUpdate(transaction.orderId, { $set: { status: 'Failed', paymentStatus: 'Failed' } });
      }
    }
    return sendError(res, error);
  }
};

exports.payuCallback = async (req, res) => {
  const frontendUrl = process.env.FRONTEND_URL || 'https://amulfrontend-gilt.vercel.app';
  try {
    const body = req.body || {};
    const txnid = body.txnid;
    const status = body.status;
    const receivedHash = body.hash;
    const key = body.key;
    const amount = body.amount;
    const productinfo = body.productinfo;
    const firstname = body.firstname;
    const email = body.email;
    const udf1 = body.udf1 || '';
    const udf2 = body.udf2 || '';
    const udf3 = body.udf3 || '';
    const udf4 = body.udf4 || '';
    const udf5 = body.udf5 || '';

    if (!txnid) {
      return res.redirect(`${frontendUrl}/payment-result?status=failed&error=missing_txnid`);
    }

    const transaction = await PaymentTransaction.findOne({ razorpayOrderId: txnid });
    if (!transaction) {
      return res.redirect(`${frontendUrl}/payment-result?orderId=${encodeURIComponent(txnid)}&status=failed&error=not_found`);
    }

    const { salt } = getPayuConfig();
    const isValid = verifyPayuHash(key, txnid, amount, productinfo, firstname, email, status, salt, receivedHash, udf1, udf2, udf3, udf4, udf5);

    if (!isValid) {
      console.error('PayU hash verification failed for txnid:', txnid);
      await setTransactionStatus(transaction, 'failed', 'Invalid payment signature');
      return res.redirect(`${frontendUrl}/payment-result?orderId=${encodeURIComponent(txnid)}&status=failed&error=invalid_signature`);
    }

    if (status === 'success') {
      await finalizePayment(transaction, body);
    } else {
      // UPI/QR payments can initially report a non-success status
      // (e.g. 'failure' or 'pending') even when the money is debited.
      // Double-check with PayU's server-side verification before marking failed.
      const details = await verifyPayuPayment(txnid);
      if (details && details.status === 'success') {
        await finalizePayment(transaction, {
          mihpayid: details.mihpayid,
          mode: details.mode,
          status: details.status
        });
      } else if (status === 'failure') {
        await setTransactionStatus(transaction, 'failed', body.error_Message || 'Payment failed');
      } else {
        await setTransactionStatus(transaction, 'pending', body.error_Message || 'Payment pending');
      }
    }

    return res.redirect(`${frontendUrl}/payment-result?orderId=${encodeURIComponent(txnid)}`);
  } catch (error) {
    console.error('PayU callback error:', error.message);
    return res.redirect(`${frontendUrl}/payment-result?status=failed&error=callback_error`);
  }
};

exports.verify = async (req, res) => {
  // PayU verification happens via callback. This endpoint returns current status.
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
    // If called with PayU fields, just return status
    const txnid = req.body.txnid || razorpay_order_id;
    if (!txnid) return res.status(400).json({ error: 'Missing transaction ID' });

    const transaction = await PaymentTransaction.findOne({
      razorpayOrderId: txnid,
      userId: req.user.id
    });
    if (!transaction) return res.status(404).json({ error: 'Payment order not found' });
    if (transaction.status === 'paid') return res.json({ success: true, status: 'paid' });

    return res.json({ success: true, status: transaction.status });
  } catch (error) {
    return sendError(res, error);
  }
};

exports.status = async (req, res) => {
  try {
    let transaction = await PaymentTransaction.findOne({
      razorpayOrderId: req.params.orderId,
      userId: req.user.id
    });
    if (!transaction) return res.status(404).json({ error: 'Transaction not found' });

    // If pending or failed, try to verify with PayU
    if (transaction.status === 'pending' || transaction.status === 'failed') {
      const details = await verifyPayuPayment(transaction.razorpayOrderId);
      if (details) {
        if (details.status === 'success') {
          transaction = await finalizePayment(transaction, {
            mihpayid: details.mihpayid,
            mode: details.mode,
            status: details.status
          });
        } else if (details.status === 'failure') {
          transaction = await setTransactionStatus(transaction, 'failed', details.error_Message || 'Payment failed');
        }
      }
    }

    const user = transaction.type === 'recharge'
      ? await User.findById(transaction.userId).select('walletBalance').lean()
      : null;
    return res.json({
      transactionId: transaction._id,
      orderId: transaction.razorpayOrderId,
      paymentId: transaction.razorpayPaymentId,
      receipt: transaction.receipt,
      type: transaction.type,
      productName: transaction.productName,
      quantity: transaction.quantity,
      amount: transaction.amount,
      currency: transaction.currency,
      paymentMethod: transaction.paymentMethod,
      status: transaction.status,
      walletBalance: user ? user.walletBalance : undefined,
      paymentDate: transaction.paidAt || transaction.createdAt,
      failureReason: transaction.failureReason
    });
  } catch (error) {
    return sendError(res, error);
  }
};

exports.cancel = async (req, res) => {
  try {
    const transaction = await PaymentTransaction.findOne({
      razorpayOrderId: req.params.orderId,
      userId: req.user.id
    });
    if (!transaction) return res.status(404).json({ error: 'Transaction not found' });
    if (transaction.status === 'paid') return res.json({ status: 'paid' });

    const updated = await setTransactionStatus(transaction, 'cancelled', 'Checkout closed by customer');
    return res.json({ status: updated.status });
  } catch (error) {
    return sendError(res, error);
  }
};

exports.history = async (req, res, next) => {
  try {
    const items = await PaymentTransaction.find({ userId: req.user.id })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    return res.json({ items });
  } catch (error) {
    return next(error);
  }
};

exports.webhook = async (req, res) => {
  // PayU doesn't use traditional webhooks like Razorpay.
  // This endpoint is kept for compatibility. PayU uses surl/furl callbacks.
  return res.json({ received: true });
};
exports.walletPurchase = async (req, res) => {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const quantity = Number(req.body.quantity ?? 1);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
        const e = new Error('Quantity must be between 1 and 10');
        e.statusCode = 400;
        throw e;
      }
      const product = await findProduct(req.body.productId);
      if (!product || !product.isActive) {
        const e = new Error('Product not found');
        e.statusCode = 404;
        throw e;
      }
      const amount = product.price * quantity;
      if (!Number.isSafeInteger(amount) || amount < 1) {
        const e = new Error('Product price is invalid');
        e.statusCode = 400;
        throw e;
      }
      const user = await User.findById(req.user.id).session(session);
      if (!user) {
        const e = new Error('User not found');
        e.statusCode = 401;
        throw e;
      }
      if (user.walletBalance < amount) {
        const e = new Error('Insufficient wallet balance');
        e.statusCode = 400;
        throw e;
      }
      await User.findByIdAndUpdate(req.user.id, { $inc: { walletBalance: -amount } }, { session });
      const receipt = uuidv4();
      const txnid = receipt.replace(/-/g, '').substring(0, 30);
      const [order] = await Order.create([{
        orderId: receipt,
        userId: req.user.id,
        productId: product._id,
        productName: product.name,
        productPrice: product.price,
        quantity,
        totalAmount: amount,
        status: 'Confirmed',
        paymentStatus: 'Paid',
        paymentRef: txnid,
        stockReserved: false
      }], { session });
      const [transaction] = await PaymentTransaction.create([{
        receipt,
        userId: req.user.id,
        type: 'product',
        productId: product._id,
        productName: product.name,
        quantity,
        amount,
        amountPaise: amount * 100,
        currency: 'INR',
        razorpayOrderId: txnid,
        status: 'paid',
        paymentMethod: 'wallet',
        orderId: order._id,
        paidAt: new Date()
      }], { session });
      const percentages = [10, 3, 1];
      let referredUser = await User.findById(req.user.id).session(session);
      for (let level = 1; level <= percentages.length && referredUser && referredUser.referredBy; level += 1) {
        const referrerId = referredUser.referredBy;
        const commissionAmount = amount * percentages[level - 1] / 100;
        const existing = await Commission.findOne({ orderId: order._id, level }).session(session);
        if (!existing) {
          await Commission.create([{
            userId: referrerId,
            fromUser: req.user.id,
            orderId: order._id,
            level,
            percent: percentages[level - 1],
            amount: commissionAmount
          }], { session });
          await User.findByIdAndUpdate(referrerId, { $inc: { walletBalance: commissionAmount } }, { session });
        }
        referredUser = await User.findById(referrerId).session(session);
      }
      const updatedUser = await User.findById(req.user.id).select('walletBalance').lean().session(session);
      result = {
        success: true,
        orderId: txnid,
        transactionId: transaction._id,
        productName: product.name,
        amount,
        walletBalance: updatedUser.walletBalance
      };
    });
    return res.status(201).json(result);
  } catch (error) {
    return sendError(res, error);
  } finally {
    await session.endSession();
  }
};
