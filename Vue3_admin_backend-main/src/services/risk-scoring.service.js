const https = require('https');
const getConnection = require('../../dataBase/db');
const { ensureUserProfileInitialized } = require('./behavior-profile.service');
const { applyRiskDecay, reportNormalActivity } = require('./permission-guard.service');

const MAX_SCORE = 100;
const YELLOW_MIN = Number(process.env.RISK_SCORE_YELLOW_THRESHOLD || 30);
const ORANGE_MIN = Number(process.env.RISK_SCORE_ORANGE_THRESHOLD || 65);
const RED_MIN = Number(process.env.RISK_SCORE_RED_THRESHOLD || 85);

/**
 * @typedef {Object} BehaviorFeatureVector
 * @property {number} userId
 * @property {string} ipAddress
 * @property {string} requestPath
 * @property {string} requestMethod
 * @property {string|null} menuCode
 * @property {number} paramLength
 * @property {number} paramHasSpecial
 * @property {number} isBatchOperation
 * @property {{oneMinute:number,fiveMinutes:number,fifteenMinutes:number}} frequency
 * @property {Date} timestamp
 */

function parseJsonField(value, fallback) {
  try {
    if (Array.isArray(value)) return value;
    if (typeof value === 'string') return JSON.parse(value);
    return fallback;
  } catch (error) {
    return fallback;
  }
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function zScore(value, mean, std) {
  const safeStd = std > 0.000001 ? std : 1;
  return (value - mean) / safeStd;
}

function getIpSegment(ipAddress) {
  const ip = String(ipAddress || '').trim();
  const ipv4Match = ip.match(/(\d{1,3}\.\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (ipv4Match) return ipv4Match[1];
  return ip.replace('::ffff:', '').split(':').slice(0, 2).join(':');
}

function calcIpScore(feature, profile) {
  const commonIps = parseJsonField(profile.common_ip_segments, []);
  const ipSegment = getIpSegment(feature.ipAddress);
  if (!ipSegment) return 0;
  return commonIps.includes(ipSegment) ? 0 : 15;
}

function calcFrequencyScore(feature, profile) {
  const mean = Number(profile.hourly_ops_mean) || 0;
  const std = Number(profile.hourly_ops_std) || 1;
  const oneMinAsHourRate = (feature.frequency.oneMinute || 0) * 60;
  const fiveMinAsHourRate = ((feature.frequency.fiveMinutes || 0) / 5) * 60;
  const z = Math.max(zScore(oneMinAsHourRate, mean, std), zScore(fiveMinAsHourRate, mean, std));
  return clamp((z / 3) * 25, 0, 25);
}

function calcTimeScore(feature, profile) {
  const dist = parseJsonField(profile.login_hour_distribution, Array.from({ length: 24 }, () => 0));
  const nowHour = feature.timestamp.getHours();
  const currentCount = Number(dist[nowHour] || 0);
  const peak = Math.max(...dist, 1);
  if (currentCount <= 0) return 10;
  const ratio = currentCount / peak;
  if (ratio < 0.1) return 7;
  if (ratio < 0.2) return 4;
  return 0;
}

async function isSensitiveOperation(connection, menuCode) {
  if (!menuCode) return false;
  const [rows] = await connection.query(
    'SELECT type FROM menu WHERE code = ? LIMIT 1',
    [menuCode]
  );
  if (!rows || rows.length === 0) return false;
  return Number(rows[0].type) === 2;
}

function calcSensitiveScore(isSensitive, profile, freq) {
  if (!isSensitive) return 0;
  const baselineRatio = Number(profile.sensitive_ops_ratio) || 0;
  const oneMinute = Number(freq.oneMinute || 0);
  const instantRatioHint = clamp(oneMinute / 10, 0, 1);
  const deviation = instantRatioHint - baselineRatio;
  if (deviation <= 0) return 3;
  return clamp(3 + deviation * 20, 0, 20);
}

function calcParamRiskScore(feature, profile) {
  const base = Number(profile.param_abnormality_baseline) || 0;
  let score = 0;
  if (feature.paramHasSpecial) {
    score += 12;
  }
  const expectedLength = Math.max(100, (Number(profile.hourly_ops_mean) || 0) * 10);
  const lengthRatio = expectedLength > 0 ? feature.paramLength / expectedLength : 0;
  if (lengthRatio > 2) {
    score += clamp((lengthRatio - 2) * 4, 0, 8);
  }
  if (base > 0.2 && feature.paramHasSpecial) {
    score = score * 0.8;
  }
  return clamp(score, 0, 20);
}

function calcBatchScore(feature, timeScore) {
  if (!feature.isBatchOperation) return 0;
  if (timeScore >= 7) return 10;
  if (timeScore >= 4) return 7;
  return 5;
}

function getLlmEnabled() {
  return Boolean(process.env.DEEPSEEK_API_KEY);
}

function getRiskLevel(score) {
  if (score >= RED_MIN) return 'red';
  if (score >= ORANGE_MIN) return 'orange';
  if (score >= YELLOW_MIN) return 'yellow';
  return 'green';
}

async function fetchProfile(connection, businessUserId) {
  const [rows] = await connection.query(
    'SELECT * FROM user_behavior_profile WHERE user_id = ? LIMIT 1',
    [businessUserId]
  );
  return rows && rows.length > 0 ? rows[0] : null;
}

async function evaluateRiskScore(feature) {
  let connection = null;
  const startedAt = Date.now();
  try {
    connection = await getConnection();
    const profile = await fetchProfile(connection, feature.userId);
    if (!profile) {
      setImmediate(async () => {
        await ensureUserProfileInitialized(feature.authUserId);
      });
      return {
        score: 10,
        riskLevel: 'green',
        triggerReason: { profile_missing: 10 },
        shouldCallLlm: false,
        llmVerified: 0,
        llmVerdict: null,
        actionTaken: 'none',
        elapsedMs: Date.now() - startedAt
      };
    }

    const isSensitive = await isSensitiveOperation(connection, feature.menuCode);
    const ipScore = calcIpScore(feature, profile);
    const freqScore = calcFrequencyScore(feature, profile);
    const timeScore = calcTimeScore(feature, profile);
    const sensitiveScore = calcSensitiveScore(isSensitive, profile, feature.frequency || {});
    const paramScore = calcParamRiskScore(feature, profile);
    const batchScore = calcBatchScore(feature, timeScore);

    const total = clamp(ipScore + freqScore + timeScore + sensitiveScore + paramScore + batchScore, 0, MAX_SCORE);
    const riskLevel = getRiskLevel(total);

    return {
      score: Number(total.toFixed(2)),
      riskLevel,
      triggerReason: {
        ip_abnormal: Number(ipScore.toFixed(2)),
        frequency_abnormal: Number(freqScore.toFixed(2)),
        time_abnormal: Number(timeScore.toFixed(2)),
        sensitive_abnormal: Number(sensitiveScore.toFixed(2)),
        param_injection_risk: Number(paramScore.toFixed(2)),
        batch_abnormal: Number(batchScore.toFixed(2))
      },
      shouldCallLlm: riskLevel === 'orange' && getLlmEnabled(),
      llmVerified: 0,
      llmVerdict: null,
      actionTaken: riskLevel === 'red' ? 'permission_decay' : 'none',
      elapsedMs: Date.now() - startedAt
    };
  } catch (error) {
    console.error('风险评分失败，降级为绿色:', error);
    return {
      score: 0,
      riskLevel: 'green',
      triggerReason: { scoring_error: 0 },
      shouldCallLlm: false,
      llmVerified: 0,
      llmVerdict: null,
      actionTaken: 'none',
      elapsedMs: Date.now() - startedAt
    };
  } finally {
    if (connection) connection.release();
  }
}

function buildLlmPrompt(recentLogs, profile, triggerReason) {
  const profileSummary = {
    login_hour_distribution: parseJsonField(profile.login_hour_distribution, []),
    common_ip_segments: parseJsonField(profile.common_ip_segments, []),
    hourly_ops_mean: profile.hourly_ops_mean,
    hourly_ops_std: profile.hourly_ops_std,
    sensitive_ops_ratio: profile.sensitive_ops_ratio,
    param_abnormality_baseline: profile.param_abnormality_baseline
  };

  return [
    '你是账号安全风控分析器，请判断当前行为是否可疑。',
    '仅输出JSON，不要输出额外文本。',
    '返回格式：{"verdict":"suspicious|normal","confidence":0.0,"reason":"..."}',
    `最近20条行为摘要: ${JSON.stringify(recentLogs)}`,
    `用户画像摘要: ${JSON.stringify(profileSummary)}`,
    `当前异常维度: ${JSON.stringify(triggerReason)}`
  ].join('\n');
}

function callDeepSeekForVerify(prompt) {
  return new Promise((resolve) => {
    const apiKey = process.env.DEEPSEEK_API_KEY;
    if (!apiKey) {
      resolve(null);
      return;
    }

    const payload = JSON.stringify({
      model: 'deepseek-chat',
      messages: [
        { role: 'system', content: '你是风控安全助手。' },
        { role: 'user', content: prompt }
      ],
      temperature: 0.1
    });

    const req = https.request(
      {
        hostname: 'api.deepseek.com',
        path: '/chat/completions',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'Content-Length': Buffer.byteLength(payload)
        },
        timeout: 10000
      },
      (res) => {
        let body = '';
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => {
          try {
            const parsed = JSON.parse(body);
            const content = parsed?.choices?.[0]?.message?.content;
            if (!content) return resolve(null);
            const verdict = JSON.parse(content);
            resolve(verdict);
          } catch (error) {
            resolve(null);
          }
        });
      }
    );

    req.on('timeout', () => {
      req.destroy();
      resolve(null);
    });
    req.on('error', () => resolve(null));
    req.write(payload);
    req.end();
  });
}

async function insertRiskEvent(connection, businessUserId, scoreResult, llmVerified, llmVerdict, actionTaken) {
  await connection.query(
    `INSERT INTO risk_event
      (user_id, risk_score, risk_level, trigger_reason, action_taken, is_llm_verified, llm_verdict, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NOW())`,
    [
      businessUserId,
      scoreResult.score,
      scoreResult.riskLevel,
      JSON.stringify(scoreResult.triggerReason || {}),
      actionTaken || scoreResult.actionTaken || 'none',
      llmVerified ? 1 : 0,
      llmVerdict ? JSON.stringify(llmVerdict) : null
    ]
  );
}

async function runPostRiskActions(businessUserId, scoreResult) {
  let connection = null;
  try {
    // 1. 获取数据库连接并查询用户行为画像
    connection = await getConnection();
    const profile = await fetchProfile(connection, businessUserId);

    // 2. 初始化变量：最终风险等级、执行动作、LLM验证状态等
    let finalLevel = scoreResult.riskLevel;
    let actionTaken = scoreResult.actionTaken || 'none';
    let llmVerified = 0;
    let llmVerdict = null;

    // 3. 若需要调用LLM且用户画像存在，执行二次验证
    if (scoreResult.shouldCallLlm && profile) {
      // 3.1 获取最近20条行为日志，构建LLM验证提示词
      const [logs] = await connection.query(
        `SELECT timestamp, request_path, ip_address, request_method, menu_code
         FROM user_behavior_log
         WHERE user_id = ?
         ORDER BY timestamp DESC
         LIMIT 20`,
        [businessUserId]
      );

      // 3.2 构建LLM提示词（包含行为日志、用户画像、异常维度）
      const prompt = buildLlmPrompt(logs || [], profile, scoreResult.triggerReason || {});


      // 3.3 调用DeepSeek API获取LLM判定结果
      const verdict = await callDeepSeekForVerify(prompt);
      llmVerified = verdict ? 1 : 0;
      llmVerdict = verdict || { verdict: 'unknown', confidence: 0, reason: 'llm unavailable' };

      // 3.4 若LLM判定为可疑且置信度>0.7，升级风险等级为红色并执行权限衰减
      if (verdict && verdict.verdict === 'suspicious' && Number(verdict.confidence) > 0.7) {
        finalLevel = 'red';
        actionTaken = 'permission_decay';
      }
    }

    // 4. 根据最终风险等级执行对应动作
    if (finalLevel === 'red') {
      // 红色风险：执行权限衰减
      await applyRiskDecay(businessUserId, 'red');
      actionTaken = 'permission_decay';
    } else {
      // 非红色风险：报告正常活动（可能用于更新用户行为画像基线）
      reportNormalActivity(businessUserId);
    }

    // 5. 将风险事件记录到数据库
    await insertRiskEvent(connection, businessUserId, { ...scoreResult, riskLevel: finalLevel }, llmVerified, llmVerdict, actionTaken);
  } catch (error) {
    // 异常处理：记录错误日志
    console.error('风险事件后处理失败:', error);
  } finally {
    // 释放数据库连接
    if (connection) connection.release();
  }
}

module.exports = {
  evaluateRiskScore,
  runPostRiskActions,
  /** 供单测 Mock / 直接调用（生产由 runPostRiskActions 内部调用） */
  callDeepSeekForVerify
};
