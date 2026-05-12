const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const cron = require('node-cron');
const getConnection = require('../../dataBase/db');

const HOT_DAYS = Number(process.env.BEHAVIOR_DATA_RETENTION_DAYS || 90);
const WARM_DAYS = 180;
const DELETE_DAYS = 365;
const EXPORT_BATCH_SIZE = 5000;
const ARCHIVE_DIR = path.join(__dirname, '../../data/archive');

let lifecycleCronStarted = false;

function ensureArchiveDir() {
  if (!fs.existsSync(ARCHIVE_DIR)) {
    fs.mkdirSync(ARCHIVE_DIR, { recursive: true });
  }
}

function formatDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

async function ensureArchiveTableAndIndex(connection) {
  await connection.query(`
    CREATE TABLE IF NOT EXISTS user_behavior_log_archive (
      log_id BIGINT NOT NULL COMMENT '原行为日志主键',
      user_id BIGINT NOT NULL COMMENT '业务用户ID',
      session_id VARCHAR(128) NOT NULL COMMENT '会话ID',
      ip_address VARCHAR(64) NOT NULL COMMENT '请求来源IP',
      request_path VARCHAR(255) NOT NULL COMMENT '请求路径',
      request_method VARCHAR(16) NOT NULL COMMENT '请求方法',
      menu_code VARCHAR(100) DEFAULT NULL COMMENT '菜单编码',
      param_length INT NOT NULL DEFAULT 0 COMMENT '参数长度',
      param_has_special TINYINT(1) NOT NULL DEFAULT 0 COMMENT '参数是否异常',
      is_batch_operation TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否批量',
      timestamp DATETIME NOT NULL COMMENT '行为时间',
      PRIMARY KEY (log_id),
      KEY idx_archive_timestamp (timestamp),
      KEY idx_archive_user_time (user_id, timestamp)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='用户行为归档表(91-180天)';
  `);
}

async function moveHotToWarm(connection) {
  const started = Date.now();
  const [insertResult] = await connection.query(
    `INSERT INTO user_behavior_log_archive
      (log_id, user_id, session_id, ip_address, request_path, request_method, menu_code, param_length, param_has_special, is_batch_operation, timestamp)
     SELECT log_id, user_id, session_id, ip_address, request_path, request_method, menu_code, param_length, param_has_special, is_batch_operation, timestamp
     FROM user_behavior_log
     WHERE timestamp < DATE_SUB(NOW(), INTERVAL ? DAY)
     ORDER BY timestamp ASC`,
    [HOT_DAYS]
  );
  const inserted = insertResult?.affectedRows || 0;
  const [deleteResult] = await connection.query(
    'DELETE FROM user_behavior_log WHERE timestamp < DATE_SUB(NOW(), INTERVAL ? DAY)',
    [HOT_DAYS]
  );
  const deleted = deleteResult?.affectedRows || 0;
  console.log(`[data-lifecycle] 热->温迁移完成 inserted=${inserted} deleted=${deleted} elapsed=${Date.now() - started}ms`);
}

async function exportWarmToCold(connection) {
  const started = Date.now();
  ensureArchiveDir();

  const [rows] = await connection.query(
    `SELECT *
     FROM user_behavior_log_archive
     WHERE timestamp < DATE_SUB(NOW(), INTERVAL ? DAY)
       AND timestamp >= DATE_SUB(NOW(), INTERVAL ? DAY)
     ORDER BY timestamp ASC
     LIMIT ?`,
    [WARM_DAYS, DELETE_DAYS, EXPORT_BATCH_SIZE]
  );

  if (!rows || rows.length === 0) {
    console.log(`[data-lifecycle] 温->冷导出跳过 exported=0 elapsed=${Date.now() - started}ms`);
    return;
  }

  const fileDate = formatDate(new Date());
  const fileName = `behavior_archive_${fileDate}_${Date.now()}.json.gz`;
  const filePath = path.join(ARCHIVE_DIR, fileName);
  const payload = Buffer.from(JSON.stringify(rows), 'utf8');
  const compressed = zlib.gzipSync(payload);
  fs.writeFileSync(filePath, compressed);

  const logIds = rows.map((row) => row.log_id);
  const placeholders = logIds.map(() => '?').join(',');
  await connection.query(
    `DELETE FROM user_behavior_log_archive WHERE log_id IN (${placeholders})`,
    logIds
  );
  console.log(`[data-lifecycle] 温->冷导出完成 exported=${rows.length} file=${fileName} elapsed=${Date.now() - started}ms`);
}

async function cleanupExpired(connection) {
  const started = Date.now();
  const [deleteMain] = await connection.query(
    'DELETE FROM user_behavior_log WHERE timestamp < DATE_SUB(NOW(), INTERVAL ? DAY)',
    [DELETE_DAYS]
  );
  const [deleteArchive] = await connection.query(
    'DELETE FROM user_behavior_log_archive WHERE timestamp < DATE_SUB(NOW(), INTERVAL ? DAY)',
    [DELETE_DAYS]
  );

  ensureArchiveDir();
  const files = fs.readdirSync(ARCHIVE_DIR).filter((name) => name.endsWith('.json.gz'));
  let deletedFiles = 0;
  const now = Date.now();
  for (const file of files) {
    const abs = path.join(ARCHIVE_DIR, file);
    const stat = fs.statSync(abs);
    if (now - stat.mtimeMs > DELETE_DAYS * 24 * 60 * 60 * 1000) {
      fs.unlinkSync(abs);
      deletedFiles += 1;
    }
  }

  console.log(`[data-lifecycle] 过期清理完成 main=${deleteMain.affectedRows || 0} archive=${deleteArchive.affectedRows || 0} files=${deletedFiles} elapsed=${Date.now() - started}ms`);
}

async function runDataLifecycleNow() {
  let connection = null;
  try {
    connection = await getConnection();
    await ensureArchiveTableAndIndex(connection);
    await moveHotToWarm(connection);
    await exportWarmToCold(connection);
    await cleanupExpired(connection);
  } catch (error) {
    console.error('[data-lifecycle] 定时任务执行失败:', error);
  } finally {
    if (connection) connection.release();
  }
}

function startDataLifecycleCron() {
  if (lifecycleCronStarted) return;
  lifecycleCronStarted = true;
  cron.schedule('0 3 * * *', async () => {
    await runDataLifecycleNow();
  });
}

module.exports = {
  runDataLifecycleNow,
  startDataLifecycleCron,
  moveHotToWarm,
  exportWarmToCold,
  cleanupExpired,
  ensureArchiveTableAndIndex,
  ARCHIVE_DIR
};
