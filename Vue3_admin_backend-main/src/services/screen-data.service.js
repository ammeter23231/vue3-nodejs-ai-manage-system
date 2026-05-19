const getConnection = require('../../dataBase/db');
const { countActiveDecays } = require('./permission-guard.service');

const WEEKDAY_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function dayKey(d) {
  if (!d) return '';
  if (d instanceof Date) return d.toISOString().slice(0, 10);
  const s = String(d);
  return s.length >= 10 ? s.slice(0, 10) : s;
}

function last7DayKeys() {
  const keys = [];
  for (let i = 6; i >= 0; i -= 1) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    keys.push(d.toISOString().slice(0, 10));
  }
  return keys;
}

function ipSegment(ip) {
  const parts = String(ip || '').split('.');
  if (parts.length >= 2) return `${parts[0]}.${parts[1]}.*.*`;
  return String(ip || '—');
}

function inferLogRiskLevel(row) {
  if (row.latest_risk_level) return row.latest_risk_level;
  if (Number(row.param_has_special) === 1) return 'yellow';
  if (Number(row.is_batch_operation) === 1) return 'orange';
  return 'green';
}

async function buildSecurityOverview(connection) {
  const [[u]] = await connection.query('SELECT COUNT(*) AS c FROM user');
  const [[todayRisk]] = await connection.query(
    `SELECT COUNT(*) AS c FROM risk_event WHERE DATE(created_at) = CURDATE()`
  );
  const [[todayRed]] = await connection.query(
    `SELECT COUNT(*) AS c FROM risk_event WHERE DATE(created_at) = CURDATE() AND risk_level = 'red'`
  );
  const [[todayLogs]] = await connection.query(
    `SELECT COUNT(*) AS c FROM user_behavior_log WHERE DATE(timestamp) = CURDATE()`
  );
  const [[aiMonitors]] = await connection.query(
    `SELECT COUNT(*) AS c FROM risk_event WHERE is_llm_verified = 1`
  );
  let onlineUsers = 0;
  try {
    const [[ou]] = await connection.query(
      `SELECT COUNT(DISTINCT user_id) AS c FROM user_behavior_log
       WHERE timestamp >= DATE_SUB(NOW(), INTERVAL 15 MINUTE)`
    );
    onlineUsers = Number(ou.c) || 0;
  } catch {
    onlineUsers = 0;
  }

  return {
    totalUsers: Number(u.c) || 0,
    todayRiskEvents: Number(todayRisk.c) || 0,
    decayingAccounts: countActiveDecays(),
    totalAiMonitors: Number(aiMonitors.c) || 0,
    todayBehaviorLogs: Number(todayLogs.c) || 0,
    todayHighRiskEvents: Number(todayRed.c) || 0,
    onlineUsers
  };
}

async function buildRecentLogs(connection, limit = 18) {
  try {
    const [rows] = await connection.query(
      `SELECT
         ubl.log_id,
         ubl.user_id,
         ubl.timestamp,
         ubl.request_path,
         ubl.menu_code,
         ubl.ip_address,
         ubl.param_has_special,
         ubl.is_batch_operation,
         COALESCE(u.name, u.username) AS display_name,
         u.username,
         m.name AS menu_name,
         (
           SELECT re.risk_level FROM risk_event re
           WHERE re.user_id = ubl.user_id
           ORDER BY re.created_at DESC LIMIT 1
         ) AS latest_risk_level
       FROM user_behavior_log ubl
       LEFT JOIN user u ON u.user_id = ubl.user_id
       LEFT JOIN menu m ON m.code = ubl.menu_code AND ubl.menu_code != ''
       ORDER BY ubl.timestamp DESC
       LIMIT ?`,
      [limit]
    );
    return (rows || []).map((r) => ({
      log_id: r.log_id,
      username: r.username || '未知',
      display_name: r.display_name || r.username || '未知',
      timestamp: r.timestamp,
      request_path: r.request_path,
      menu_name: r.menu_name || r.menu_code || r.request_path || '—',
      risk_level: inferLogRiskLevel(r),
      ip_segment: ipSegment(r.ip_address)
    }));
  } catch (e) {
    if (e && (e.code === 'ER_NO_SUCH_TABLE' || e.code === '42S02')) return [];
    throw e;
  }
}

async function buildRiskTrend7Days(connection) {
  const dates = last7DayKeys();
  const labels = dates.map((d) => {
    const dt = new Date(`${d}T12:00:00`);
    return WEEKDAY_ZH[dt.getDay()];
  });
  const series = { green: [], yellow: [], orange: [], red: [] };
  const map = new Map();
  try {
    const [rows] = await connection.query(
      `SELECT DATE(created_at) AS d, risk_level, COUNT(*) AS c
       FROM risk_event
       WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 6 DAY)
       GROUP BY DATE(created_at), risk_level`
    );
    for (const r of rows || []) {
      map.set(`${dayKey(r.d)}:${r.risk_level}`, Number(r.c) || 0);
    }
  } catch (e) {
    if (!(e && (e.code === 'ER_NO_SUCH_TABLE' || e.code === '42S02'))) throw e;
  }
  for (const d of dates) {
    for (const lv of ['green', 'yellow', 'orange', 'red']) {
      series[lv].push(map.get(`${d}:${lv}`) ?? 0);
    }
  }
  return { dates, labels, series };
}

async function buildDepartmentRisk(connection) {
  try {
    const [rows] = await connection.query(
      `SELECT
         r.role_name AS department_name,
         COUNT(ubl.log_id) AS total_ops,
         SUM(
           CASE WHEN ubl.param_has_special = 1 OR ubl.is_batch_operation = 1 THEN 1 ELSE 0 END
         ) AS risk_ops
       FROM user_behavior_log ubl
       INNER JOIN user_role ur ON ur.user_id = ubl.user_id
       INNER JOIN role r ON r.role_id = ur.role_id
       WHERE ubl.timestamp >= DATE_SUB(NOW(), INTERVAL 7 DAY)
       GROUP BY r.role_id, r.role_name
       ORDER BY total_ops DESC
       LIMIT 12`
    );
    return (rows || []).map((r) => {
      const total = Number(r.total_ops) || 0;
      const risk = Number(r.risk_ops) || 0;
      return {
        department_name: r.department_name || '未分配',
        normal_ops: Math.max(0, total - risk),
        risk_ops: risk
      };
    });
  } catch (e) {
    if (e && (e.code === 'ER_NO_SUCH_TABLE' || e.code === '42S02')) return [];
    throw e;
  }
}

async function buildTopUsers(connection) {
  try {
    const [rows] = await connection.query(
      `SELECT
         u.user_id,
         u.username,
         COALESCE(u.name, u.username) AS display_name,
         COUNT(ubl.log_id) AS op_count,
         COALESCE(AVG(re.risk_score), 0) AS avg_risk_score
       FROM user_behavior_log ubl
       INNER JOIN user u ON u.user_id = ubl.user_id
       LEFT JOIN risk_event re ON re.user_id = u.user_id
         AND re.created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)
       WHERE ubl.timestamp >= DATE_SUB(NOW(), INTERVAL 7 DAY)
       GROUP BY u.user_id, u.username, u.name
       ORDER BY op_count DESC
       LIMIT 5`
    );
    return (rows || []).map((r) => ({
      username: r.username,
      display_name: r.display_name || r.username,
      op_count: Number(r.op_count) || 0,
      avg_risk_score: Math.round(Number(r.avg_risk_score) * 100) / 100
    }));
  } catch (e) {
    if (e && (e.code === 'ER_NO_SUCH_TABLE' || e.code === '42S02')) return [];
    throw e;
  }
}

async function buildHourlyDistribution(connection) {
  const hours = Array.from({ length: 24 }, (_, i) => i);
  const op_counts = Array(24).fill(0);
  const avg_risk_scores = Array(24).fill(0);
  try {
    const [opRows] = await connection.query(
      `SELECT HOUR(timestamp) AS h, COUNT(*) AS c
       FROM user_behavior_log
       WHERE timestamp >= DATE_SUB(NOW(), INTERVAL 7 DAY)
       GROUP BY HOUR(timestamp)`
    );
    for (const r of opRows || []) {
      const h = Number(r.h);
      if (h >= 0 && h <= 23) op_counts[h] = Number(r.c) || 0;
    }
    const [riskRows] = await connection.query(
      `SELECT HOUR(created_at) AS h, AVG(risk_score) AS avg_score
       FROM risk_event
       WHERE created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)
       GROUP BY HOUR(created_at)`
    );
    for (const r of riskRows || []) {
      const h = Number(r.h);
      if (h >= 0 && h <= 23) {
        avg_risk_scores[h] = Math.round(Number(r.avg_score) * 100) / 100;
      }
    }
  } catch (e) {
    if (!(e && (e.code === 'ER_NO_SUCH_TABLE' || e.code === '42S02'))) throw e;
  }
  return { hours, op_counts, avg_risk_scores };
}

async function buildScreenOverview() {
  let connection = null;
  try {
    connection = await getConnection();
    const [securityOverview, recentLogs, riskTrend7Days, departmentRisk, topUsers, hourlyDistribution] =
      await Promise.all([
        buildSecurityOverview(connection),
        buildRecentLogs(connection),
        buildRiskTrend7Days(connection),
        buildDepartmentRisk(connection),
        buildTopUsers(connection),
        buildHourlyDistribution(connection)
      ]);
    return {
      securityOverview,
      recentLogs,
      riskTrend7Days,
      departmentRisk,
      topUsers,
      hourlyDistribution,
      dataSource: 'live',
      serverTime: new Date().toISOString()
    };
  } finally {
    if (connection) connection.release();
  }
}

module.exports = {
  buildScreenOverview,
  buildRecentLogs
};
