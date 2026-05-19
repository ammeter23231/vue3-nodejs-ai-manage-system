<template>
  <div class="screen-panel" v-loading="loading">
    <div class="screen-panel__head">
      <h3 class="screen-panel__title">全局安全概览</h3>
      <el-tag v-if="dataSource === 'mock'" size="small" type="info" effect="plain">示例</el-tag>
    </div>
    <div class="screen-panel__body">
      <div class="metric-grid">
        <div
          v-for="item in metrics"
          :key="item.key"
          class="metric-card"
          :class="item.tone"
        >
          <el-icon class="metric-icon"><component :is="item.icon" /></el-icon>
          <div class="metric-text">
            <div class="metric-label">{{ item.label }}</div>
            <div class="metric-value">{{ item.value }}</div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import {
  User,
  Warning,
  Lock,
  Cpu,
  Document,
  Bell,
  Connection,
} from '@element-plus/icons-vue'
import type { ScreenSecurityOverview } from '@/api/screen'

const props = defineProps<{
  data: ScreenSecurityOverview
  loading?: boolean
  dataSource?: string
}>()

const metrics = computed(() => [
  { key: 'users', label: '总注册用户数', value: props.data.totalUsers, icon: User, tone: 'tone-primary' },
  { key: 'risk', label: '今日风险事件', value: props.data.todayRiskEvents, icon: Warning, tone: 'tone-warn' },
  { key: 'decay', label: '权限衰减账号', value: props.data.decayingAccounts, icon: Lock, tone: 'tone-danger' },
  { key: 'ai', label: '累计 AI 监测', value: props.data.totalAiMonitors, icon: Cpu, tone: 'tone-info' },
  { key: 'logs', label: '今日行为日志', value: props.data.todayBehaviorLogs ?? 0, icon: Document, tone: 'tone-primary' },
  { key: 'high', label: '今日高危事件', value: props.data.todayHighRiskEvents ?? 0, icon: Bell, tone: 'tone-danger' },
  { key: 'online', label: '近 15 分钟活跃', value: props.data.onlineUsers ?? 0, icon: Connection, tone: 'tone-success' },
])
</script>

<script lang="ts">
export default { name: 'SecurityOverviewPanel' }
</script>

<style scoped lang="scss">
@import '../styles/panel.scss';

.metric-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  grid-template-rows: repeat(4, 1fr);
  gap: 8px;
  height: 100%;
}

.metric-card {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  min-height: 0;
  border-radius: 6px;
  background: rgba(12, 40, 78, 0.55);
  border: 1px solid rgba(64, 158, 255, 0.22);
}

.metric-icon {
  font-size: 22px;
  flex-shrink: 0;
  color: #5eb8ff;
}

.metric-label {
  font-size: 12px;
  color: #8eb9e8;
  line-height: 1.3;
}

.metric-value {
  font-size: 20px;
  font-weight: 700;
  color: #e8f4ff;
  font-variant-numeric: tabular-nums;
}

.tone-warn .metric-icon { color: #f0d060; }
.tone-danger .metric-icon { color: #ff8a96; }
.tone-success .metric-icon { color: #3dd68c; }
.tone-info .metric-icon { color: #7ec8ff; }
</style>
