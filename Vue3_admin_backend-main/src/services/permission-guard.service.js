const getConnection = require('../../dataBase/db');

const decayMinutes = Number(process.env.PERMISSION_DECAY_DURATION_MINUTES || 15);
const DECAY_DURATION_MS = Math.max(1, decayMinutes) * 60 * 1000;

/**
 * @typedef {Object} DecayState
 * @property {'green'|'yellow'|'orange'|'red'} riskLevel
 * @property {number} decayExpireTime
 * @property {Set<string>} blockedMenuCodes
 * @property {number} lastHighRiskAt
 */

/** @type {Map<number, DecayState>} */
const decayStateMap = new Map();
/** @type {Set<string>|null} */
let type2MenuCodeCache = null;

async function getAllType2MenuCodes() {
  if (type2MenuCodeCache) return type2MenuCodeCache;

  let connection = null;
  try {
    connection = await getConnection();
    const [rows] = await connection.query(
      "SELECT code FROM menu WHERE type = 2 AND code IS NOT NULL AND code != ''"
    );
    type2MenuCodeCache = new Set((rows || []).map((row) => String(row.code)));
    return type2MenuCodeCache;
  } catch (error) {
    console.error('加载type=2菜单编码失败:', error);
    return new Set();
  } finally {
    if (connection) connection.release();
  }
}

function clearExpiredDecayIfNeeded(businessUserId) {
  const state = decayStateMap.get(businessUserId);
  if (!state) return;

  if (Date.now() > state.decayExpireTime) {
    decayStateMap.delete(businessUserId);
  }
}

async function applyRiskDecay(businessUserId, riskLevel) {
  clearExpiredDecayIfNeeded(businessUserId);
  if (riskLevel !== 'red') return;

  const blockedMenuCodes = await getAllType2MenuCodes();
  decayStateMap.set(businessUserId, {
    riskLevel: 'red',
    decayExpireTime: Date.now() + DECAY_DURATION_MS,
    blockedMenuCodes,
    lastHighRiskAt: Date.now()
  });
}

function reportNormalActivity(businessUserId) {
  const state = decayStateMap.get(businessUserId);
  if (!state) return;
  if (Date.now() > state.decayExpireTime) {
    decayStateMap.delete(businessUserId);
  }
}

function checkPermission(businessUserId, menuCode) {
  if (!menuCode) return true;
  clearExpiredDecayIfNeeded(businessUserId);

  const state = decayStateMap.get(businessUserId);
  if (!state) return true;
  if (Date.now() > state.decayExpireTime) {
    decayStateMap.delete(businessUserId);
    return true;
  }

  return !state.blockedMenuCodes.has(String(menuCode));
}

function filterCodesByDecay(businessUserId, codes) {
  if (!Array.isArray(codes) || codes.length === 0) return [];
  return codes.filter((code) => checkPermission(businessUserId, code));
}

function clearRiskDecay(businessUserId) {
  decayStateMap.delete(businessUserId);
}

/** 清空衰减状态并刷新 type=2 菜单缓存（仅测试用） */
function resetPermissionGuardForTests() {
  decayStateMap.clear();
  type2MenuCodeCache = null;
}

module.exports = {
  applyRiskDecay,
  reportNormalActivity,
  checkPermission,
  filterCodesByDecay,
  clearRiskDecay,
  resetPermissionGuardForTests
};
