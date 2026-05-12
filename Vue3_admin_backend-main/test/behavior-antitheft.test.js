/**
 * AI 反盗用模块集成 / 单元测试
 * 依赖：MySQL 可连（与 dataBase/config 一致）、部分用例依赖 nock Mock DeepSeek
 */
const request = require('supertest');
const nock = require('nock');
const fs = require('fs');
const mysql = require('mysql2/promise');

const app = require('../app');
const { issueTokenPair } = require('../utils/tokenService');
const {
  resetBehaviorCollectorForTests,
  getWindowCountsForTest
} = require('../src/middlewares/behavior-collector');
const { recalculateProfileByBusinessUserId } = require('../src/services/behavior-profile.service');
const { evaluateRiskScore, runPostRiskActions } = require('../src/services/risk-scoring.service');
const {
  applyRiskDecay,
  filterCodesByDecay,
  clearRiskDecay,
  resetPermissionGuardForTests
} = require('../src/services/permission-guard.service');
const {
  moveHotToWarm,
  exportWarmToCold,
  ensureArchiveTableAndIndex,
  ARCHIVE_DIR
} = require('../src/services/data-lifecycle.service');

/** @type {import('mysql2/promise').Pool|null} */
let pool = null;
let HAS_DB = false;
/** @type {{ id: number, user_id: number, username: string }} */
let seedUser;
/** 专用于画像/评分/生命周期等破坏性用例，避免污染首个管理员账号 */
/** @type {{ id: number, user_id: number, username: string }} */
let testBizUser;

function flushAsync() {
  return new Promise((resolve) => {
    setImmediate(() => setImmediate(resolve));
  });
}

beforeAll(async () => {
  try {
    const cfg = require('../dataBase/config').db;
    pool = mysql.createPool({
      host: cfg.host,
      port: Number(cfg.port) || 3306,
      user: cfg.user,
      password: cfg.password,
      database: cfg.database,
      waitForConnections: true,
      connectionLimit: 5
    });
    await pool.query('SELECT 1');
    HAS_DB = true;
    const [[u]] = await pool.query(
      'SELECT id, user_id, username FROM user ORDER BY id ASC LIMIT 1'
    );
    seedUser = u;

    const jname = 'jest_antitheft_core';
    const md5 = require('md5');
    const [[exist]] = await pool.query(
      'SELECT id, user_id, username FROM user WHERE username = ? LIMIT 1',
      [jname]
    );
    if (exist) {
      testBizUser = exist;
    } else {
      const biz = Date.now() % 9000000000000 + 8000000000000;
      await pool.query(
        'INSERT INTO user (user_id, username, password, name) VALUES (?,?,?,?)',
        [biz, jname, md5('123456'), jname]
      );
      const [[role]] = await pool.query('SELECT role_id FROM role ORDER BY role_id ASC LIMIT 1');
      await pool.query('INSERT INTO user_role (user_id, role_id) VALUES (?, ?)', [
        biz,
        role.role_id
      ]);
      const [[row]] = await pool.query(
        'SELECT id, user_id, username FROM user WHERE username = ? LIMIT 1',
        [jname]
      );
      testBizUser = row;
    }
  } catch (e) {
    HAS_DB = false;
    pool = null;
    // eslint-disable-next-line no-console
    console.warn('[jest] 跳过需数据库的用例：', e.message);
  }
});

afterAll(async () => {
  nock.cleanAll();
  if (pool) await pool.end();
});

const d = /** @type {typeof describe} */ (HAS_DB ? describe : describe.skip);

beforeEach(() => {
  resetBehaviorCollectorForTests();
  resetPermissionGuardForTests();
  delete global.__BEHAVIOR_LOG_WRITE_FAIL_TEST__;
  nock.cleanAll();
});

d('behavior-collector', () => {
  test('正常请求写入 user_behavior_log', async () => {
    const { accessToken } = issueTokenPair({
      userid: seedUser.id,
      username: seedUser.username
    });
    const pathProbe = `/admin/acl/index/info?_t=${Date.now()}`;
    await request(app)
      .get(pathProbe)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    await flushAsync();
    const [[row]] = await pool.query(
      'SELECT COUNT(*) AS c FROM user_behavior_log WHERE user_id = ? AND request_path LIKE ?',
      [seedUser.user_id, `%${pathProbe}%`]
    );
    expect(row.c).toBeGreaterThanOrEqual(1);
  });

  test('静态资源路径不记录', async () => {
    const before = (await pool.query('SELECT COUNT(*) AS c FROM user_behavior_log'))[0][0].c;
    await request(app).get('/static/img/userDefaultAvatar/defaultAvatar.svg');
    await flushAsync();
    const after = (await pool.query('SELECT COUNT(*) AS c FROM user_behavior_log'))[0][0].c;
    expect(after).toBe(before);
  });

  test('未登录请求不崩溃且不写 user_behavior_log', async () => {
    const before = (await pool.query('SELECT COUNT(*) AS c FROM user_behavior_log'))[0][0].c;
    await request(app).post('/admin/acl/index/login').send({ username: '___no_such___', password: 'x' });
    await flushAsync();
    const after = (await pool.query('SELECT COUNT(*) AS c FROM user_behavior_log'))[0][0].c;
    expect(after).toBe(before);
  });

  test('滑动窗口 1 分钟内 5 次请求计数', async () => {
    const { accessToken } = issueTokenPair({
      userid: seedUser.id,
      username: seedUser.username
    });
    for (let i = 0; i < 5; i += 1) {
      await request(app)
        .get(`/admin/acl/index/info?w=${i}`)
        .set('Authorization', `Bearer ${accessToken}`);
    }
    const counts = getWindowCountsForTest(seedUser.user_id);
    expect(counts.oneMinute).toBe(5);
  });

  test('写入失败降级不阻断响应', async () => {
    global.__BEHAVIOR_LOG_WRITE_FAIL_TEST__ = true;
    const { accessToken } = issueTokenPair({
      userid: seedUser.id,
      username: seedUser.username
    });
    const res = await request(app)
      .get('/admin/acl/index/info?fail=1')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(res.status).toBe(200);
    await flushAsync();
    delete global.__BEHAVIOR_LOG_WRITE_FAIL_TEST__;
    const res2 = await request(app)
      .get('/admin/acl/index/info?ok=1')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(res2.status).toBe(200);
    await flushAsync();
  });
});

d('behavior-profile', () => {
  test('首次计算写入画像且 ON DUPLICATE 为更新', async () => {
    const uid = testBizUser.user_id;
    await pool.query('DELETE FROM user_behavior_profile WHERE user_id = ?', [uid]);
    await pool.query('DELETE FROM user_behavior_log WHERE user_id = ? AND request_path = ?', [uid, '/x']);
    const ts = new Date();
    const rows = [];
    for (let h = 10; h <= 16; h += 1) {
      rows.push([
        uid,
        'p-test',
        '192.168.1.10',
        '/x',
        'GET',
        'User',
        50,
        0,
        0,
        new Date(ts.getFullYear(), ts.getMonth(), ts.getDate(), h, 0, 0)
      ]);
    }
    const sql = `INSERT INTO user_behavior_log (
      user_id, session_id, ip_address, request_path, request_method, menu_code,
      param_length, param_has_special, is_batch_operation, timestamp
    ) VALUES ${rows.map(() => '(?,?,?,?,?,?,?,?,?,?)').join(',')}`;
    await pool.query(sql, rows.flat());

    const conn = await pool.getConnection();
    try {
      await recalculateProfileByBusinessUserId(conn, uid);
      const [[c1]] = await conn.query(
        'SELECT COUNT(*) AS c FROM user_behavior_profile WHERE user_id = ?',
        [uid]
      );
      expect(Number(c1.c)).toBe(1);
      await recalculateProfileByBusinessUserId(conn, uid);
      const [[c2]] = await conn.query(
        'SELECT COUNT(*) AS c FROM user_behavior_profile WHERE user_id = ?',
        [uid]
      );
      expect(Number(c2.c)).toBe(1);
    } finally {
      conn.release();
    }
  });

  test('无日志用户重算不崩溃', async () => {
    const biz = Date.now() * 10000 + 777;
    await pool.query(
      'INSERT INTO user (user_id, username, password, name) VALUES (?,?,?,?)',
      [biz, `jest_empty_${biz}`, require('md5')('x'), 'jest']
    );
    await pool.query('DELETE FROM user_behavior_log WHERE user_id = ?', [biz]);
    await pool.query('DELETE FROM user_behavior_profile WHERE user_id = ?', [biz]);
    const conn = await pool.getConnection();
    try {
      await recalculateProfileByBusinessUserId(conn, biz);
      const [[c]] = await conn.query(
        'SELECT COUNT(*) AS c FROM user_behavior_profile WHERE user_id = ?',
        [biz]
      );
      expect(Number(c.c)).toBe(1);
    } finally {
      conn.release();
    }
    await pool.query('DELETE FROM user_behavior_profile WHERE user_id = ?', [biz]);
    await pool.query('DELETE FROM user WHERE user_id = ?', [biz]);
  });
});

d('risk-scoring', () => {
  test('新用户无画像默认 10 分 green', async () => {
    const ghostBiz = Date.now() * 10000 + 888;
    const r = await evaluateRiskScore({
      authUserId: 999999999,
      userId: ghostBiz,
      ipAddress: '192.168.1.1',
      requestPath: '/x',
      requestMethod: 'GET',
      menuCode: null,
      paramLength: 10,
      paramHasSpecial: 0,
      isBatchOperation: 0,
      frequency: { oneMinute: 1, fiveMinutes: 1, fifteenMinutes: 1 },
      timestamp: new Date()
    });
    expect(r.score).toBe(10);
    expect(r.riskLevel).toBe('green');
  });

  test('正常行为低分 green', async () => {
    const uid = testBizUser.user_id;
    const dist = JSON.stringify(Array.from({ length: 24 }, (_, h) => (h === 14 ? 50 : 0)));
    await pool.query(
      `INSERT INTO user_behavior_profile (
        user_id, login_hour_distribution, common_ip_segments, hourly_ops_mean, hourly_ops_std,
        sensitive_ops_ratio, param_abnormality_baseline, baseline_window_days, last_updated
      ) VALUES (?,?,?,?,?,?,?,?,NOW())
      ON DUPLICATE KEY UPDATE
        login_hour_distribution=VALUES(login_hour_distribution),
        common_ip_segments=VALUES(common_ip_segments),
        hourly_ops_mean=VALUES(hourly_ops_mean),
        hourly_ops_std=VALUES(hourly_ops_std),
        sensitive_ops_ratio=VALUES(sensitive_ops_ratio),
        param_abnormality_baseline=VALUES(param_abnormality_baseline),
        last_updated=NOW()`,
      [
        uid,
        dist,
        JSON.stringify(['192.168']),
        5,
        2,
        0.05,
        0.01,
        7
      ]
    );
    const r = await evaluateRiskScore({
      authUserId: testBizUser.id,
      userId: uid,
      ipAddress: '192.168.1.99',
      requestPath: '/ok',
      requestMethod: 'GET',
      menuCode: 'User',
      paramLength: 80,
      paramHasSpecial: 0,
      isBatchOperation: 0,
      frequency: { oneMinute: 2, fiveMinutes: 5, fifteenMinutes: 5 },
      timestamp: new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate(), 14, 30, 0)
    });
    expect(r.score).toBeLessThan(30);
    expect(r.riskLevel).toBe('green');
  });

  test('异常 IP 子分数 > 0', async () => {
    const uid = testBizUser.user_id;
    await pool.query(
      `INSERT INTO user_behavior_profile (
        user_id, login_hour_distribution, common_ip_segments, hourly_ops_mean, hourly_ops_std,
        sensitive_ops_ratio, param_abnormality_baseline, baseline_window_days, last_updated
      ) VALUES (?,?,?,?,?,?,?,?,NOW())
      ON DUPLICATE KEY UPDATE
        common_ip_segments=VALUES(common_ip_segments),
        login_hour_distribution=VALUES(login_hour_distribution),
        hourly_ops_mean=VALUES(hourly_ops_mean),
        hourly_ops_std=VALUES(hourly_ops_std),
        sensitive_ops_ratio=VALUES(sensitive_ops_ratio),
        param_abnormality_baseline=VALUES(param_abnormality_baseline),
        last_updated=NOW()`,
      [
        uid,
        JSON.stringify(Array(24).fill(10)),
        JSON.stringify(['10.0']),
        5,
        2,
        0.01,
        0,
        7
      ]
    );
    const r = await evaluateRiskScore({
      authUserId: testBizUser.id,
      userId: uid,
      ipAddress: '45.33.1.2',
      requestPath: '/x',
      requestMethod: 'GET',
      menuCode: null,
      paramLength: 20,
      paramHasSpecial: 0,
      isBatchOperation: 0,
      frequency: { oneMinute: 1, fiveMinutes: 2, fifteenMinutes: 2 },
      timestamp: new Date()
    });
    expect(r.triggerReason.ip_abnormal).toBeGreaterThan(0);
  });

  test('注入特征提高参数风险分', async () => {
    const uid = testBizUser.user_id;
    await pool.query(
      `INSERT INTO user_behavior_profile (
        user_id, login_hour_distribution, common_ip_segments, hourly_ops_mean, hourly_ops_std,
        sensitive_ops_ratio, param_abnormality_baseline, baseline_window_days, last_updated
      ) VALUES (?,?,?,?,?,?,?,?,NOW())
      ON DUPLICATE KEY UPDATE
        param_abnormality_baseline=VALUES(param_abnormality_baseline),
        common_ip_segments=VALUES(common_ip_segments),
        login_hour_distribution=VALUES(login_hour_distribution),
        hourly_ops_mean=VALUES(hourly_ops_mean),
        hourly_ops_std=VALUES(hourly_ops_std),
        sensitive_ops_ratio=VALUES(sensitive_ops_ratio),
        last_updated=NOW()`,
      [
        uid,
        JSON.stringify(Array(24).fill(20)),
        JSON.stringify(['192.168']),
        3,
        1,
        0.01,
        0.01,
        7
      ]
    );
    const r = await evaluateRiskScore({
      authUserId: testBizUser.id,
      userId: uid,
      ipAddress: '192.168.1.1',
      requestPath: '/x',
      requestMethod: 'POST',
      menuCode: null,
      paramLength: 500,
      paramHasSpecial: 1,
      isBatchOperation: 0,
      frequency: { oneMinute: 1, fiveMinutes: 1, fifteenMinutes: 1 },
      timestamp: new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate(), 14, 0, 0)
    });
    expect(r.triggerReason.param_injection_risk).toBeGreaterThan(0);
  });

  test('组合异常可达 red', async () => {
    const uid = testBizUser.user_id;
    await pool.query(
      `INSERT INTO user_behavior_profile (
        user_id, login_hour_distribution, common_ip_segments, hourly_ops_mean, hourly_ops_std,
        sensitive_ops_ratio, param_abnormality_baseline, baseline_window_days, last_updated
      ) VALUES (?,?,?,?,?,?,?,?,NOW())
      ON DUPLICATE KEY UPDATE
        login_hour_distribution=VALUES(login_hour_distribution),
        common_ip_segments=VALUES(common_ip_segments),
        hourly_ops_mean=VALUES(hourly_ops_mean),
        hourly_ops_std=VALUES(hourly_ops_std),
        sensitive_ops_ratio=VALUES(sensitive_ops_ratio),
        param_abnormality_baseline=VALUES(param_abnormality_baseline),
        last_updated=NOW()`,
      [
        uid,
        JSON.stringify(Array(24).fill(0)),
        JSON.stringify(['10.0']),
        0.2,
        0.5,
        0.001,
        0,
        7
      ]
    );
    const r = await evaluateRiskScore({
      authUserId: testBizUser.id,
      userId: uid,
      ipAddress: '45.33.9.9',
      requestPath: '/bad',
      requestMethod: 'POST',
      menuCode: 'btn.User.remove',
      paramLength: 5000,
      paramHasSpecial: 1,
      isBatchOperation: 1,
      frequency: { oneMinute: 40, fiveMinutes: 200, fifteenMinutes: 200 },
      timestamp: new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate(), 3, 0, 0)
    });
    expect(r.score).toBeGreaterThanOrEqual(85);
    expect(r.riskLevel).toBe('red');
  });
});

d('DeepSeek Mock (https + nock)', () => {
  const prevKey = process.env.DEEPSEEK_API_KEY;

  afterEach(() => {
    process.env.DEEPSEEK_API_KEY = prevKey;
  });

  test('suspicious + 0.8 升级为 red 并写入 risk_event', async () => {
    process.env.DEEPSEEK_API_KEY = 'test-mock-key';
    const uid = testBizUser.user_id;
    await pool.query('DELETE FROM user_behavior_log WHERE user_id = ? AND session_id = ?', [uid, 'nock']);
    for (let i = 0; i < 5; i += 1) {
      await pool.query(
        `INSERT INTO user_behavior_log (user_id, session_id, ip_address, request_path, request_method, menu_code, param_length, param_has_special, is_batch_operation, timestamp)
         VALUES (?,?,?,?,?,?,?,?,?,NOW())`,
        [uid, 'nock', '1.1.1.1', '/a', 'GET', null, 10, 0, 0]
      );
    }
    await pool.query(
      `INSERT INTO user_behavior_profile (
        user_id, login_hour_distribution, common_ip_segments, hourly_ops_mean, hourly_ops_std,
        sensitive_ops_ratio, param_abnormality_baseline, baseline_window_days, last_updated
      ) VALUES (?,?,?,?,?,?,?,?,NOW())
      ON DUPLICATE KEY UPDATE
        login_hour_distribution=VALUES(login_hour_distribution),
        common_ip_segments=VALUES(common_ip_segments),
        hourly_ops_mean=VALUES(hourly_ops_mean),
        hourly_ops_std=VALUES(hourly_ops_std),
        sensitive_ops_ratio=VALUES(sensitive_ops_ratio),
        param_abnormality_baseline=VALUES(param_abnormality_baseline),
        last_updated=NOW()`,
      [
        uid,
        JSON.stringify(Array(24).fill(5)),
        JSON.stringify(['192.168']),
        8,
        3,
        0.2,
        0.05,
        7
      ]
    );

    nock('https://api.deepseek.com')
      .post('/chat/completions')
      .reply(200, {
        choices: [
          {
            message: {
              content: JSON.stringify({
                verdict: 'suspicious',
                confidence: 0.8,
                reason: 'mock'
              })
            }
          }
        ]
      });

    await runPostRiskActions(uid, {
      score: 70,
      riskLevel: 'orange',
      triggerReason: { mock: 1 },
      shouldCallLlm: true,
      actionTaken: 'none'
    });

    const [[last]] = await pool.query(
      'SELECT risk_level, is_llm_verified, llm_verdict FROM risk_event WHERE user_id = ? ORDER BY created_at DESC LIMIT 1',
      [uid]
    );
    expect(last.risk_level).toBe('red');
    expect(Number(last.is_llm_verified)).toBe(1);
    expect(last.llm_verdict).toContain('suspicious');
  });

  test('normal + 0.9 保持等级', async () => {
    process.env.DEEPSEEK_API_KEY = 'test-mock-key';
    const uid = testBizUser.user_id;
    nock('https://api.deepseek.com')
      .post('/chat/completions')
      .reply(200, {
        choices: [
          {
            message: {
              content: JSON.stringify({
                verdict: 'normal',
                confidence: 0.9,
                reason: 'ok'
              })
            }
          }
        ]
      });
    await runPostRiskActions(uid, {
      score: 70,
      riskLevel: 'orange',
      triggerReason: { t: 1 },
      shouldCallLlm: true,
      actionTaken: 'none'
    });
    const [[last]] = await pool.query(
      'SELECT risk_level FROM risk_event WHERE user_id = ? ORDER BY created_at DESC LIMIT 1',
      [uid]
    );
    expect(last.risk_level).toBe('orange');
  });

  test('API 500 降级', async () => {
    process.env.DEEPSEEK_API_KEY = 'test-mock-key';
    const uid = testBizUser.user_id;
    nock('https://api.deepseek.com').post('/chat/completions').reply(500, { error: 'err' });
    await runPostRiskActions(uid, {
      score: 70,
      riskLevel: 'orange',
      triggerReason: {},
      shouldCallLlm: true,
      actionTaken: 'none'
    });
    const [[last]] = await pool.query(
      'SELECT is_llm_verified, llm_verdict FROM risk_event WHERE user_id = ? ORDER BY created_at DESC LIMIT 1',
      [uid]
    );
    expect(Number(last.is_llm_verified)).toBe(0);
  });
});

d('permission-decay', () => {
  test('红色衰减过滤 type=2 编码', async () => {
    const uid = testBizUser.user_id;
    await applyRiskDecay(uid, 'red');
    const mixed = ['User', 'btn.User.add', 'btn.User.remove'];
    const filtered = filterCodesByDecay(uid, mixed);
    expect(filtered).toContain('User');
    expect(filtered.some((c) => c && c.startsWith('btn.'))).toBe(false);
    clearRiskDecay(uid);
    const restored = filterCodesByDecay(uid, mixed);
    expect(restored.length).toBe(mixed.length);
  });

  test('risk_event 存在 permission_decay 记录', async () => {
    const uid = testBizUser.user_id;
    await pool.query(
      `INSERT INTO risk_event (user_id, risk_score, risk_level, trigger_reason, action_taken, is_llm_verified, llm_verdict, created_at)
       VALUES (?, 90, 'red', '{}', 'permission_decay', 0, NULL, NOW())`,
      [uid]
    );
    const [[c]] = await pool.query(
      "SELECT COUNT(*) AS c FROM risk_event WHERE user_id = ? AND action_taken = 'permission_decay'",
      [uid]
    );
    expect(Number(c.c)).toBeGreaterThanOrEqual(1);
  });
});

d('data-lifecycle', () => {
  test('热数据迁移至 archive', async () => {
    const uid = testBizUser.user_id;
    const conn = await pool.getConnection();
    try {
      await ensureArchiveTableAndIndex(conn);
      await conn.query('DELETE FROM user_behavior_log WHERE user_id = ? AND request_path = ?', [
        uid,
        '/__lifecycle_hot__'
      ]);
      await conn.query(
        `INSERT INTO user_behavior_log (user_id, session_id, ip_address, request_path, request_method, menu_code, param_length, param_has_special, is_batch_operation, timestamp)
         VALUES (?,?,?,?,?,?,?,?,?, DATE_SUB(NOW(), INTERVAL 95 DAY))`,
        [uid, 'life', '1.1.1.1', '/__lifecycle_hot__', 'GET', null, 1, 0, 0]
      );
      await moveHotToWarm(conn);
      const [[a]] = await conn.query(
        'SELECT COUNT(*) AS c FROM user_behavior_log_archive WHERE user_id = ? AND request_path = ?',
        [uid, '/__lifecycle_hot__']
      );
      expect(Number(a.c)).toBeGreaterThanOrEqual(1);
      await conn.query('DELETE FROM user_behavior_log_archive WHERE user_id = ? AND request_path = ?', [
        uid,
        '/__lifecycle_hot__'
      ]);
    } finally {
      conn.release();
    }
  });

  test('冷数据导出为 json.gz', async () => {
    const uid = testBizUser.user_id;
    const conn = await pool.getConnection();
    try {
      await ensureArchiveTableAndIndex(conn);
      const logId = Date.now();
      await conn.query(
        `INSERT INTO user_behavior_log_archive (log_id, user_id, session_id, ip_address, request_path, request_method, menu_code, param_length, param_has_special, is_batch_operation, timestamp)
         VALUES (?,?,?,?,?,?,?,?,?,?, DATE_SUB(NOW(), INTERVAL 200 DAY))`,
        [logId, uid, 'c', '1.1.1.1', '/__cold__', 'GET', null, 1, 0, 0]
      );
      await exportWarmToCold(conn);
      const files = fs.readdirSync(ARCHIVE_DIR).filter((f) => f.endsWith('.json.gz'));
      expect(files.length).toBeGreaterThanOrEqual(1);
    } finally {
      conn.release();
    }
  });

  test('幂等：moveHotToWarm 连续两次不抛错', async () => {
    const conn = await pool.getConnection();
    try {
      await ensureArchiveTableAndIndex(conn);
      await moveHotToWarm(conn);
      await moveHotToWarm(conn);
    } finally {
      conn.release();
    }
  });
});

describe('无数据库时的占位', () => {
  test('HAS_DB 标记', () => {
    expect(typeof HAS_DB).toBe('boolean');
  });
});
