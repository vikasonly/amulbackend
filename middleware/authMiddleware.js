const jwt = require('jsonwebtoken');
const tokenUtils = require('../utils/tokenUtils');

module.exports = function(req,res,next) {
  let token = null;
  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) token = req.headers.authorization.split(' ')[1];
  if (!token && req.cookies) token = req.cookies.accessToken;
  if (!token) return res.status(401).json({error:'No token'});
  try {
    req.user = tokenUtils.verifyAccess(token);
    next();
  } catch(e){ return res.status(401).json({error:'Invalid token'}); }
};
