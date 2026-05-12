const crypto = require('crypto');
const getConnection = require('../../dataBase/db');
const { verifyAccessToken } = require('../../utils/tokenService');
const { ensureUserProfileInitialized } = require('../services/behavior-profile.service');
const { evaluateRiskScore, runPostRiskActions } = require('../services/risk-scoring.service');

const userIdCache = new Map();
const frequencyCounter = new Map();
const USER_ID_CACHE_TTL_MS = 5 * 60 * 1000;
const WINDOW_1M_MS = 60 * 1000;
const WINDOW_5M_MS = 5 * 60 * 1000;
const WINDOW_15M_MS = 15 * 60 * 1000;

function shouldSkipPath(pathname) {
  if (!pathname) return true;
  if (pathname.startsWith('/static')) return true;
  if (pathname.startsWith('/api/static')) return true;
  if (pathname.startsWith('/public')) return true;
  return /\.(js|css|png|jpg|jpeg|gif|svg|ico|woff|woff2|map)$/i.test(pathname);
}

function getClientIp(req) {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return req.ip || req.connection?.remoteAddress || '';
}

function getRequestPayload(req) {
  return {
    query: req.query || {},
    params: req.params || {},
    body: req.body || {}
  };
}

function getPayloadLength(payload) {
  try {
    return JSON.stringify(payload).length;
  } catch (error) {
    return 0;
  }
}

function hasSpecialPattern(payloadText) {
  const pattern = /<\s*script|script\s*>|union\s+select|(\bor\b|\band\b)\s+\d=\d|--|\/\*|\*\/|drop\s+table|sleep\s*\(/i;
  return pattern.test(payloadText);
}

function isBatchOperation(payload) {
  const checkValue = (value) => {
    if (Array.isArray(value)) return value.length > 1;
    if (value && typeof value === 'object') {
      return Object.values(value).some((item) => checkValue(item));
    }
    if (typeof value === 'string') {
      if (/,\s*/.test(value)) {
        return value.split(',').filter(Boolean).length > 1;
      }
    }
    return false;
  };
  return checkValue(payload);
}

function getMenuCode(req) {
  return req.headers['x-menu-code'] || req.body?.menuCode || req.query?.menuCode || null;
}

function generateSessionId(req, authUserId) {
  const headerSession = req.headers['x-session-id'] || req.headers['session-id'];
  if (headerSession) return String(headerSession);
  return `${authUserId || 'guest'}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
}

async function resolveBusinessUserId(authUserId) {
  const numericId = Number(authUserId);
  if (!numericId) return null;

  const cached = userIdCache.get(numericId);
  if (cached && cached.expireAt > Date.now()) return cached.businessUserId;

  let connection = null;
  try {
    connection = await getConnection();
    const [rows] = await connection.query(
      'SELECT user_id FROM user WHERE id = ? LIMIT 1',
      [numericId]
    );
    if (!rows || rows.length === 0) return null;

    const businessUserId = rows[0].user_id;
    userIdCache.set(numericId, {
      businessUserId,
      expireAt: Date.now() + USER_ID_CACHE_TTL_MS
    });
    return businessUserId;
  } finally {
    if (connection) connection.release();
  }
}

function updateFrequencyCounter(businessUserId) {
  if (!businessUserId) return { oneMinute: 0, fiveMinutes: 0, fifteenMinutes: 0 };

  const now = Date.now();
  const old = frequencyCounter.get(businessUserId) || [];
  const recent = old.filter((ts) => now - ts <= WINDOW_15M_MS);
  recent.push(now);
  frequencyCounter.set(businessUserId, recent);

  return {
    oneMinute: recent.filter((ts) => now - ts <= WINDOW_1M_MS).length,
    fiveMinutes: recent.filter((ts) => now - ts <= WINDOW_5M_MS).length,
    fifteenMinutes: recent.length
  };
}

function extractAuthUserId(req) {
  if (req.userId) return req.userId;

  const authorization = req.headers.authorization || '';
  const bearerToken = authorization.startsWith('Bearer ')
    ? authorization.slice(7)
    : '';
  const token = bearerToken || req.headers.token;
  if (!token) return null;

  try {
    const decoded = verifyAccessToken(token);
    return decoded.userid;
  } catch (error) {
    return null;
  }
}

async function writeBehaviorLog(logData) {
  if (typeof global !== 'undefined' && global.__BEHAVIOR_LOG_WRITE_FAIL_TEST__) {
    throw new Error('simulated behavior log write failure');
  }
  let connection = null;
  try {
    connection = await getConnection();
    const sql = `
      INSERT INTO user_behavior_log (
        user_id,
        session_id,
        ip_address,
        request_path,
        request_method,
        menu_code,
        param_length,
        param_has_special,
        is_batch_operation,
        timestamp
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;
    await connection.query(sql, [
      logData.user_id,
      logData.session_id,
      logData.ip_address,
      logData.request_path,
      logData.request_method,
      logData.menu_code,
      logData.param_length,
      logData.param_has_special,
      logData.is_batch_operation,
      logData.timestamp
    ]);
  } finally {
    if (connection) connection.release();
  }
}

function behaviorCollector() {
  return async (req, res, next) => {
    if (shouldSkipPath(req.path)) {
      return next();  // 若进入if内，会退出这个behaviorCollector中间件，继续执行其他代码。
    }

    const authUserId = extractAuthUserId(req);
    if (!authUserId) {
      return next();
    }

    const payload = getRequestPayload(req);
    const payloadText = JSON.stringify(payload);
    const paramLength = getPayloadLength(payload);
    const paramHasSpecial = hasSpecialPattern(payloadText) ? 1 : 0;
    const batchOperation = isBatchOperation(payload) ? 1 : 0;

    let businessUserId = null;
    try {
      businessUserId = await resolveBusinessUserId(authUserId);
    } catch (error) {
      console.error('解析业务user_id失败:', error);
      return next();
    }
    if (!businessUserId) {
      return next();
    }

    req.behaviorFrequency = updateFrequencyCounter(businessUserId);
    req.businessUserId = businessUserId;

    const logData = {
      user_id: businessUserId,
      session_id: generateSessionId(req, authUserId),
      ip_address: getClientIp(req),
      request_path: req.originalUrl || req.path,
      request_method: req.method,
      menu_code: getMenuCode(req),
      param_length: paramLength,
      param_has_special: paramHasSpecial,
      is_batch_operation: batchOperation,
      timestamp: new Date()
    };

    // 第二阶段：同步评分（仅内存计算 + 画像查询），确保请求路径上快速得到风险等级。
    let scoreResult = null;
    try {
      scoreResult = await evaluateRiskScore({
        authUserId: Number(authUserId),
        userId: Number(businessUserId),
        ipAddress: logData.ip_address,
        requestPath: logData.request_path,
        requestMethod: logData.request_method,
        menuCode: logData.menu_code,
        paramLength: logData.param_length,
        paramHasSpecial: logData.param_has_special,
        isBatchOperation: logData.is_batch_operation,
        frequency: req.behaviorFrequency,
        timestamp: logData.timestamp
      });
      req.riskScore = scoreResult;
    } catch (error) {
      console.error('实时风险评分失败:', error);
    }

    setImmediate(async () => {
      // 这个回调会在下一个事件循环阶段执行
      try {
        await writeBehaviorLog(logData); // 异步操作
        await ensureUserProfileInitialized(authUserId); // 异步操作
        if (scoreResult) {
          await runPostRiskActions(Number(businessUserId), scoreResult);
        }
      } catch (error) {
        console.error('写入用户行为日志失败:', error);
      }
    });

    next(); // 立即执行，不等待上面的任何异步操作
  };
}

/** 仅测试：清空内存滑窗与 user_id 缓存 */
function resetBehaviorCollectorForTests() {
  userIdCache.clear();
  frequencyCounter.clear();
}

/**
 * 仅测试：读取当前滑窗计数（不追加新时间戳）
 * @param {number} businessUserId
 */
function getWindowCountsForTest(businessUserId) {
  const now = Date.now();
  const recent = (frequencyCounter.get(businessUserId) || []).filter(
    (ts) => now - ts <= WINDOW_15M_MS
  );
  return {
    oneMinute: recent.filter((ts) => now - ts <= WINDOW_1M_MS).length,
    fiveMinutes: recent.filter((ts) => now - ts <= WINDOW_5M_MS).length,
    fifteenMinutes: recent.length
  };
}

module.exports = {
  behaviorCollector,
  resetBehaviorCollectorForTests,
  getWindowCountsForTest
};
