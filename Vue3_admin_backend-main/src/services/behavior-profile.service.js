const cron = require('node-cron');
const getConnection = require('../../dataBase/db');

const DEFAULT_WINDOW_DAYS = 7;
let profileCronStarted = false;

function getIpSegment(ipAddress) {
  const ip = String(ipAddress || '').trim();
  if (!ip) return '';

  const ipv4Match = ip.match(/(\d{1,3}\.\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (ipv4Match) return ipv4Match[1];

  const ipv6 = ip.replace('::ffff:', '').split(':').filter(Boolean);
  if (ipv6.length >= 2) {
    return `${ipv6[0]}:${ipv6[1]}`;
  }
  return ip.slice(0, 16);
}

function buildProfileFeatures(rows) {
  const hourDistribution = Array.from({ length: 24 }, () => 0);
  const ipCounter = new Map();

  let sensitiveOps = 0;
  let abnormalParams = 0;
  for (const row of rows) {
    const hour = Number(row.hour_of_day);
    if (!Number.isNaN(hour) && hour >= 0 && hour < 24) {
      hourDistribution[hour] += 1;
    }

    if (Number(row.menu_type) === 2) {
      sensitiveOps += 1;
    }
    if (Number(row.param_has_special) === 1) {
      abnormalParams += 1;
    }

    const segment = getIpSegment(row.ip_address);
    if (segment) {
      ipCounter.set(segment, (ipCounter.get(segment) || 0) + 1);
    }
  }

  const totalOps = rows.length;
  const mean = hourDistribution.reduce((sum, value) => sum + value, 0) / 24;
  const variance = hourDistribution.reduce((sum, value) => sum + ((value - mean) ** 2), 0) / 24;

  const commonIpSegments = Array.from(ipCounter.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([segment]) => segment);

  return {
    login_hour_distribution: JSON.stringify(hourDistribution),
    common_ip_segments: JSON.stringify(commonIpSegments),
    hourly_ops_mean: Number(mean.toFixed(6)),
    hourly_ops_std: Number(Math.sqrt(variance).toFixed(6)),
    sensitive_ops_ratio: totalOps > 0 ? Number((sensitiveOps / totalOps).toFixed(6)) : 0,
    param_abnormality_baseline: totalOps > 0 ? Number((abnormalParams / totalOps).toFixed(6)) : 0,
    baseline_window_days: DEFAULT_WINDOW_DAYS
  };
}

async function upsertUserProfile(connection, businessUserId, features) {
  const sql = `
    INSERT INTO user_behavior_profile (
      user_id,
      login_hour_distribution,
      common_ip_segments,
      hourly_ops_mean,
      hourly_ops_std,
      sensitive_ops_ratio,
      param_abnormality_baseline,
      baseline_window_days,
      last_updated
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())
    ON DUPLICATE KEY UPDATE
      login_hour_distribution = VALUES(login_hour_distribution),
      common_ip_segments = VALUES(common_ip_segments),
      hourly_ops_mean = VALUES(hourly_ops_mean),
      hourly_ops_std = VALUES(hourly_ops_std),
      sensitive_ops_ratio = VALUES(sensitive_ops_ratio),
      param_abnormality_baseline = VALUES(param_abnormality_baseline),
      baseline_window_days = VALUES(baseline_window_days),
      last_updated = NOW()
  `;

  await connection.query(sql, [
    businessUserId,
    features.login_hour_distribution,
    features.common_ip_segments,
    features.hourly_ops_mean,
    features.hourly_ops_std,
    features.sensitive_ops_ratio,
    features.param_abnormality_baseline,
    features.baseline_window_days
  ]);
}

async function recalculateProfileByBusinessUserId(connection, businessUserId) {
  const querySql = `
    SELECT
      l.ip_address,
      l.param_has_special,
      HOUR(l.timestamp) AS hour_of_day,
      m.type AS menu_type
    FROM user_behavior_log l
    LEFT JOIN menu m ON l.menu_code = m.code
    WHERE l.user_id = ?
      AND l.timestamp >= DATE_SUB(NOW(), INTERVAL ${DEFAULT_WINDOW_DAYS} DAY)
  `;
  const [rows] = await connection.query(querySql, [businessUserId]);
  const features = buildProfileFeatures(rows || []);
  await upsertUserProfile(connection, businessUserId, features);
}

async function ensureUserProfileInitialized(authUserId) {
  let connection = null;
  try {
    connection = await getConnection();
    const [userRows] = await connection.query(
      'SELECT user_id FROM user WHERE id = ? LIMIT 1',
      [authUserId]
    );
    if (!userRows || userRows.length === 0) return;
    const businessUserId = userRows[0].user_id;

    const [profileRows] = await connection.query(
      'SELECT profile_id FROM user_behavior_profile WHERE user_id = ? LIMIT 1',
      [businessUserId]
    );
    if (profileRows && profileRows.length > 0) return;

    await recalculateProfileByBusinessUserId(connection, businessUserId);
  } catch (error) {
    console.error('初始化用户画像失败:', error);
  } finally {
    if (connection) connection.release();
  }
}

async function refreshProfilesForActiveUsers() {
  let connection = null;
  try {
    connection = await getConnection();
    const [activeUsers] = await connection.query(`
      SELECT DISTINCT user_id
      FROM user_behavior_log
      WHERE timestamp >= DATE_SUB(NOW(), INTERVAL 1 DAY)
    `);

    for (const row of activeUsers || []) {
      if (!row || !row.user_id) continue;
      await recalculateProfileByBusinessUserId(connection, row.user_id);
    }
  } catch (error) {
    console.error('定时更新用户画像失败:', error);
  } finally {
    if (connection) connection.release();
  }
}

function startBehaviorProfileCron() {
  if (profileCronStarted) return;
  profileCronStarted = true;

  cron.schedule('0 0 * * *', async () => {
    await refreshProfilesForActiveUsers();
  });
}

module.exports = {
  ensureUserProfileInitialized,
  refreshProfilesForActiveUsers,
  startBehaviorProfileCron,
  recalculateProfileByBusinessUserId
};
