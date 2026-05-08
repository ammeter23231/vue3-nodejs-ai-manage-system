# 基于实时行为分析的账号AI反盗用架构说明

## 1. 整体架构流程图

```mermaid
flowchart LR
    A[用户请求] --> B[Express app]
    B --> C[behavior-collector 中间件]
    C --> D[risk-scoring.service 实时评分]
    D --> E[permission-guard 内存态检查]
    E --> F[业务 Controller/Service]
    F --> G[响应返回]
    C --> H[(user_behavior_log)]
    H --> I[behavior-profile.service]
    I --> J[(user_behavior_profile)]
    D --> K[(risk_event)]
    D --> L[DeepSeek 二次验证]
    L --> K
    D --> M[permission-guard.service 衰减Map]
```

## 2. 模块职责与依赖

- `src/middlewares/behavior-collector.js`
  - 负责行为采集、滑动窗口计数、同步风险评分、异步日志写入与后处理触发。
  - 依赖 `tokenService`、`risk-scoring.service`、`behavior-profile.service`。
- `src/services/behavior-profile.service.js`
  - 负责用户画像初始化与每日重算。
  - 依赖 MySQL（`dataBase/db.js`）。
- `src/services/risk-scoring.service.js`
  - 负责6维度异常评分、橙色区间 DeepSeek 二次验证、`risk_event` 入库、触发权限衰减。
  - 依赖 `permission-guard.service`、`behavior-profile.service`、MySQL。
- `src/services/permission-guard.service.js`
  - 维护 `Map<user_id, 衰减态>`，实现按钮权限阻断和到期恢复。
  - 被 `utils/permissionGuard.js` 和 `Control/auth.js` 调用。
- `src/services/data-lifecycle.service.js`
  - 负责热温冷分层、归档压缩导出、过期清理。
  - 每日凌晨3点执行。
- `utils/permissionGuard.js`
  - 在原有权限码校验基础上，新增安全衰减校验。
- `Control/auth.js`
  - 在 `/admin/acl/index/info` 返回用户权限前，按衰减状态过滤菜单/按钮。

## 3. 数据流生命周期

```mermaid
flowchart TD
    A[请求进入 behavior-collector] --> B[采集特征]
    B --> C[写入 user_behavior_log]
    C --> D[behavior-profile.service 计算画像]
    D --> E[user_behavior_profile 基线]
    B --> F[risk-scoring.service 实时评分]
    E --> F
    F --> G{风险等级}
    G -->|green/yellow| H[仅记录 risk_event]
    G -->|orange| I[DeepSeek 二次验证]
    I --> H
    G -->|red| J[permission_decay]
    J --> H
    C --> K[data-lifecycle.service]
    K --> L[user_behavior_log_archive]
    L --> M[data/archive/*.json.gz]
    M --> N[>365天自动删除]
```

## 4. 风险等级处置决策树

```mermaid
flowchart TD
    A[总分 0~100] --> B{分数区间}
    B -->|0~30| C[绿色: 记录日志, 不处置]
    B -->|30~65| D[黄色: 重点观察, 不处置]
    B -->|65~85| E[橙色: 调用 DeepSeek 二次验证]
    E --> F{verdict=suspicious 且 confidence>0.7?}
    F -->|是| G[升级红色: permission_decay 15分钟]
    F -->|否| H[保留橙色: 记录 risk_event]
    B -->|85~100| G
```

## 5. 配置项说明

- `DEEPSEEK_API_KEY`
  - DeepSeek API 密钥；未配置时橙色区间按原分数处理，不触发模型校验。
- `RISK_SCORE_YELLOW_THRESHOLD`（默认 `30`）
- `RISK_SCORE_ORANGE_THRESHOLD`（默认 `65`）
- `RISK_SCORE_RED_THRESHOLD`（默认 `85`）
  - 风险分级阈值，读取位置：`src/services/risk-scoring.service.js`
- `PERMISSION_DECAY_DURATION_MINUTES`（默认 `15`）
  - 权限衰减有效时长，读取位置：`src/services/permission-guard.service.js`
- `BEHAVIOR_DATA_RETENTION_DAYS`（默认 `90`）
  - 热数据保留天数，读取位置：`src/services/data-lifecycle.service.js`

## 6. 部署注意事项

- 启动前需先初始化表：
  1. `src/db/init-behavior-analysis.sql`（行为日志、画像、风险事件）
  2. `src/db/init-behavior-archive.sql`（归档表）
- 启动应用时会自动注册：
  - 画像定时任务（每日0点）
  - 生命周期任务（每日3点）
- 需保证目录存在写权限：
  - `data/archive/`（冷数据压缩文件输出目录，服务会自动创建）
- 若是多实例部署，当前内存Map（滑窗计数、权限衰减）建议后续迁移到 Redis 统一状态。
