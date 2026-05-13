const getConnection = require('../../dataBase/db');

const DEFAULT_SETTINGS = {
  ai_monitoring_enabled: true,
  alert_level: 'high_risk_lock'
};

function normalizeSettings(raw) {
  const base = { ...DEFAULT_SETTINGS };
  if (!raw || typeof raw !== 'object') return base;
  if (typeof raw.ai_monitoring_enabled === 'boolean') {
    base.ai_monitoring_enabled = raw.ai_monitoring_enabled;
  }
  const al = String(raw.alert_level || '').trim();
  if (['record_only', 'high_risk_lock', 'all_notify'].includes(al)) {
    base.alert_level = al;
  }
  return base;
}

function isAdministrator(userPerm) {
  if (!userPerm) return false;
  const roles = userPerm.roles || [];
  const roleIds = (userPerm.roleIds || []).map((x) => Number(x));
  if (roles.some((r) => r === '超级管理员')) return true;
  return roleIds.includes(1);
}

async function userTableHasSecuritySettingsColumn(connection) {
  try {
    await connection.query('SELECT security_settings FROM user LIMIT 1');
    return true;
  } catch (e) {
    if (e && e.code === 'ER_BAD_FIELD_ERROR') return false;
    throw e;
  }
}

async function readSecuritySettings(loginUserId, businessUserId, connection) {
  const hasCol = await userTableHasSecuritySettingsColumn(connection);
  if (hasCol) {
    const [rows] = await connection.query('SELECT security_settings FROM user WHERE id = ? LIMIT 1', [
      loginUserId
    ]);
    if (rows.length) {
      let raw = rows[0].security_settings;
      if (raw == null) return { ...DEFAULT_SETTINGS };
      if (typeof raw === 'string') {
        try {
          raw = JSON.parse(raw);
        } catch {
          return { ...DEFAULT_SETTINGS };
        }
      }
      return normalizeSettings(raw);
    }
  }
  try {
    const [rows2] = await connection.query(
      'SELECT ai_monitoring_enabled, alert_level FROM user_security_settings WHERE user_id = ? LIMIT 1',
      [businessUserId]
    );
    if (!rows2.length) return { ...DEFAULT_SETTINGS };
    return normalizeSettings({
      ai_monitoring_enabled: Boolean(rows2[0].ai_monitoring_enabled),
      alert_level: rows2[0].alert_level
    });
  } catch (e) {
    if (e && (e.code === 'ER_NO_SUCH_TABLE' || e.code === '42S02')) {
      return { ...DEFAULT_SETTINGS };
    }
    throw e;
  }
}

async function writeSecuritySettings(loginUserId, businessUserId, payload, connection) {
  const current = await readSecuritySettings(loginUserId, businessUserId, connection);
  const next = normalizeSettings({
    ...current,
    ...payload,
    ai_monitoring_enabled:
      typeof payload.ai_monitoring_enabled === 'boolean'
        ? payload.ai_monitoring_enabled
        : current.ai_monitoring_enabled,
    alert_level: payload.alert_level != null ? payload.alert_level : current.alert_level
  });

  const hasCol = await userTableHasSecuritySettingsColumn(connection);
  if (hasCol) {
    await connection.query('UPDATE user SET security_settings = ? WHERE id = ?', [JSON.stringify(next), loginUserId]);
    return next;
  }

  try {
    await connection.query(
      `INSERT INTO user_security_settings (user_id, ai_monitoring_enabled, alert_level)
       VALUES (?,?,?)
       ON DUPLICATE KEY UPDATE ai_monitoring_enabled = VALUES(ai_monitoring_enabled), alert_level = VALUES(alert_level)`,
      [businessUserId, next.ai_monitoring_enabled ? 1 : 0, next.alert_level]
    );
  } catch (e) {
    if (e && (e.code === 'ER_NO_SUCH_TABLE' || e.code === '42S02')) {
      console.warn('[account-security] user_security_settings 表不存在，无法持久化安全设置');
    } else {
      throw e;
    }
  }
  return next;
}

async function insertLoginLog(businessUserId, ip, userAgent) {
  let connection = null;
  try {
    connection = await getConnection();
    await connection.query(
      `INSERT INTO user_login_log (user_id, login_time, ip_address, user_agent, is_abnormal)
       VALUES (?, NOW(), ?, ?, 0)`,
      [businessUserId, String(ip || '').slice(0, 64), String(userAgent || '').slice(0, 512)]
    );
  } catch (e) {
    if (e && (e.code === 'ER_NO_SUCH_TABLE' || e.code === '42S02')) {
      console.warn('[account-security] user_login_log 表不存在，跳过登录日志写入');
      return;
    }
    console.warn('[account-security] 写入登录日志失败:', e.message);
  } finally {
    if (connection) connection.release();
  }
}

async function fetchLastRedDecayReason(connection, businessUserId) {
  const [rows] = await connection.query(
    `SELECT trigger_reason, created_at FROM risk_event
     WHERE user_id = ? AND risk_level = 'red'
     ORDER BY created_at DESC LIMIT 1`,
    [businessUserId]
  );
  if (!rows.length) return null;
  let tr = rows[0].trigger_reason;
  if (typeof tr === 'string') {
    try {
      tr = JSON.parse(tr);
    } catch {
      tr = { summary: String(tr) };
    }
  }
  return { trigger_reason: tr, created_at: rows[0].created_at };
}

async function fetchRiskStats(connection, businessUserId) {
  const [rows] = await connection.query(
    `SELECT risk_level, COUNT(*) AS c FROM risk_event WHERE user_id = ? GROUP BY risk_level`,
    [businessUserId]
  );
  const byLevel = { green: 0, yellow: 0, orange: 0, red: 0 };
  let total = 0;
  for (const r of rows || []) {
    const lv = String(r.risk_level);
    const c = Number(r.c) || 0;
    if (byLevel[lv] != null) byLevel[lv] += c;
    total += c;
  }
  const [last] = await connection.query(
    `SELECT created_at, risk_level FROM risk_event WHERE user_id = ? ORDER BY created_at DESC LIMIT 1`,
    [businessUserId]
  );
  return {
    total,
    by_level: byLevel,
    last_event_at: last.length ? last[0].created_at : null,
    last_risk_level: last.length ? last[0].risk_level : null
  };
}

async function fetchRiskTrend7d(connection, businessUserId) {
  const [rows] = await connection.query(
    `SELECT DATE(created_at) AS d, AVG(risk_score) AS avg_score, MAX(risk_score) AS max_score
     FROM risk_event
     WHERE user_id = ? AND created_at >= DATE_SUB(CURDATE(), INTERVAL 6 DAY)
     GROUP BY DATE(created_at)
     ORDER BY d ASC`,
    [businessUserId]
  );
  return (rows || []).map((r) => ({
    date: String(r.d),
    avg_score: r.avg_score != null ? Number(r.avg_score) : 0,
    max_score: r.max_score != null ? Number(r.max_score) : 0
  }));
}

module.exports = {
  DEFAULT_SETTINGS,
  normalizeSettings,
  isAdministrator,
  readSecuritySettings,
  writeSecuritySettings,
  insertLoginLog,
  fetchLastRedDecayReason,
  fetchRiskStats,
  fetchRiskTrend7d
};
