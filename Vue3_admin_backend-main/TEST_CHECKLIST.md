# AI 反盗用模块 — 测试清单（自动化 + 手动）

## 1. 技术说明：DeepSeek 调用与 Mock

- **实现方式**：`src/services/risk-scoring.service.js` 使用 Node 内置 **`https.request`** 请求 `https://api.deepseek.com/chat/completions`。
- **单测 Mock**：使用 **`nock`** 在传输层拦截 HTTPS，无需真实外网与费用；在 `test/jest.setup.js` 的 `afterAll` 中 `nock.cleanAll()`。
- **注意**：`runPostRiskActions` 仅在 `process.env.DEEPSEEK_API_KEY` 有值且评分为橙色策略触发 LLM 时才会请求；单测中显式设置 `DEEPSEEK_API_KEY=test-mock-key` 并配合 nock。

## 2. 自动化测试（Jest）

**命令**：`npm test`（`jest --runInBand`）

**文件**：`test/behavior-antitheft.test.js`

| 用例描述 | 说明 |
|---------|------|
| 正常请求写入 user_behavior_log | supertest + 首个用户 token |
| 静态资源不记录 | GET `/static/...` |
| 未登录不写日志 | POST 登录失败 |
| 滑动窗口 5 次计数 | `getWindowCountsForTest` |
| 写入失败降级 | 全局 `__BEHAVIOR_LOG_WRITE_FAIL_TEST__` |
| 画像首次写入与 ON DUPLICATE | 专用用户 `jest_antitheft_core` |
| 无日志用户画像 | 临时插入用户后清理 |
| 新用户无画像评分 | ghost `user_id` |
| 正常 / 异常 IP / 注入 / 组合 red | 更新 `user_behavior_profile` 后断言 |
| DeepSeek suspicious / normal / 500 | nock + `runPostRiskActions` |
| 权限衰减过滤与 risk_event | `applyRiskDecay` / `filterCodesByDecay` / `clearRiskDecay` |
| 数据生命周期热迁移、冷导出、幂等 | `moveHotToWarm` / `exportWarmToCold` / `runDataLifecycleNow` |

**数据库**：若无法连接 MySQL，除「占位」外其余用例会 **skip**（`HAS_DB === false`）。请在本机启动 MySQL 并配置 `.env` 或 `dataBase/config.js` 后再跑全量。

**Jest 与定时任务**：`NODE_ENV=test` 时 `app.js` **不启动** `node-cron`（避免 Jest 挂起）；见 `test/jest.setup.js`。

## 3. 性能基准

**命令**：`npm run test:bench`（即 `node test/behavior-antitheft.bench.js`）

**输出**：控制台表格 + `test/benchmark-results.json`

指标含：全链路延迟、评分 P95、1 万条日志插入 + 画像重算、100 用户衰减过滤总耗时等（部分阈值在弱机器上可能 `FAIL`，以 JSON 中 `pass` 为准）。

## 4. 种子数据脚本

**命令**：`npm run seed -- --days=30 --users=5 --clean`

等价：`node scripts/seed-behavior-data.js --days=30 --users=5 --clean`

- 创建 `test_admin`、`test_user_1`…（若已存在则复用并补全 `user_role`）
- 写入约 30 天行为日志；`test_admin` 在接近末尾一天注入凌晨异常流量
- 末尾对种子用户执行 `recalculateProfileByBusinessUserId`

（说明：仓库默认 **Node** 运行脚本；若你本地已全局安装 `ts-node`，可自行执行 `npx ts-node scripts/seed-behavior-data.js`，与 `node` 等价。）

## 5. 攻击模拟脚本

**命令**：`npm run test:simulate`（需先 `npm start` 启动后端）

环境变量见 `.env.example`：`BASE_URL`、`TEST_TOKEN`、`TEST_USERNAME`、`TEST_PASSWORD`。

## 6. 手动验证（SQL / curl）

### 6.1 行为日志是否有记录

```sql
SELECT COUNT(*) AS c FROM user_behavior_log WHERE timestamp > DATE_SUB(NOW(), INTERVAL 1 HOUR);
SELECT user_id, request_path, timestamp FROM user_behavior_log ORDER BY log_id DESC LIMIT 10;
```

### 6.2 风险事件

```sql
SELECT event_id, user_id, risk_score, risk_level, action_taken, is_llm_verified, LEFT(llm_verdict,80), created_at
FROM risk_event ORDER BY event_id DESC LIMIT 15;
```

### 6.3 红色后菜单接口（按钮被过滤）

先触发高风险（或运行 `npm run test:simulate`），再：

```bash
curl -s "http://127.0.0.1:5000/admin/acl/index/info" -H "Authorization: Bearer <你的accessToken>" -H "token: <你的accessToken>"
```

检查返回 JSON 中 `data.buttons` 是否明显减少（`type=2` 被衰减逻辑过滤）。

### 6.4 真实 DeepSeek（费用自理）

在 `.env` 配置 `DEEPSEEK_API_KEY`，制造橙色评分后查看 `risk_event.is_llm_verified` 与 `llm_verdict`。

### 6.5 手动触发数据归档

在 Node REPL 或临时脚本中：

```javascript
require('dotenv').config();
require('./src/services/data-lifecycle.service').runDataLifecycleNow().then(() => process.exit(0));
```

或等待每日凌晨 3 点定时任务。

### 6.6 归档目录

项目内目录：`Vue3_admin_backend-main/data/archive/`（与 `data-lifecycle.service.js` 中 `ARCHIVE_DIR` 一致）。

---

**验收建议顺序**：配置 DB → `npm run seed`（可选）→ `npm test` → `npm run test:bench` → 启动服务 → `npm run test:simulate` → 上述 SQL 抽查。
