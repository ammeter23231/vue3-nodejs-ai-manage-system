/**
 * 行为数据种子脚本：创建测试用户 + 历史 user_behavior_log
 * 运行：node scripts/seed-behavior-data.js [--days=30] [--users=5] [--clean]
 * 兼容：npx ts-node scripts/seed-behavior-data.js（需自行安装 ts-node；本仓库默认用 node）
 */
const path = require('path');
const crypto = require('crypto');
const mysql = require('mysql2/promise');
const md5 = require('md5');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const config = require('../dataBase/config').db;

/**
 * @returns {{ days: number, users: number, clean: boolean }}
 */
function parseArgs() {
  const out = { days: 30, users: 5, clean: false };
  for (const a of process.argv.slice(2)) {
    if (a === '--clean') out.clean = true;
    else if (a.startsWith('--days=')) out.days = Math.max(1, parseInt(a.split('=')[1], 10) || 30);
    else if (a.startsWith('--users=')) out.users = Math.max(1, parseInt(a.split('=')[1], 10) || 5);
  }
  return out;
}

const DEFAULT_PWD = md5('123456');

/** @type {string[]} */
const BTN_CODES_ANOMALY = ['btn.User.remove', 'btn.Role.assgin', 'btn.Role.update', 'btn.User.update'];

function randomInt(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

/**
 * @param {Date} baseDay 当天 0 点（本地）
 * @param {number} hour
 * @param {number} minute
 * @param {number} second
 */
function atLocalTime(baseDay, hour, minute, second) {
  const d = new Date(baseDay);
  d.setHours(hour, minute, second, 0);
  return d;
}

/**
 * @param {import('mysql2/promise').Pool} pool
 * @param {string[][]} rows 每行 10 列
 */
async function bulkInsertLogs(pool, rows) {
  if (rows.length === 0) return;
  const chunk = 400;
  for (let i = 0; i < rows.length; i += chunk) {
    const part = rows.slice(i, i + chunk);
    const sql = `INSERT INTO user_behavior_log (
      user_id, session_id, ip_address, request_path, request_method, menu_code,
      param_length, param_has_special, is_batch_operation, timestamp
    ) VALUES ${part.map(() => '(?,?,?,?,?,?,?,?,?,?)').join(',')}`;
    const flat = part.flat();
    await pool.query(sql, flat);
  }
}

async function main() {
  const { days, users, clean } = parseArgs();
  const pool = mysql.createPool({
    host: config.host,
    port: Number(config.port) || 3306,
    user: config.user,
    password: config.password,
    database: config.database,
    waitForConnections: true,
    connectionLimit: 5
  });

  const conn = await pool.getConnection();
  try {
    if (clean) {
      await conn.query('SET FOREIGN_KEY_CHECKS=0');
      await conn.query('TRUNCATE TABLE risk_event');
      await conn.query('TRUNCATE TABLE user_behavior_profile');
      await conn.query('TRUNCATE TABLE user_behavior_log_archive');
      await conn.query('TRUNCATE TABLE user_behavior_log');
      await conn.query('SET FOREIGN_KEY_CHECKS=1');
      console.log('[seed] 已清空 AI 反盗用 4 张表');
    }

    const usernames = ['test_admin'];
    for (let i = 1; i < users; i += 1) {
      usernames.push(`test_user_${i}`);
    }

    /** @type {{ username: string, id: number, user_id: number, isAdmin: boolean }[]} */
    const created = [];

    for (let i = 0; i < usernames.length; i += 1) {
      const username = usernames[i];
      const [exist] = await conn.query('SELECT id, user_id FROM user WHERE username = ? LIMIT 1', [username]);
      const isAdmin = username === 'test_admin';

      if (exist.length > 0) {
        const [[adminRole]] = await conn.query(
          "SELECT role_id FROM role WHERE role_name = '超级管理员' LIMIT 1"
        );
        const [[limitedRole]] = await conn.query(
          'SELECT role_id FROM role WHERE role_id != ? ORDER BY role_id ASC LIMIT 1',
          [adminRole?.role_id || 1]
        );
        const roleId = isAdmin ? (adminRole?.role_id || 1) : (limitedRole?.role_id || 2);
        const [[ur]] = await conn.query(
          'SELECT 1 AS o FROM user_role WHERE user_id = ? AND role_id = ? LIMIT 1',
          [exist[0].user_id, roleId]
        );
        if (!ur) {
          await conn.query('INSERT INTO user_role (user_id, role_id) VALUES (?, ?)', [
            exist[0].user_id,
            roleId
          ]);
        }
        created.push({ username, id: exist[0].id, user_id: exist[0].user_id, isAdmin });
        continue;
      }

      const user_id = Date.now() * 1000 + i + randomInt(1, 999);
      await conn.query(
        `INSERT INTO user (user_id, username, password, name, phone, avatar)
         VALUES (?, ?, ?, ?, NULL, NULL)`,
        [user_id, username, DEFAULT_PWD, username]
      );
      const [ins] = await conn.query('SELECT id, user_id FROM user WHERE username = ? LIMIT 1', [username]);
      const row = ins[0];
      created.push({ username, id: row.id, user_id: row.user_id, isAdmin });

      const [[adminRole]] = await conn.query(
        "SELECT role_id FROM role WHERE role_name = '超级管理员' LIMIT 1"
      );
      const [[limitedRole]] = await conn.query(
        'SELECT role_id FROM role WHERE role_id != ? ORDER BY role_id ASC LIMIT 1',
        [adminRole?.role_id || 1]
      );
      const roleId = isAdmin ? (adminRole?.role_id || 1) : (limitedRole?.role_id || 2);
      await conn.query('INSERT INTO user_role (user_id, role_id) VALUES (?, ?)', [row.user_id, roleId]);
    }

    const anomalyDayIndex = days >= 28 ? 27 : Math.max(0, days - 2);

    /** @type {string[][]} */
    const logRows = [];

    for (const u of created) {
      const sessionBase = `seed-${u.username}`;
      for (let d = 0; d < days; d += 1) {
        const dayStart = new Date();
        dayStart.setHours(0, 0, 0, 0);
        dayStart.setDate(dayStart.getDate() - (days - 1 - d));

        const isAnomalyDay = u.isAdmin && d === anomalyDayIndex;

        if (isAnomalyDay) {
          for (let k = 0; k < 35; k += 1) {
            const ts = atLocalTime(dayStart, 2, Math.floor(k / 20), (k % 20) * 3);
            const ip = `45.33.${randomInt(1, 200)}.${randomInt(1, 200)}`;
            const menu = BTN_CODES_ANOMALY[k % BTN_CODES_ANOMALY.length];
            logRows.push([
              u.user_id,
              `${sessionBase}-atk`,
              ip,
              '/admin/acl/user/batchRemove',
              'DELETE',
              menu,
              800,
              1,
              1,
              ts
            ]);
          }
        }

        for (let h = 9; h <= 18; h += 1) {
          const ops = randomInt(5, 15);
          for (let o = 0; o < ops; o += 1) {
            const minute = randomInt(0, 59);
            const ts = atLocalTime(dayStart, h, minute, randomInt(0, 59));
            const ip = `192.168.1.${randomInt(10, 200)}`;
            const paths = ['/admin/acl/index/info', '/admin/product/1/10', '/admin/acl/role/1/10'];
            const pathStr = paths[o % paths.length];
            const methods = ['GET', 'GET', 'POST'];
            const menuCodes = ['User', 'Role', null];
            logRows.push([
              u.user_id,
              `${sessionBase}-${d}`,
              ip,
              pathStr,
              methods[o % methods.length],
              menuCodes[o % menuCodes.length],
              randomInt(20, 400),
              0,
              0,
              ts
            ]);
          }
        }
      }
    }

    await bulkInsertLogs(pool, logRows);

    const { recalculateProfileByBusinessUserId } = require('../src/services/behavior-profile.service');
    for (const u of created) {
      await recalculateProfileByBusinessUserId(conn, u.user_id);
    }

    const summary = [];
    for (const u of created) {
      const [[c]] = await conn.query(
        'SELECT COUNT(*) AS n FROM user_behavior_log WHERE user_id = ?',
        [u.user_id]
      );
      summary.push({ username: u.username, user_id: u.user_id, logCount: c.n });
    }

    console.log('\n========== SEED 摘要 ==========');
    console.log(`参数: days=${days} users=${users} clean=${clean}`);
    console.log(`异常注入: test_admin 在第 ${anomalyDayIndex + 1} 天（0-based index ${anomalyDayIndex}）注入凌晨+陌生IP+高频+敏感按钮`);
    summary.forEach((s) => console.log(`  ${s.username} (user_id=${s.user_id}) 日志条数=${s.logCount}`));
    const [[pc]] = await conn.query('SELECT COUNT(*) AS n FROM user_behavior_profile');
    console.log(`user_behavior_profile 行数=${pc.n}（已为种子用户重算）`);
    console.log('默认密码: 123456 (MD5 已写入 user.password)');
    console.log('================================\n');
  } finally {
    conn.release();
    await pool.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
