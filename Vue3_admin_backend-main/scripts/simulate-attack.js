/**
 * 模拟盗用攻击流量（需后端已启动）
 * 运行：node scripts/simulate-attack.js
 * 环境变量：
 *   BASE_URL 默认 http://127.0.0.1:5000
 *   TEST_USERNAME 默认 test_admin
 *   TEST_PASSWORD 默认 123456
 *   TEST_TOKEN 若已设置则跳过登录直接使用
 */
const path = require('path');
const axios = require('axios');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:5000';
const TEST_USERNAME = process.env.TEST_USERNAME || 'zhangsan';
const TEST_PASSWORD = process.env.TEST_PASSWORD || '111111';

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  let token = process.env.TEST_TOKEN || '';
  if (!token) {
    const loginRes = await axios.post(
      `${BASE_URL}/admin/acl/index/login`,
      { username: TEST_USERNAME, password: TEST_PASSWORD, loginType: 'account' },
      { validateStatus: () => true }
    );
    if (loginRes.status !== 200 || !loginRes.data?.data?.accessToken) {
      console.error('登录失败:', loginRes.status, loginRes.data);
      process.exit(1);
    }
    token = loginRes.data.data.accessToken;
  }

  const headers = {
    Authorization: `Bearer ${token}`,
    token
  };

  let total = 0;
  let ok = 0;
  let fail = 0;

  const fire = async (cfg) => {
    total += 1;
    try {
      const res = await axios({ ...cfg, validateStatus: () => true });
      if (res.status >= 200 && res.status < 400) ok += 1;
      else fail += 1;
    } catch (e) {
      fail += 1;
    }
  };

  const burst = 55;
  const gapMs = Math.max(10, Math.floor((30 * 1000) / burst));

  for (let i = 0; i < burst; i += 1) {
    const menu = i % 2 === 0 ? 'btn.User.remove' : 'btn.Role.assgin';
    await fire({
      method: 'GET',
      url: `${BASE_URL}/admin/acl/index/info`,
      headers: { ...headers, 'x-menu-code': menu }
    });
    if (i % 5 === 0) {
      await fire({
        method: 'GET',
        url: `${BASE_URL}/admin/acl/permission`,
        headers
      });
    }
    if (i % 7 === 0) {
      await fire({
        method: 'DELETE',
        url: `${BASE_URL}/admin/product/deleteSpu/0`,
        headers: { ...headers, 'x-menu-code': 'btn.User.remove' }
      });
    }
    if (i % 11 === 0) {
      await fire({
        method: 'DELETE',
        url: `${BASE_URL}/admin/acl/user/batchRemove`,
        headers: { ...headers, 'Content-Type': 'application/json' },
        data: [999001, 999002]
      });
    }
    if (i % 13 === 0) {
      await fire({
        method: 'POST',
        url: `${BASE_URL}/admin/acl/permission/doAssign?roleId=1&permissionId=1,2,3`,
        headers: { ...headers, 'x-menu-code': 'btn.Role.assgin' }
      });
    }
    await sleep(gapMs);
  }

  console.log('\n========== simulate-attack 摘要 ==========');
  console.log(`BASE_URL=${BASE_URL} user=${TEST_USERNAME}`);
  console.log(`总请求数=${total} 成功=${ok} 失败=${fail}`);
  console.log('请检查 risk_event 表最新记录，验证 test_admin 的风险等级和权限状态');
  console.log('===========================================\n');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
