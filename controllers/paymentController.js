const crypto = require('crypto');
const mongoose = require('mongoose');
const Razorpay = require('razorpay');
const Commission = require('../models/Commission');
const Order = require('../models/Order');
const PaymentTransaction = require('../models/PaymentTransaction');
const Product = require('../models/Product');
const RechargeRequest = require('../models/RechargeRequest');
const User = require('../models/User');
const { v4: uuidv4 } = require('uuid');

function getRazorpay() {
  const { RAZORPAY_KEY_ID: key_id, RAZORPAY_KEY_SECRET: key_secret } = process.env;
  if (!key_id || !key_secret) {
    const error = new Error('Payment gateway is not configured');
    error.statusCode = 503;
    throw error;
  }
  return new Razorpay({ key_id, key_secret });
}

function isValidSignature(expected, actual) {
  if (typeof actual !== 'string' || !/^[a-f\d]{64}$/i.test(actual)) return false;
  const expectedBuffer = Buffer.from(expected, 'hex');
  const actualBuffer = Buffer.from(actual, 'hex');
  return expectedBuffer.length === actualBuffer.length
    && crypto.timingSafeEqual(expectedBuffer, actualBuffer);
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

async function finalizePayment(transaction, payment) {
  if (!payment || payment.status !== 'captured'
    || payment.order_id !== transaction.razorpayOrderId
    || payment.amount !== transaction.amountPaise
    || payment.currency !== transaction.currency) {
    const error = new Error('Captured payment details do not match this order');
    error.statusCode = 400;
    throw error;
  }

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const current = await PaymentTransaction.findById(transaction._id).session(session);
      if (!current) throw new Error('Payment transaction not found');
      if (current.status === 'paid') return;

      current.status = 'paid';
      current.razorpayPaymentId = payment.id;
      current.paymentMethod = payment.method;
      current.failureReason = undefined;
      current.paidAt = new Date();

      if (current.type === 'recharge') {
        const recharge = await RechargeRequest.findById(current.rechargeRequestId).session(session);
        if (!recharge) throw new Error('Recharge request not found');
        if (recharge.status !== 'paid') {
          recharge.status = 'paid';
          recharge.razorpayPaymentId = payment.id;
          recharge.paymentMethod = payment.method;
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
        order.paymentRef = payment.id;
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

async function findCapturedPayment(client, orderId, payment) {
  if (payment && payment.status === 'captured') return payment;
  const result = await client.orders.fetchPayments(orderId);
  return result.items.find(item => item.status === 'captured') || null;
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
    const client = getRazorpay();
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
      if (product.hasLimitedStock) {
        reservedProduct = await Product.findOneAndUpdate(
          { _id: product._id, isActive: true, stock: { $gte: quantity } },
          { $inc: { stock: -quantity } },
          { new: true }
        );
        if (!reservedProduct) return res.status(409).json({ error: 'Insufficient stock' });
      }
    } else {
      amount = Number(req.body.amount);
      const { min, max } = getRechargeLimits();
      if (!Number.isSafeInteger(amount) || amount < min || amount > max) {
        return res.status(400).json({ error: `Recharge amount must be between ₹${min} and ₹${max}` });
      }
    }

    const receipt = uuidv4();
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
      status: 'pending'
    });

    const gatewayOrder = await client.orders.create({
      amount: transaction.amountPaise,
      currency: 'INR',
      receipt,
      notes: { transaction_id: String(transaction._id), user_id: String(req.user.id), type: kind }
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
        paymentRef: gatewayOrder.id,
        stockReserved: Boolean(reservedProduct)
      });
      transaction.orderId = order._id;
    } else {
      const recharge = await RechargeRequest.create({
        userId: req.user.id,
        amount,
        currency: 'INR',
        razorpayOrderId: gatewayOrder.id,
        status: 'pending'
      });
      transaction.rechargeRequestId = recharge._id;
    }

    transaction.razorpayOrderId = gatewayOrder.id;
    await transaction.save();

    return res.status(201).json({
      keyId: process.env.RAZORPAY_KEY_ID,
      razorpayOrderId: gatewayOrder.id,
      amount: gatewayOrder.amount,
      currency: gatewayOrder.currency,
      transactionId: transaction._id,
      productName
    });
  } catch (error) {
    if (transaction) {
      await PaymentTransaction.findByIdAndUpdate(transaction._id, { $set: { status: 'failed', failureReason: 'Order creation failed' } });
      if (transaction.rechargeRequestId) {
        await RechargeRequest.findByIdAndUpdate(transaction.rechargeRequestId, { $set: { status: 'failed' } });
      }
      if (transaction.orderId) {
        const order = await Order.findByIdAndUpdate(transaction.orderId, { $set: { status: 'Failed', paymentStatus: 'Failed' } }, { new: true });
        if (order) await releaseReservedStock(order);
      } else if (reservedProduct) {
        await Product.findByIdAndUpdate(reservedProduct._id, { $inc: { stock: Number(req.body.quantity ?? 1) } });
      }
    } else if (reservedProduct) {
      await Product.findByIdAndUpdate(reservedProduct._id, { $inc: { stock: Number(req.body.quantity ?? 1) } });
    }
    return sendError(res, error);
  }
};

exports.verify = async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return res.status(400).json({ error: 'Missing payment verification fields' });
    }
    const client = getRazorpay();
    const expected = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET || '')
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest('hex');
    if (!isValidSignature(expected, razorpay_signature)) {
      return res.status(400).json({ error: 'Invalid payment signature' });
    }

    const transaction = await PaymentTransaction.findOne({
      razorpayOrderId: razorpay_order_id,
      userId: req.user.id
    });
    if (!transaction) return res.status(404).json({ error: 'Payment order not found' });
    if (transaction.status === 'paid') return res.json({ success: true, status: 'paid' });

    const payment = await client.payments.fetch(razorpay_payment_id);
    if (payment.status === 'failed') {
      await setTransactionStatus(transaction, 'failed', payment.error_description || 'Payment failed');
      return res.status(402).json({ error: 'Payment failed', status: 'failed' });
    }
    if (payment.status !== 'captured') {
      return res.status(202).json({ success: true, status: 'pending' });
    }
    const updated = await finalizePayment(transaction, payment);
    return res.json({ success: true, status: updated.status });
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

    if (transaction.status === 'pending') {
      const client = getRazorpay();
      const payments = await client.orders.fetchPayments(transaction.razorpayOrderId);
      const payment = payments.items.find(item => item.status === 'captured');
      if (payment) transaction = await finalizePayment(transaction, payment);
      else if (payments.items.length) {
        const latestPayment = payments.items.reduce((latest, item) => item.created_at > latest.created_at ? item : latest);
        if (latestPayment.status === 'failed') {
          transaction = await setTransactionStatus(transaction, 'failed', latestPayment.error_description || 'Payment failed');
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

    const client = getRazorpay();
    const payments = await client.orders.fetchPayments(transaction.razorpayOrderId);
    const captured = payments.items.find(payment => payment.status === 'captured');
    if (captured) {
      const updated = await finalizePayment(transaction, captured);
      return res.json({ status: updated.status });
    }
    if (payments.items.some(payment => payment.status === 'authorized')) {
      return res.status(409).json({ status: 'pending', error: 'Payment is still processing' });
    }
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
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) return res.status(503).json({ error: 'Webhook secret is not configured' });

  const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  if (!isValidSignature(expected, req.headers['x-razorpay-signature'])) {
    return res.status(400).json({ error: 'Invalid webhook signature' });
  }

  let payload;
  try {
    payload = JSON.parse(rawBody.toString('utf8'));
  } catch {
    return res.status(400).json({ error: 'Invalid webhook body' });
  }

  try {
    const payment = payload.payload?.payment?.entity;
    const gatewayOrderId = payment?.order_id || payload.payload?.order?.entity?.id;
    if (!gatewayOrderId) return res.json({ received: true, ignored: true });

    const transaction = await PaymentTransaction.findOne({ razorpayOrderId: gatewayOrderId });
    if (!transaction) return res.json({ received: true, ignored: true });

    if (payload.event === 'payment.captured' || payload.event === 'order.paid') {
      const captured = await findCapturedPayment(getRazorpay(), gatewayOrderId, payment);
      if (captured) await finalizePayment(transaction, captured);
    } else if (payload.event === 'payment.failed') {
      await setTransactionStatus(transaction, 'failed', payment?.error_description || 'Payment failed');
    }
    return res.json({ received: true });
  } catch (error) {
    console.error('Razorpay webhook processing failed:', error.message);
    return res.status(500).json({ error: 'Webhook processing failed' });
  }
};
