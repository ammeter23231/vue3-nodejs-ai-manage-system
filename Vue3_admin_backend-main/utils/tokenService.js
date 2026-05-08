const jwt = require('jsonwebtoken');

const ACCESS_TOKEN_SECRET = 'chenmiaozhan2024-access';
const REFRESH_TOKEN_SECRET = 'chenmiaozhan2024-refresh';
const ACCESS_TOKEN_EXPIRES_IN = '2h';
const REFRESH_TOKEN_EXPIRES_IN = '7d';

// 简单内存存储：记录当前有效 refresh token 的 jti
// 生产环境建议落库或使用 Redis，以支持多实例部署
const refreshTokenStore = new Map();

function createJti() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

function signAccessToken(payload) {
  return jwt.sign(payload, ACCESS_TOKEN_SECRET, { expiresIn: ACCESS_TOKEN_EXPIRES_IN });
}

function signRefreshToken(payload) {
  const jti = createJti();
  const token = jwt.sign({ ...payload, jti }, REFRESH_TOKEN_SECRET, {
    expiresIn: REFRESH_TOKEN_EXPIRES_IN
  });
  refreshTokenStore.set(jti, payload.userid);
  return { token, jti };
}

function issueTokenPair(payload) {
  const accessToken = signAccessToken(payload);
  const { token: refreshToken } = signRefreshToken(payload);
  return { accessToken, refreshToken };
}

function verifyAccessToken(token) {
  return jwt.verify(token, ACCESS_TOKEN_SECRET);
}

function verifyRefreshToken(token) {
  return jwt.verify(token, REFRESH_TOKEN_SECRET);
}

function isRefreshTokenValid(decoded) {
  return refreshTokenStore.get(decoded.jti) === decoded.userid;
}

function revokeRefreshTokenByJti(jti) {
  if (!jti) return;
  refreshTokenStore.delete(jti);
}

function rotateRefreshToken(refreshToken) {
  const decoded = verifyRefreshToken(refreshToken);
  if (!isRefreshTokenValid(decoded)) {
    throw new Error('refresh token revoked');
  }
  revokeRefreshTokenByJti(decoded.jti);
  return issueTokenPair({
    userid: decoded.userid,
    username: decoded.username
  });
}

function revokeRefreshToken(refreshToken) {
  const decoded = verifyRefreshToken(refreshToken);
  revokeRefreshTokenByJti(decoded.jti);
}

module.exports = {
  issueTokenPair,
  rotateRefreshToken,
  revokeRefreshToken,
  verifyAccessToken
};
