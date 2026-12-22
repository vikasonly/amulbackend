const jwt = require('jsonwebtoken');

exports.signAccess = (user) => jwt.sign({id:user._id}, process.env.JWT_ACCESS_SECRET || 'accesssecret', {expiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m', algorithm:'HS256'});
exports.signRefresh = (user) => jwt.sign({id:user._id}, process.env.JWT_REFRESH_SECRET || 'refreshsecret', {expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d', algorithm:'HS256'});
exports.verifyAccess = (t) => jwt.verify(t, process.env.JWT_ACCESS_SECRET || 'accesssecret', {algorithms:['HS256']});
exports.verifyRefresh = (t) => jwt.verify(t, process.env.JWT_REFRESH_SECRET || 'refreshsecret', {algorithms:['HS256']});
