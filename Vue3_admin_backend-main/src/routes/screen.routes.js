const express = require('express');
const router = express.Router();
const { verifyToken } = require('../../utils/verifyToken');
const { buildScreenOverview } = require('../services/screen-data.service');

/** GET /admin/screen/overview — 大屏初始数据（WebSocket 不可用时的兜底） */
router.get('/admin/screen/overview', verifyToken, async (req, res) => {
  try {
    const data = await buildScreenOverview();
    return res.success(data, 'success');
  } catch (err) {
    console.error('[screen] overview', err);
    return res.error(500, '服务器内部错误');
  }
});

module.exports = router;
