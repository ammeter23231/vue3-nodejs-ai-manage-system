<template>
  <div class="container">
    <div ref="screenRef" class="screen" :style="screenStyle">
      <header class="screen-header">
        <button type="button" class="back-btn" @click="goBack">
          <el-icon><ArrowLeft /></el-icon>
          <span>返回</span>
        </button>
        <h1 class="screen-title">安全运营数据大屏</h1>
        <span class="conn-badge" :class="{ live: connected }">
          {{ connected ? '实时连接' : useMock ? '示例数据' : '连接中…' }}
        </span>
      </header>

      <div class="screen-body">
        <div class="screen-row screen-row--top">
          <SecurityOverviewPanel
            class="cell"
            :data="overview.securityOverview"
            :loading="initialLoading"
            :data-source="overview.dataSource"
          />
          <RiskTrendChart
            class="cell"
            :data="overview.riskTrend7Days"
            :loading="initialLoading"
          />
          <TopUsersPanel
            class="cell"
            :users="overview.topUsers"
            :loading="initialLoading"
          />
        </div>
        <div class="screen-row screen-row--bottom">
          <BehaviorLogFeed
            class="cell"
            :logs="recentLogs"
            :loading="initialLoading"
            :live="connected"
          />
          <DepartmentRiskChart
            class="cell"
            :data="overview.departmentRisk"
            :loading="initialLoading"
          />
          <HourlyOpsChart
            class="cell"
            :data="overview.hourlyDistribution"
            :loading="initialLoading"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed, onMounted, nextTick, provide, defineAsyncComponent } from 'vue'
import { useRouter } from 'vue-router'
import { ArrowLeft } from '@element-plus/icons-vue'
import { useScreenScale } from './composables/useScreenScale'
import { useScreenWebSocket } from './composables/useScreenWebSocket'
import { reqScreenOverview } from '@/api/screen'
import type { ScreenOverviewData, ScreenBehaviorLog } from '@/api/screen'
import {
  REPORT_SCREEN_CHART_READY_KEY,
  SCREEN_CHART_SLOT_COUNT,
} from './chartReadiness'
import { prefetchScreenChartChunks } from './prefetchCharts'
import SecurityOverviewPanel from './components/SecurityOverviewPanel.vue'
import TopUsersPanel from './components/TopUsersPanel.vue'
import BehaviorLogFeed from './components/BehaviorLogFeed.vue'

prefetchScreenChartChunks()

const RiskTrendChart = defineAsyncComponent(() => import('./components/RiskTrendChart.vue'))
const DepartmentRiskChart = defineAsyncComponent(() => import('./components/DepartmentRiskChart.vue'))
const HourlyOpsChart = defineAsyncComponent(() => import('./components/HourlyOpsChart.vue'))

const router = useRouter()
const { scale } = useScreenScale()
const screenRef = ref<HTMLElement | null>(null)
const initialLoading = ref(true)
const recentLogs = ref<ScreenBehaviorLog[]>([])

const overview = reactive<ScreenOverviewData>(createEmptyOverview())

const screenStyle = computed(() => ({
  transform: `scale(${scale.value}) translate(-50%, -50%)`,
}))

let phase1Complete = false
let chartReadyCount = 0
let shellDurationMs: number | null = null

function getLatestMeasureDuration(name: string): number | null {
  const list = performance.getEntriesByName(name, 'measure')
  const latest = list[list.length - 1]
  return latest ? Math.round(latest.duration) : null
}

function tryFinishPhase2() {
  if (!phase1Complete || chartReadyCount < SCREEN_CHART_SLOT_COUNT) return
  performance.mark('screen-phase2-end')
  try {
    performance.measure('screen-chunks-total', 'screen-phase1-start', 'screen-phase2-end')
    const chunksDuration = getLatestMeasureDuration('screen-chunks-total')
    if (chunksDuration !== null) {
      console.log('[数据大屏] 图表 chunk 总用时(ms):', chunksDuration)
    }
    if (shellDurationMs !== null && chunksDuration !== null) {
      console.log('[数据大屏] 总用时(ms):', Math.max(shellDurationMs, chunksDuration))
    }
  } catch {
    /* ignore */
  }
}

provide(REPORT_SCREEN_CHART_READY_KEY, () => {
  chartReadyCount += 1
  tryFinishPhase2()
})

function createEmptyOverview(): ScreenOverviewData {
  const dates: string[] = []
  const labels: string[] = []
  for (let i = 6; i >= 0; i -= 1) {
    const d = new Date()
    d.setDate(d.getDate() - i)
    dates.push(d.toISOString().slice(0, 10))
    labels.push(['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()])
  }
  return {
    securityOverview: {
      totalUsers: 0,
      todayRiskEvents: 0,
      decayingAccounts: 0,
      totalAiMonitors: 0,
      todayBehaviorLogs: 0,
      todayHighRiskEvents: 0,
      onlineUsers: 0,
    },
    recentLogs: [],
    riskTrend7Days: {
      dates,
      labels,
      series: { green: [], yellow: [], orange: [], red: [] },
    },
    departmentRisk: [],
    topUsers: [],
    hourlyDistribution: {
      hours: Array.from({ length: 24 }, (_, i) => i),
      op_counts: Array(24).fill(0),
      avg_risk_scores: Array(24).fill(0),
    },
    dataSource: 'loading',
  }
}

function applyOverview(data: ScreenOverviewData) {
  Object.assign(overview, data)
  if (data.recentLogs?.length) {
    recentLogs.value = data.recentLogs.slice(0, 20)
  }
  initialLoading.value = false
}

function mergeLogsAppend(incoming: ScreenBehaviorLog[]) {
  if (!incoming.length) return
  const ids = new Set(recentLogs.value.map((l) => l.log_id))
  const fresh = incoming.filter((l) => !ids.has(l.log_id))
  if (!fresh.length) return
  recentLogs.value = [...fresh, ...recentLogs.value].slice(0, 20)
}

const { connected, useMock } = useScreenWebSocket({
  onOverview: applyOverview,
  onLogsAppend: mergeLogsAppend,
})

async function fetchOverviewFallback() {
  try {
    const res = await reqScreenOverview()
    if (res.code === 200 && res.data) {
      applyOverview(res.data)
      return
    }
  } catch {
    /* HTTP 兜底失败 */
  }
  if (overview.dataSource === 'loading') {
    applyOverview(buildMockOverview())
  }
}

function buildMockOverview(): ScreenOverviewData {
  const base = createEmptyOverview()
  const series = { green: [] as number[], yellow: [] as number[], orange: [] as number[], red: [] as number[] }
  for (let i = 0; i < 7; i += 1) {
    series.green.push(8 + i * 2)
    series.yellow.push(3 + (i % 3))
    series.orange.push(2 + (i % 2))
    series.red.push(1 + (i % 4))
  }
  return {
    ...base,
    securityOverview: {
      totalUsers: 1286,
      todayRiskEvents: 47,
      decayingAccounts: 3,
      totalAiMonitors: 9824,
      todayBehaviorLogs: 3562,
      todayHighRiskEvents: 5,
      onlineUsers: 42,
    },
    recentLogs: buildMockLogs(),
    riskTrend7Days: { ...base.riskTrend7Days, series },
    departmentRisk: [
      { department_name: '研发部', normal_ops: 420, risk_ops: 38 },
      { department_name: '运营部', normal_ops: 310, risk_ops: 52 },
      { department_name: '财务部', normal_ops: 180, risk_ops: 12 },
      { department_name: '人事部', normal_ops: 95, risk_ops: 8 },
    ],
    topUsers: [
      { username: 'admin', display_name: '系统管理员', op_count: 486, avg_risk_score: 12.4 },
      { username: 'zhangsan', display_name: '张三', op_count: 392, avg_risk_score: 28.6 },
      { username: 'lisi', display_name: '李四', op_count: 318, avg_risk_score: 45.2 },
      { username: 'wangwu', display_name: '王五', op_count: 275, avg_risk_score: 18.1 },
      { username: 'zhaoliu', display_name: '赵六', op_count: 241, avg_risk_score: 33.7 },
    ],
    hourlyDistribution: {
      hours: Array.from({ length: 24 }, (_, i) => i),
      op_counts: Array.from({ length: 24 }, (_, h) =>
        h >= 9 && h <= 18 ? 80 + Math.round(Math.sin((h - 9) / 4) * 40) : 15 + (h % 5) * 3,
      ),
      avg_risk_scores: Array.from({ length: 24 }, (_, h) =>
        Math.round((h >= 22 || h <= 5 ? 42 : 18 + (h % 7) * 3) * 10) / 10,
      ),
    },
    dataSource: 'mock',
  }
}

function buildMockLogs(): ScreenBehaviorLog[] {
  const levels: ScreenBehaviorLog['risk_level'][] = ['green', 'yellow', 'orange', 'red']
  return Array.from({ length: 15 }, (_, i) => {
    const t = new Date()
    t.setSeconds(t.getSeconds() - i * 17)
    return {
      log_id: 9000 - i,
      username: `user${i + 1}`,
      display_name: `用户${i + 1}`,
      timestamp: t.toISOString(),
      request_path: `/admin/module/${i}`,
      menu_name: ['用户管理', '角色权限', '安全审计', '数据大屏', '系统设置'][i % 5],
      risk_level: levels[i % 4],
      ip_segment: `192.168.${(i % 3) + 1}.*.*`,
    }
  })
}

function goBack() {
  if (window.history.length > 1) router.back()
  else router.push('/')
}

onMounted(async () => {
  await fetchOverviewFallback()
  await nextTick()
  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => resolve())
    })
  })
  performance.mark('screen-phase1-end')
  try {
    performance.measure('screen-shell', 'screen-phase1-start', 'screen-phase1-end')
    shellDurationMs = getLatestMeasureDuration('screen-shell')
  } catch {
    /* ignore */
  }
  phase1Complete = true
  tryFinishPhase2()
})
</script>

<style scoped lang="scss">
.container {
  width: 100vw;
  height: 100vh;
  overflow: hidden;
  background: url(./images/bg.png) no-repeat center center;
  background-size: cover;
}

.screen {
  position: fixed;
  width: 1920px;
  height: 1080px;
  left: 50%;
  top: 50%;
  transform-origin: left top;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  padding: 12px 20px 16px;
}

.screen-header {
  position: relative;
  flex-shrink: 0;
  height: 56px;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 10px;
}

.back-btn {
  position: absolute;
  left: 0;
  top: 50%;
  transform: translateY(-50%);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 16px;
  border: 1px solid rgba(64, 158, 255, 0.45);
  border-radius: 4px;
  background: rgba(8, 32, 68, 0.75);
  color: #e8f4ff;
  font-size: 14px;
  cursor: pointer;
  transition: background 0.2s, border-color 0.2s;

  &:hover {
    background: rgba(20, 60, 110, 0.85);
    border-color: rgba(100, 200, 255, 0.7);
  }
}

.screen-title {
  margin: 0;
  font-size: 32px;
  font-weight: 700;
  letter-spacing: 4px;
  color: #e8f4ff;
  text-shadow: 0 0 20px rgba(58, 160, 255, 0.55);
}

.conn-badge {
  position: absolute;
  right: 0;
  top: 50%;
  transform: translateY(-50%);
  font-size: 12px;
  color: #8eb9e8;
  padding: 4px 10px;
  border-radius: 12px;
  border: 1px solid rgba(64, 158, 255, 0.25);
  background: rgba(8, 28, 58, 0.6);

  &.live {
    color: #3dd68c;
    border-color: rgba(61, 214, 140, 0.4);
  }
}

.screen-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.screen-row {
  flex: 1;
  min-height: 0;
  display: grid;
  gap: 12px;
  align-items: stretch;
}

.screen-row--top {
  grid-template-columns: 1fr 2fr 1fr;
}

.screen-row--bottom {
  grid-template-columns: 7fr 12fr 9fr;
}

.cell {
  min-width: 0;
  min-height: 0;
  height: 100%;
}
</style>
