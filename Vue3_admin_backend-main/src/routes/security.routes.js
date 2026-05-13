const express = require('express');
const router = express.Router();
const { verifyToken } = require('../../utils/verifyToken');
const { getUserPermissions } = require('../../dataBase/api');
const getConnection = require('../../dataBase/db');
const { clearRiskDecay, getDecayStateSnapshot } = require('../services/permission-guard.service');
const {
  isAdministrator,
  readSecuritySettings,
  writeSecuritySettings,
  fetchLastRedDecayReason,
  fetchRiskStats,
  fetchRiskTrend7d
} = require('../services/account-security.service');

function parseTriggerReason(row) {
  if (!row || row.trigger_reason == null) return null;
  let tr = row.trigger_reason;
  if (typeof tr === 'string') {
    try {
      tr = JSON.parse(tr);
    } catch {
      tr = { raw: tr };
    }
  }
  return tr;
}

function summarizeTrigger(tr) {
  if (!tr || typeof tr !== 'object') return '';
  if (typeof tr.summary === 'string') return tr.summary;
  if (typeof tr.message === 'string') return tr.message;
  try {
    const s = JSON.stringify(tr);
    return s.length > 120 ? `${s.slice(0, 117)}...` : s;
  } catch {
    return '';
  }
}

function parseUserAgentShort(ua) {
  const s = String(ua || '');
  if (!s) return '未知';
  if (/Edg\//i.test(s)) return 'Edge';
  if (/Chrome\//i.test(s) && !/Chromium/i.test(s)) return 'Chrome';
  if (/Firefox\//i.test(s)) return 'Firefox';
  if (/Safari\//i.test(s) && !/Chrome/i.test(s)) return 'Safari';
  if (/MSIE|Trident/i.test(s)) return 'IE';
  return s.length > 48 ? `${s.slice(0, 45)}...` : s;
}

/** GET /security/risk-events */
router.get('/security/risk-events', verifyToken, async (req, res) => {
  let connection = null;
  try {
    const userPerm = await getUserPermissions(req.userId);
    if (!userPerm) return res.error(404, '用户不存在');

    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const pageSize = Math.min(100, Math.max(1, parseInt(String(req.query.pageSize || '10'), 10) || 10));
    let filterUserId = userPerm.businessUserId;
    if (req.query.user_id != null && String(req.query.user_id).trim() !== '') {
      if (!isAdministrator(userPerm)) {
        return res.error(403, '无权查看其他用户的风险事件');
      }
      filterUserId = Number(req.query.user_id);
      if (!Number.isFinite(filterUserId)) {
        return res.error(400, 'user_id 无效');
      }
    }

    const riskLevel = req.query.risk_level ? String(req.query.risk_level).trim() : '';
    const startTime = req.query.start_time ? String(req.query.start_time).trim() : '';
    const endTime = req.query.end_time ? String(req.query.end_time).trim() : '';

    const where = ['user_id = ?'];
    const params = [filterUserId];
    const allowedLevels = ['green', 'yellow', 'orange', 'red'];
    if (riskLevel && allowedLevels.includes(riskLevel)) {
      where.push('risk_level = ?');
      params.push(riskLevel);
    }
    if (startTime) {
      where.push('created_at >= ?');
      params.push(startTime);
    }
    if (endTime) {
      where.push('created_at <= ?');
      params.push(endTime);
    }

    connection = await getConnection();
    const whereSql = where.join(' AND ');
    const [countRows] = await connection.query(
      `SELECT COUNT(*) AS total FROM risk_event WHERE ${whereSql}`,
      params
    );
    const total = Number(countRows[0].total) || 0;
    const offset = (page - 1) * pageSize;
    const [rows] = await connection.query(
      `SELECT event_id, risk_score, risk_level, trigger_reason, action_taken, is_llm_verified, llm_verdict, created_at
       FROM risk_event WHERE ${whereSql}
       ORDER BY created_at DESC
       LIMIT ? OFFSET ?`,
      [...params, pageSize, offset]
    );

    const records = (rows || []).map((r) => ({
      event_id: r.event_id,
      risk_score: r.risk_score != null ? Number(r.risk_score) : 0,
      risk_level: r.risk_level,
      trigger_reason: parseTriggerReason(r),
      action_taken: r.action_taken,
      is_llm_verified: Boolean(r.is_llm_verified),
      llm_verdict: r.llm_verdict,
      created_at: r.created_at,
      trigger_summary: summarizeTrigger(parseTriggerReason(r))
    }));

    return res.success({ records, total, page, pageSize });
  } catch (err) {
    console.error('[security] risk-events', err);
    return res.error(500, '服务器内部错误');
  } finally {
    if (connection) connection.release();
  }
});

/** GET /security/user-profile */
router.get('/security/user-profile', verifyToken, async (req, res) => {
  let connection = null;
  try {
    const userPerm = await getUserPermissions(req.userId);
    if (!userPerm) return res.error(404, '用户不存在');

    let targetBiz = userPerm.businessUserId;
    if (req.query.user_id != null && String(req.query.user_id).trim() !== '') {
      if (!isAdministrator(userPerm)) {
        return res.error(403, '无权查看其他用户画像');
      }
      const q = Number(req.query.user_id);
      if (!Number.isFinite(q)) return res.error(400, 'user_id 无效');
      targetBiz = q;
    }

    const includeRiskStats = String(req.query.include_risk_stats || '') === '1';

    connection = await getConnection();
    const [rows] = await connection.query(
      `SELECT common_ip_segments, login_hour_distribution, hourly_ops_mean, sensitive_ops_ratio, baseline_window_days
       FROM user_behavior_profile WHERE user_id = ? LIMIT 1`,
      [targetBiz]
    );

    if (!rows.length) {
      const payload = {
        profile: null,
        message: '画像尚未建立，请正常使用系统3-7天后自动生成',
        risk_stats: includeRiskStats ? await fetchRiskStats(connection, targetBiz) : undefined
      };
      return res.success(payload);
    }

    const p = rows[0];
    let commonIpSegments = p.common_ip_segments;
    let loginHourDistribution = p.login_hour_distribution;
    if (typeof commonIpSegments === 'string') {
      try {
        commonIpSegments = JSON.parse(commonIpSegments);
      } catch {
        commonIpSegments = [];
      }
    }
    if (typeof loginHourDistribution === 'string') {
      try {
        loginHourDistribution = JSON.parse(loginHourDistribution);
      } catch {
        loginHourDistribution = [];
      }
    }

    const profile = {
      common_ip_segments: commonIpSegments,
      login_hour_distribution: loginHourDistribution,
      hourly_ops_mean: p.hourly_ops_mean != null ? Number(p.hourly_ops_mean) : 0,
      sensitive_ops_ratio: p.sensitive_ops_ratio != null ? Number(p.sensitive_ops_ratio) : 0,
      baseline_window_days: Number(p.baseline_window_days) || 7
    };

    const risk_stats = includeRiskStats
      ? await fetchRiskStats(connection, targetBiz)
      : undefined;

    return res.success({ profile, message: null, risk_stats });
  } catch (err) {
    console.error('[security] user-profile', err);
    return res.error(500, '服务器内部错误');
  } finally {
    if (connection) connection.release();
  }
});

/** GET /security/decay-status */
router.get('/security/decay-status', verifyToken, async (req, res) => {
  let connection = null;
  try {
    const userPerm = await getUserPermissions(req.userId);
    if (!userPerm) return res.error(404, '用户不存在');

    const snap = getDecayStateSnapshot(userPerm.businessUserId);
    connection = await getConnection();
    const lastRed = await fetchLastRedDecayReason(connection, userPerm.businessUserId);

    const is_decayed = snap.active;
    const remaining_minutes = is_decayed ? Math.ceil(snap.remainingMs / 60000) : 0;
    let decay_reason = null;
    if (lastRed && lastRed.trigger_reason) {
      decay_reason = lastRed.trigger_reason;
    }

    return res.success({
      is_decayed,
      risk_level: snap.riskLevel,
      remaining_minutes,
      decay_reason,
      blocked_menu_count: snap.blockedMenuCount
    });
  } catch (err) {
    console.error('[security] decay-status', err);
    return res.error(500, '服务器内部错误');
  } finally {
    if (connection) connection.release();
  }
});

/** PUT /security/settings */
router.put('/security/settings', verifyToken, async (req, res) => {
  let connection = null;
  try {
    const userPerm = await getUserPermissions(req.userId);
    if (!userPerm) return res.error(404, '用户不存在');

    const { ai_monitoring_enabled, alert_level } = req.body || {};
    if (
      ai_monitoring_enabled != null &&
      typeof ai_monitoring_enabled !== 'boolean'
    ) {
      return res.error(400, 'ai_monitoring_enabled 必须为布尔值');
    }
    if (alert_level != null) {
      const al = String(alert_level);
      if (!['record_only', 'high_risk_lock', 'all_notify'].includes(al)) {
        return res.error(400, 'alert_level 取值无效');
      }
    }

    connection = await getConnection();
    await connection.beginTransaction();
    try {
      const saved = await writeSecuritySettings(
        req.userId,
        userPerm.businessUserId,
        {
          ...(ai_monitoring_enabled != null ? { ai_monitoring_enabled } : {}),
          ...(alert_level != null ? { alert_level } : {})
        },
        connection
      );
      await connection.commit();
      return res.success(saved);
    } catch (e) {
      await connection.rollback();
      throw e;
    }
  } catch (err) {
    console.error('[security] settings', err);
    return res.error(500, '服务器内部错误');
  } finally {
    if (connection) connection.release();
  }
});

/** GET /security/settings — 便于前端初始化表单 */
router.get('/security/settings', verifyToken, async (req, res) => {
  let connection = null;
  try {
    const userPerm = await getUserPermissions(req.userId);
    if (!userPerm) return res.error(404, '用户不存在');
    connection = await getConnection();
    const settings = await readSecuritySettings(req.userId, userPerm.businessUserId, connection);
    return res.success(settings);
  } catch (err) {
    console.error('[security] settings get', err);
    return res.error(500, '服务器内部错误');
  } finally {
    if (connection) connection.release();
  }
});

/** POST /security/decay/remove */
router.post('/security/decay/remove', verifyToken, async (req, res) => {
  let connection = null;
  try {
    const userPerm = await getUserPermissions(req.userId);
    if (!userPerm) return res.error(404, '用户不存在');
    if (!isAdministrator(userPerm)) {
      return res.error(403, '仅管理员可解除权限衰减');
    }

    const { target_user_id, reason } = req.body || {};
    const targetBiz = Number(target_user_id);
    if (!Number.isFinite(targetBiz)) {
      return res.error(400, 'target_user_id 无效');
    }
    const adminReason = String(reason || '').trim();
    if (!adminReason) {
      return res.error(400, '请填写解除原因');
    }

    clearRiskDecay(targetBiz);

    const trigger_reason = {
      action: 'manual_decay_removed',
      operator_user_id: userPerm.businessUserId,
      operator_login_id: req.userId,
      operator_username: userPerm.name,
      reason: adminReason
    };

    connection = await getConnection();
    await connection.query(
      `INSERT INTO risk_event (user_id, risk_score, risk_level, trigger_reason, action_taken, is_llm_verified, llm_verdict, created_at)
       VALUES (?, 0.00, 'green', ?, 'manual_decay_removed', 0, NULL, NOW())`,
      [targetBiz, JSON.stringify(trigger_reason)]
    );

    return res.success({ ok: true, target_user_id: targetBiz });
  } catch (err) {
    console.error('[security] decay/remove', err);
    return res.error(500, '服务器内部错误');
  } finally {
    if (connection) connection.release();
  }
});

/** GET /security/login-history */
router.get('/security/login-history', verifyToken, async (req, res) => {
  let connection = null;
  try {
    const userPerm = await getUserPermissions(req.userId);
    if (!userPerm) return res.error(404, '用户不存在');

    let filterUserId = userPerm.businessUserId;
    if (req.query.user_id != null && String(req.query.user_id).trim() !== '') {
      if (!isAdministrator(userPerm)) {
        return res.error(403, '无权查看其他用户登录记录');
      }
      filterUserId = Number(req.query.user_id);
      if (!Number.isFinite(filterUserId)) return res.error(400, 'user_id 无效');
    }

    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const pageSize = Math.min(200, Math.max(1, parseInt(String(req.query.pageSize || '20'), 10) || 20));

    connection = await getConnection();

    let profile = null;
    const [pRows] = await connection.query(
      'SELECT common_ip_segments, login_hour_distribution FROM user_behavior_profile WHERE user_id = ? LIMIT 1',
      [filterUserId]
    );
    if (pRows.length) {
      let segs = pRows[0].common_ip_segments;
      let hours = pRows[0].login_hour_distribution;
      if (typeof segs === 'string') {
        try {
          segs = JSON.parse(segs);
        } catch {
          segs = [];
        }
      }
      if (typeof hours === 'string') {
        try {
          hours = JSON.parse(hours);
        } catch {
          hours = [];
        }
      }
      profile = { common_ip_segments: segs || [], login_hour_distribution: hours || [] };
    }

    const [countRows] = await connection.query(
      'SELECT COUNT(*) AS total FROM user_login_log WHERE user_id = ?',
      [filterUserId]
    );
    const total = Number(countRows[0].total) || 0;
    const offset = (page - 1) * pageSize;
    const [logs] = await connection.query(
      `SELECT log_id, login_time, ip_address, user_agent, is_abnormal
       FROM user_login_log WHERE user_id = ?
       ORDER BY login_time DESC
       LIMIT ? OFFSET ?`,
      [filterUserId, pageSize, offset]
    );

    const ipPrefixes = (profile?.common_ip_segments || []).map((x) => String(x));
    const hourWeights = profile?.login_hour_distribution || [];

    const records = (logs || []).map((row) => {
      const ip = String(row.ip_address || '');
      const ipParts = ip.split('.');
      const prefix2 = ipParts.length >= 2 ? `${ipParts[0]}.${ipParts[1]}` : ip;
      const hour = new Date(row.login_time).getHours();
      let abnormalFlag = Boolean(row.is_abnormal);
      if (profile) {
        const ipOk = ipPrefixes.length === 0 || ipPrefixes.some((p) => prefix2.startsWith(String(p)) || ip.startsWith(String(p)));
        const hourArr = Array.isArray(hourWeights) ? hourWeights : [];
        const hourOk =
          !hourArr.length ||
          (hourArr[hour] != null && Number(hourArr[hour]) > 0) ||
          hourArr.reduce((a, b) => a + (Number(b) || 0), 0) === 0;
        if (!ipOk || !hourOk) abnormalFlag = true;
      }
      return {
        log_id: row.log_id,
        login_time: row.login_time,
        ip_address: ip,
        user_agent: row.user_agent,
        device_label: parseUserAgentShort(row.user_agent),
        is_abnormal: abnormalFlag ? 1 : 0
      };
    });

    const [stats] = await connection.query(
      `SELECT
         COUNT(*) AS total_logins,
         SUM(CASE WHEN is_abnormal = 1 THEN 1 ELSE 0 END) AS abnormal_db,
         (SELECT ip_address FROM user_login_log WHERE user_id = ? ORDER BY login_time DESC LIMIT 1) AS last_ip
       FROM user_login_log WHERE user_id = ?`,
      [filterUserId, filterUserId]
    );
    const abnormal_count = records.filter((r) => r.is_abnormal).length;

    return res.success({
      records,
      total,
      page,
      pageSize,
      stats: {
        total_logins: Number(stats[0]?.total_logins) || 0,
        abnormal_count,
        last_ip: stats[0]?.last_ip || ''
      }
    });
  } catch (err) {
    if (err && (err.code === 'ER_NO_SUCH_TABLE' || err.code === '42S02')) {
      return res.success({
        records: [],
        total: 0,
        page: 1,
        pageSize: 20,
        stats: { total_logins: 0, abnormal_count: 0, last_ip: '' },
        message: '登录日志表尚未创建'
      });
    }
    console.error('[security] login-history', err);
    return res.error(500, '服务器内部错误');
  } finally {
    if (connection) connection.release();
  }
});

/** POST /security/login-log/:logId/mark */
router.post('/security/login-log/:logId/mark', verifyToken, async (req, res) => {
  let connection = null;
  try {
    const userPerm = await getUserPermissions(req.userId);
    if (!userPerm) return res.error(404, '用户不存在');

    const logId = Number(req.params.logId);
    if (!Number.isFinite(logId)) return res.error(400, 'logId 无效');
    const { mark } = req.body || {};
    const m = String(mark || '');
    if (!['abnormal', 'safe'].includes(m)) {
      return res.error(400, 'mark 须为 abnormal 或 safe');
    }

    connection = await getConnection();
    const [rows] = await connection.query('SELECT user_id FROM user_login_log WHERE log_id = ? LIMIT 1', [logId]);
    if (!rows.length) return res.error(404, '记录不存在');
    if (Number(rows[0].user_id) !== Number(userPerm.businessUserId) && !isAdministrator(userPerm)) {
      return res.error(403, '无权操作该记录');
    }

    const abnormal = m === 'abnormal' ? 1 : 0;
    await connection.query('UPDATE user_login_log SET is_abnormal = ? WHERE log_id = ?', [abnormal, logId]);
    return res.success({ log_id: logId, is_abnormal: abnormal });
  } catch (err) {
    if (err && (err.code === 'ER_NO_SUCH_TABLE' || err.code === '42S02')) {
      return res.error(503, '登录日志表尚未创建');
    }
    console.error('[security] login-log mark', err);
    return res.error(500, '服务器内部错误');
  } finally {
    if (connection) connection.release();
  }
});

/** GET /security/admin/risk-trend — 管理员：近7天风险分趋势 */
router.get('/security/admin/risk-trend', verifyToken, async (req, res) => {
  let connection = null;
  try {
    const userPerm = await getUserPermissions(req.userId);
    if (!userPerm) return res.error(404, '用户不存在');
    if (!isAdministrator(userPerm)) return res.error(403, '无权访问');

    const uid = Number(req.query.user_id);
    if (!Number.isFinite(uid)) return res.error(400, 'user_id 无效');

    connection = await getConnection();
    const series = await fetchRiskTrend7d(connection, uid);
    return res.success({ series });
  } catch (err) {
    console.error('[security] admin risk-trend', err);
    return res.error(500, '服务器内部错误');
  } finally {
    if (connection) connection.release();
  }
});

/** GET /security/admin/user-risk-level — 用户列表安全状态批量查询 */
router.get('/security/admin/user-risk-levels', verifyToken, async (req, res) => {
  let connection = null;
  try {
    const userPerm = await getUserPermissions(req.userId);
    if (!userPerm) return res.error(404, '用户不存在');
    if (!isAdministrator(userPerm)) return res.error(403, '无权访问');

    connection = await getConnection();
    const [rows] = await connection.query(
      `SELECT e.user_id, e.risk_level, e.created_at
       FROM risk_event e
       INNER JOIN (
         SELECT user_id, MAX(created_at) AS mx FROM risk_event GROUP BY user_id
       ) t ON e.user_id = t.user_id AND e.created_at = t.mx`
    );
    const map = {};
    for (const r of rows || []) {
      map[String(r.user_id)] = { risk_level: r.risk_level, updated_at: r.created_at };
    }
    return res.success(map);
  } catch (err) {
    console.error('[security] admin user-risk-levels', err);
    return res.error(500, '服务器内部错误');
  } finally {
    if (connection) connection.release();
  }
});

module.exports = router;
