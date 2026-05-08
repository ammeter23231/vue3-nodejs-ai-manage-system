const { verifyAccessToken } = require('./tokenService');

const verifyToken = (req, res, next) => {
    try {
        // 从请求头获取 access token，兼容两种传法
        const authorization = req.headers.authorization || '';
        const bearerToken = authorization.startsWith('Bearer ')
            ? authorization.slice(7)
            : '';
        const token = bearerToken || req.headers.token;

        if (!token) {
            return res.error(401, '未提供认证令牌');
        }

        // 验证 access token
        const decoded = verifyAccessToken(token);
        req.userId = decoded.userid;
        next();
    } catch (err) {
        console.log('Token验证失败：', err);
        return res.error(401, '认证令牌无效或已过期');
    }
};
module.exports={
    verifyToken
}