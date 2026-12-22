const bcrypt = require('bcryptjs');
const User = require('../models/User');
const Session = require('../models/Session');
const tokenUtils = require('../utils/tokenUtils');
const cookieUtils = require('../utils/cookieUtils');
const crypto = require('crypto');

function normalizeMobile(m) {
  m = (m||'').trim();
  if (m.startsWith('+91')) m = m.slice(3);
  if (m.startsWith('91') && m.length === 12) m = m.slice(2);
  return m;
}

exports.register = async (req,res,next) => {
  try {
    const fullName = req.body.fullName || req.body.name;
    const mobileNumber = req.body.mobileNumber || req.body.mobile || req.body.phone;
    const password = req.body.password;
    const confirmPassword = req.body.confirmPassword || req.body.confirm_password;
    const acceptTerms = req.body.acceptTerms ?? req.body.accept_terms ?? req.body.agreeTerms;
    const referralCode = req.body.referralCode || req.body.referral_code;
    if (!fullName || !mobileNumber || !password) return res.status(400).json({error:'Missing fields'});
    if (confirmPassword && password !== confirmPassword) return res.status(400).json({error:'Passwords do not match'});
    if (acceptTerms === false || acceptTerms === 'false' || acceptTerms === 0) return res.status(400).json({error:'Accept terms'});
    const mobile = normalizeMobile(mobileNumber);
    if (!/^[6-9]\d{9}$/.test(mobile)) return res.status(400).json({error:'Invalid mobile'});
    if (password.length < 8) return res.status(400).json({error:'Weak password'});
    const exists = await User.findOne({mobileNumber:mobile});
    if (exists) return res.status(409).json({error:'Mobile already registered'});
    let referrer = null;
    if (referralCode) {
      referrer = await User.findOne({ referralCode: referralCode.trim().toUpperCase() });
    }
    const rounds = parseInt(process.env.BCRYPT_ROUNDS||'12',10);
    const hash = await bcrypt.hash(password, rounds);
    let code;
    do { code = 'AMUL' + crypto.randomBytes(3).toString('hex').toUpperCase(); } while (await User.findOne({referralCode:code}));
    const user = await User.create({fullName, mobileNumber:mobile, passwordHash:hash, referralCode:code, referredBy: referrer ? referrer._id : null});
    const access = tokenUtils.signAccess(user);
    const refresh = tokenUtils.signRefresh(user);
    const refreshHash = crypto.createHash('sha256').update(refresh).digest('hex');
    await Session.create({userId:user._id, refreshTokenHash:refreshHash, expiresAt:new Date(Date.now()+7*24*60*60*1000)});
    cookieUtils.setAuthCookies(res,access,refresh);
    res.status(201).json({user:{id:user._id,fullName:user.fullName,mobileNumber:user.mobileNumber,referralCode:user.referralCode}});
  } catch(e){next(e);}
};

exports.login = async (req,res,next) => {
  try {
    const fullName = req.body.fullName || req.body.name;
    const mobileNumber = req.body.mobileNumber || req.body.mobile || req.body.phone;
    const { password } = req.body;
    if (!fullName || !mobileNumber || !password) return res.status(400).json({error:'Name, mobile and password required'});
    const name = fullName.trim();
    const mobile = normalizeMobile(mobileNumber);
    const user = await User.findOne({fullName:name, mobileNumber:mobile});
    if (!user || user.accountStatus !== 'active') return res.status(401).json({error:'Invalid credentials'});
    const ok = await user.comparePassword(password);
    if (!ok) return res.status(401).json({error:'Invalid credentials'});
    user.lastLoginAt = new Date();
    await user.save();
    const access = tokenUtils.signAccess(user);
    const refresh = tokenUtils.signRefresh(user);
    const refreshHash = crypto.createHash('sha256').update(refresh).digest('hex');
    await Session.create({userId:user._id, refreshTokenHash:refreshHash, expiresAt:new Date(Date.now()+7*24*60*60*1000)});
    cookieUtils.setAuthCookies(res,access,refresh);
    res.json({user:{id:user._id,fullName:user.fullName,mobileNumber:user.mobileNumber}});
  } catch(e){next(e);}
};

exports.refresh = async (req,res,next) => {
  try {
    const token = req.cookies && req.cookies.refreshToken;
    if (!token) return res.status(401).json({error:'No refresh token'});
    const payload = tokenUtils.verifyRefresh(token);
    const hash = crypto.createHash('sha256').update(token).digest('hex');
    const session = await Session.findOne({userId:payload.id, refreshTokenHash:hash});
    if (!session) return res.status(401).json({error:'Invalid session'});
    await Session.deleteOne({_id:session._id});
    const user = await User.findById(payload.id);
    const access = tokenUtils.signAccess(user);
    const refresh = tokenUtils.signRefresh(user);
    const newHash = crypto.createHash('sha256').update(refresh).digest('hex');
    await Session.create({userId:user._id, refreshTokenHash:newHash, expiresAt:new Date(Date.now()+7*24*60*60*1000)});
    cookieUtils.setAuthCookies(res,access,refresh);
    res.json({ok:true});
  } catch(e){next(e);}
};

exports.logout = async (req,res,next) => {
  try {
    const token = req.cookies && req.cookies.refreshToken;
    if (token) {
      const hash = crypto.createHash('sha256').update(token).digest('hex');
      await Session.deleteOne({refreshTokenHash:hash});
    }
    cookieUtils.clearAuthCookies(res);
    res.json({ok:true});
  } catch(e){next(e);}
};

exports.me = async (req,res,next) => {
  try {
    const user = await User.findById(req.user.id).select('-passwordHash');
    res.json(user);
  } catch(e){next(e);}
};

exports.referralStats = async (req,res,next) => {
  try {
    const Commission = require('../models/Commission');
    const user = await User.findById(req.user.id);
    const commissions = await Commission.find({userId:user._id}).sort({createdAt:-1});
    const totalByLevel = {1:0,2:0,3:0};
    commissions.forEach(c=>{ totalByLevel[c.level] = (totalByLevel[c.level]||0) + c.amount; });
    const all = await User.find({}).select('_id referredBy');
    const childrenMap = {};
    all.forEach(u=>{ if(u.referredBy){ const k=u.referredBy.toString(); childrenMap[k]=childrenMap[k]||[]; childrenMap[k].push(u._id.toString()); } });
    function countLevel(startId, level){
      let frontier=[startId.toString()];
      for(let i=0;i<level;i++){ let next=[]; frontier.forEach(id=>{ (childrenMap[id]||[]).forEach(c=>next.push(c)); }); frontier=next; }
      return frontier.length;
    }
    res.json({ referralCode:user.referralCode, totalByLevel, commissions, level1Count:countLevel(user._id,1), level2Count:countLevel(user._id,2), level3Count:countLevel(user._id,3) });
  } catch(e){next(e);}
};
