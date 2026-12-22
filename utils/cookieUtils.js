const isProd = process.env.NODE_ENV === 'production';
exports.setAuthCookies = (res, accessToken, refreshToken) => {
  res.cookie('accessToken', accessToken, { httpOnly:true, secure:isProd, sameSite:isProd ? 'none' : 'lax', maxAge:15*60*1000 });
  res.cookie('refreshToken', refreshToken, { httpOnly:true, secure:isProd, sameSite:isProd ? 'none' : 'lax', maxAge:7*24*60*60*1000 });
};
exports.clearAuthCookies = (res) => {
  res.clearCookie('accessToken'); res.clearCookie('refreshToken');
};
