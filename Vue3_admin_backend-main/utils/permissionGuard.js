const { getUserPermissions } = require('../dataBase/api');
const { checkPermission } = require('../src/services/permission-guard.service');

function createPermissionGuard(requiredCode) {
  return async (req, res, next) => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.error(401, '未认证或登录已过期');
      }

      const userPermissions = await getUserPermissions(userId);
      if (!userPermissions) {
        return res.error(401, '用户不存在或登录已失效');
      }

      const allCodes = new Set([
        ...(Array.isArray(userPermissions.routes) ? userPermissions.routes : []),
        ...(Array.isArray(userPermissions.buttons) ? userPermissions.buttons : [])
      ]);

      if (!allCodes.has(requiredCode)) {
        return res.error(403, '当前账号无此操作权限');
      }
      if (!checkPermission(userPermissions.businessUserId, requiredCode)) {
        return res.error(403, '当前账号处于安全限制期，暂不可执行该操作');
      }

      next();
    } catch (error) {
      console.log('权限校验异常：', error);
      return res.error(500, '权限校验失败，请稍后再试');
    }
  };
}

module.exports = {
  createPermissionGuard
};
