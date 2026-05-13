const express = require('express');
const router = express.Router();
const md5 = require('md5');
const { userLogin, userLoginByPhone, getUserByPhone, registerUser, getUserPermissions, updateCurrentUserAvatar } = require('../dataBase/api');
const { verifyToken } = require('../utils/verifyToken');
const { issueTokenPair, rotateRefreshToken, revokeRefreshToken } = require('../utils/tokenService');
const { filterCodesByDecay, clearRiskDecay } = require('../src/services/permission-guard.service');
const { insertLoginLog } = require('../src/services/account-security.service');
const REFRESH_COOKIE_NAME = 'refreshToken';

// --- 短信验证码（本地开发版：内存存储 + TTL + 控制台打印） ---
// key: phone -> { code, expireAt, lastSendAt }
const smsCodeStore = new Map();
const SMS_CODE_TTL_MS = 5 * 60 * 1000; // 5分钟
const SMS_CODE_RESEND_MIN_MS = 60 * 1000; // 60秒内不允许重复发送

function normalizePhone(phone) {
  return String(phone || '').trim();
}

function isValidCnPhone(phone) {
  return /^1\d{10}$/.test(phone);
}

function generateSmsCode() {
  return String(Math.floor(100000 + Math.random() * 900000)); // 6位数字
}

function getRefreshCookieOptions() {
  const isProduction = process.env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000
  };
}

function toPublicAvatarUrl(req, avatarPath) {
  if (typeof avatarPath !== 'string' || !avatarPath.trim()) return '';
  const trimmedPath = avatarPath.trim();
  if (/^https?:\/\//i.test(trimmedPath) || trimmedPath.startsWith('data:')) {
    return trimmedPath;
  }
  const normalizedPath = trimmedPath.startsWith('/') ? trimmedPath : `/${trimmedPath}`;
  return `${req.protocol}://${req.get('host')}${normalizedPath}`;
}

// 发送短信验证码（登录场景）
router.post('/admin/acl/index/smsCode', async (req, res) => {
  try {
    const { phone, scene } = req.body || {};
    const finalScene = String(scene || 'login').toLowerCase();
    const finalPhone = normalizePhone(phone);
    if (!finalPhone) return res.error(400, '请输入手机号');
    if (!isValidCnPhone(finalPhone)) return res.error(400, '手机号格式不正确');
    if (finalScene !== 'login') return res.error(400, '不支持的验证码场景');

    const now = Date.now();
    const existing = smsCodeStore.get(finalPhone);
    if (existing && existing.lastSendAt && now - existing.lastSendAt < SMS_CODE_RESEND_MIN_MS) {
      const retryAfter = Math.ceil((SMS_CODE_RESEND_MIN_MS - (now - existing.lastSendAt)) / 1000);
      return res.error(429, `操作过于频繁，请${retryAfter}s后再试`);
    }

    const code = generateSmsCode();
    smsCodeStore.set(finalPhone, {
      code,
      expireAt: now + SMS_CODE_TTL_MS,
      lastSendAt: now
    });

    // 本地开发：把验证码打印到控制台
    console.log(`[smsCode][login] phone=${finalPhone} code=${code} ttl=${SMS_CODE_TTL_MS}ms`);

    return res.success({ expiresIn: Math.floor(SMS_CODE_TTL_MS / 1000) }, 'success');
  } catch (err) {
    console.log('发送短信验证码异常：', err);
    return res.error(500, '服务器内部错误，请稍后再试');
  }
});

// 登录接口
router.post('/admin/acl/index/login', async (req, res) => {
  try {
    const { loginType, username, phone, password, code } = req.body || {};
    const finalLoginType = String(loginType || 'account').toLowerCase();

    let result = [];
    if (finalLoginType === 'phonecode') {
      const finalPhone = normalizePhone(phone);
      if (!finalPhone) return res.error(400, '错误：请输入手机号');
      if (!isValidCnPhone(finalPhone)) return res.error(400, '手机号格式不正确');
      const finalCode = String(code || '').trim();
      if (!finalCode) return res.error(400, '请输入验证码');

      const record = smsCodeStore.get(finalPhone);
      if (!record) return res.error(401, '验证码已失效，请重新获取');
      if (Date.now() > record.expireAt) {
        smsCodeStore.delete(finalPhone);
        return res.error(401, '验证码已过期，请重新获取');
      }
      if (String(record.code) !== finalCode) return res.error(401, '验证码错误');

      // 验证码通过后立刻作废，防止重放
      smsCodeStore.delete(finalPhone);

      result = await getUserByPhone(finalPhone);
    } else if (finalLoginType === 'phone') {
      // 兼容旧的手机号+密码登录（若不需要可删除）
      if (!phone || !password) return res.error(400, '错误：请输入手机号和密码');
      const md5Password = md5(password);
      result = await userLoginByPhone(phone, md5Password);
    } else {
      if (!username || !password) return res.error(400, '错误：请输入用户名和密码');
      const md5Password = md5(password);
      result = await userLogin(username, md5Password);
    }

    if (result.length > 0) {
      const userInfo = result[0];
      const clientIp =
        (req.headers['x-forwarded-for'] && String(req.headers['x-forwarded-for']).split(',')[0].trim()) ||
        req.socket?.remoteAddress ||
        req.ip ||
        '';
      insertLoginLog(userInfo.user_id, clientIp, req.get('user-agent') || '');
      const tokens = issueTokenPair({
        userid: userInfo.id,
        username: userInfo.username
      });
      res.cookie(REFRESH_COOKIE_NAME, tokens.refreshToken, getRefreshCookieOptions());
      return res.success({ accessToken: tokens.accessToken }, 'success');
    }
    if (finalLoginType === 'phonecode') return res.error(404, '该手机号未注册，请先注册账号');
    res.error(401, finalLoginType === 'phone' ? '手机号或密码错误' : '用户名或密码错误');
  } catch (err) {
    console.log('登录接口异常：', err);
    res.error(500, '服务器内部错误，请稍后再试');
  }
});

// 注册接口（注册成功后直接登录并返回 token）
router.post('/admin/acl/index/register', async (req, res) => {
  try {
    const { username, password, confirmPassword, name, phone, avatar } = req.body || {};
    if (!username || !password) {
      return res.error(400, '错误：请输入用户名和密码');
    }
    if (confirmPassword != null && String(confirmPassword) !== String(password)) {
      return res.error(400, '两次输入的密码不一致');
    }

    const md5Password = md5(password);
    const defaultRoleId = process.env.DEFAULT_REGISTER_ROLE_ID
      ? Number(process.env.DEFAULT_REGISTER_ROLE_ID)
      : undefined;
    const defaultRoleName = process.env.DEFAULT_REGISTER_ROLE_NAME || '游客';
    const created = await registerUser({
      username,
      password: md5Password,
      name,
      phone,
      avatar,
      defaultRoleId,
      defaultRoleName,
    });

    const tokens = issueTokenPair({
      userid: created.id, // 注意：access token 使用 user 表自增主键 id
      username: String(username)
    });
    const clientIp =
      (req.headers['x-forwarded-for'] && String(req.headers['x-forwarded-for']).split(',')[0].trim()) ||
      req.socket?.remoteAddress ||
      req.ip ||
      '';
    insertLoginLog(created.user_id, clientIp, req.get('user-agent') || '');
    res.cookie(REFRESH_COOKIE_NAME, tokens.refreshToken, getRefreshCookieOptions());
    return res.success({ accessToken: tokens.accessToken }, 'success');
  } catch (err) {
    if (err && err.code === 'DUPLICATE_USERNAME') {
      return res.error(409, '用户名已存在');
    }
    if (err && err.code === 'VALIDATION_ERROR') {
      return res.error(400, err.message || '参数错误');
    }
    console.log('注册接口异常：', err);
    return res.error(500, '服务器内部错误，请稍后再试');
  }
});

// 刷新 access token（并轮换 refresh token）
router.post('/admin/acl/index/refresh', async (req, res) => {
  try {
    const refreshToken = req.cookies?.[REFRESH_COOKIE_NAME];
    if (!refreshToken) {
      return res.error(401, '未提供刷新令牌');
    }
    const tokens = rotateRefreshToken(refreshToken);
    res.cookie(REFRESH_COOKIE_NAME, tokens.refreshToken, getRefreshCookieOptions());
    res.success({ accessToken: tokens.accessToken }, 'success');
  } catch (err) {
    console.log('刷新令牌异常：', err);
    res.error(401, '刷新令牌无效或已过期');
  }
});

// 获取用户个人信息接口
router.get('/admin/acl/index/info', verifyToken, async (req, res) => {
  try {
    const userId = req.userId;
    const userInfo = await getUserPermissions(userId);
    if (!userInfo) {
      return res.error(404, '用户不存在');
    }
    const filteredUserInfo = {
      ...userInfo,
      routes: filterCodesByDecay(userInfo.businessUserId, userInfo.routes),
      buttons: filterCodesByDecay(userInfo.businessUserId, userInfo.buttons)
    };
    const avatarUrl = toPublicAvatarUrl(req, userInfo.avatar);
    res.send({
      code: 200,
      message: 'success',
      data: {
        ...filteredUserInfo,
        avatarUrl
      }
    });
  } catch (err) {
    console.log('获取用户信息异常：', err);
    res.error(500, '服务器内部错误，请稍后再试');
  }
});

// 更新当前登录用户头像
router.post('/admin/acl/index/updateAvatar', verifyToken, async (req, res) => {
  try {
    const userId = req.userId;
    const { avatar } = req.body || {};
    const avatarForSave = toPublicAvatarUrl(req, avatar);
    const result = await updateCurrentUserAvatar(userId, avatarForSave);
    if (!result.affectedRows) {
      return res.error(404, '用户不存在');
    }
    res.success({
      avatar: result.avatar,
      avatarUrl: toPublicAvatarUrl(req, result.avatar)
    }, 'success');
  } catch (err) {
    console.log('更新头像异常：', err);
    res.error(500, '服务器内部错误，请稍后再试');
  }
});

// 退出登录
router.post('/admin/acl/index/logout', verifyToken, async (req, res) => {
  try {
    const refreshToken = req.cookies?.[REFRESH_COOKIE_NAME];
    if (refreshToken) {
      try {
        revokeRefreshToken(refreshToken);
      } catch (error) {
        // refresh token 失效时不阻断退出流程
      }
    }
    res.clearCookie(REFRESH_COOKIE_NAME, getRefreshCookieOptions());
    res.send({
      code: 200,
      message: 'success',
      data: null,
      ok: true
    });
  } catch (err) {
    console.log('退出登录异常：', err);
    res.send({
      code: 200,
      message: 'success',
      data: null,
      ok: true
    });
  }
});

// 清空当前用户的权限衰减（手动恢复权限）
router.post('/admin/acl/index/clear-decay', verifyToken, async (req, res) => {
  try {
    const userId = req.userId;
    const [userInfo] = await getUserPermissions(userId);
    if (!userInfo) {
      return res.error(404, '用户不存在');
    }
    // 清除当前业务用户的衰减状态
    clearRiskDecay(userInfo.businessUserId);
    res.success(null, '已清空权限衰减，权限已恢复');
  } catch (err) {
    console.log('清空权限衰减异常：', err);
    res.error(500, '服务器内部错误，请稍后再试');
  }
});

module.exports = router;
