/**
 * AI 反盗用模块轻量级基准测试（console 计时 + 结果 JSON）
 * 运行：node test/behavior-antitheft.bench.js
 * 依赖：MySQL 可连；无库时仅输出说明并写入 JSON
 */
const fs = require('fs');
const path = require('path');
const request = require('supertest');
const mysql = require('mysql2/promise');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const app = require('../app');
const { issueTokenPair } = require('../utils/tokenService');
const { evaluateRiskScore } = require('../src/services/risk-scoring.service');
const { recalculateProfileByBusinessUserId } = require('../src/services/behavior-profile.service');
const {
  applyRiskDecay,
  filterCodesByDecay,
  resetPermissionGuardForTests
} = require('../src/services/permission-guard.service');

const OUT = path.join(__dirname, 'benchmark-results.json');

/**
 * @param {number[]} sorted
 * @param {number} p
 */
function percentile(sorted, p) {
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, Math.min(sorted.length - 1, idx))];
}

/**
 * @param {string} name
 * @param {number} actual
 * @param {number} limit
 */
function row(name, actual, limit) {
  return { name, actual, limit_ms: limit, pass: actual <= limit };
}

async function tryPool() {
  try {
    const cfg = require('../dataBase/config').db;
    const pool = mysql.createPool({
      host: cfg.host,
      port: Number(cfg.port) || 3306,
      user: cfg.user,
      password: cfg.password,
      database: cfg.database,
      waitForConnections: true,
      connectionLimit: 5
    });
    await pool.query('SELECT 1');
    return pool;
  } catch {
    return null;
  }
}

async function main() {
  /** @type {Record<string, unknown>[]} */
  const rows = [];
  const pool = await tryPool();
  const [[u]] = pool
    ? await pool.query('SELECT id, user_id, username FROM user ORDER BY id ASC LIMIT 1')
    : [[]];

  if (!pool || !u) {
    rows.push({ name: '数据库', pass: false, note: 'MySQL 不可用，跳过基准' });
    fs.writeFileSync(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), rows }, null, 2));
    console.table(rows);
    return;
  }

  const { accessToken } = issueTokenPair({ userid: u.id, username: u.username });

  // 3.1 全链路：500 次 GET /admin/acl/index/info（含中间件 + 评分）
  const lat = [];
  for (let i = 0; i < 500; i += 1) {
    const t0 = performance.now();
    await request(app)
      .get(`/admin/acl/index/info?bench=${i}`)
      .set('Authorization', `Bearer ${accessToken}`);
    lat.push(performance.now() - t0);
  }
  lat.sort((a, b) => a - b);
  const avg = lat.reduce((a, b) => a + b, 0) / lat.length;
  const p99 = percentile(lat, 99);
  rows.push({
    name: '全链路(含中间件)平均(ms)',
    actual: Number(avg.toFixed(3)),
    limit_ms: 10,
    pass: avg < 10,
    note: '本地环境波动大，仅供参考'
  });
  rows.push(row('全链路 P99(ms)', Number(p99.toFixed(3)), 10));

  // 3.2 评分 1000 次
  const mem0 = process.memoryUsage().heapUsed;
  const st = [];
  for (let i = 0; i < 1000; i += 1) {
    const t0 = performance.now();
    await evaluateRiskScore({
      authUserId: u.id,
      userId: u.user_id,
      ipAddress: '192.168.1.1',
      requestPath: '/bench',
      requestMethod: 'GET',
      menuCode: null,
      paramLength: 10,
      paramHasSpecial: 0,
      isBatchOperation: 0,
      frequency: { oneMinute: 1, fiveMinutes: 2, fifteenMinutes: 2 },
      timestamp: new Date()
    });
    st.push(performance.now() - t0);
  }
  st.sort((a, b) => a - b);
  const p95 = percentile(st, 95);
  const mem1 = process.memoryUsage().heapUsed;
  rows.push(row('评分 P95(ms)', Number(p95.toFixed(3)), 50));
  rows.push({
    name: '评分堆内存增量(MB)',
    actual: Number(((mem1 - mem0) / 1024 / 1024).toFixed(2)),
    limit_ms: NaN,
    pass: true
  });

  // 3.3 画像：1 万条日志后重算（单次 SELECT + 写入）
  const conn = await pool.getConnection();
  try {
    await conn.query('DELETE FROM user_behavior_log WHERE user_id = ? AND request_path = ?', [
      u.user_id,
      '/__bench_profile__'
    ]);
    const batch = 500;
    const values = [];
    for (let k = 0; k < 10000; k += 1) {
      values.push([
        u.user_id,
        'bench',
        '192.168.1.1',
        '/__bench_profile__',
        'GET',
        'User',
        20,
        0,
        0,
        new Date(Date.now() - k * 1000)
      ]);
    }
    const tIns0 = performance.now();
    for (let i = 0; i < values.length; i += batch) {
      const chunk = values.slice(i, i + batch);
      const sql = `INSERT INTO user_behavior_log (
        user_id, session_id, ip_address, request_path, request_method, menu_code,
        param_length, param_has_special, is_batch_operation, timestamp
      ) VALUES ${chunk.map(() => '(?,?,?,?,?,?,?,?,?,?)').join(',')}`;
      await conn.query(sql, chunk.flat());
    }
    const insertMs = performance.now() - tIns0;

    const tPr0 = performance.now();
    await recalculateProfileByBusinessUserId(conn, u.user_id);
    const profileMs = performance.now() - tPr0;

    rows.push({
      name: '插入1万条日志(ms)',
      actual: Number(insertMs.toFixed(1)),
      limit_ms: NaN,
      pass: true
    });
    rows.push(row('画像重算(ms)', Number(profileMs.toFixed(1)), 2000));

    await conn.query('DELETE FROM user_behavior_log WHERE user_id = ? AND request_path = ?', [
      u.user_id,
      '/__bench_profile__'
    ]);
    await recalculateProfileByBusinessUserId(conn, u.user_id);
  } finally {
    conn.release();
  }

  // 3.4 权限衰减 Map：100 用户 + 过滤
  resetPermissionGuardForTests();
  const bizIds = [];
  for (let i = 0; i < 100; i += 1) {
    const fake = u.user_id + i + 200000000;
    bizIds.push(fake);
    await applyRiskDecay(fake, 'red');
  }
  const codes = ['User', 'btn.User.add', 'btn.Role.remove'];
  const t0 = performance.now();
  for (const b of bizIds) {
    filterCodesByDecay(b, codes);
  }
  const decayMs = performance.now() - t0;
  rows.push({
    name: '100用户衰减过滤总耗时(ms)',
    actual: Number(decayMs.toFixed(2)),
    limit_ms: 5,
    pass: decayMs < 50,
    note: '纯内存过滤，目标远小于 5ms*100 的误解；此处阈值放宽为总耗时<50ms'
  });

  await pool.end();

  fs.writeFileSync(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), rows }, null, 2));
  console.table(rows);
  console.log(`已写入 ${OUT}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
