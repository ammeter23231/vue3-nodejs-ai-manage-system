<template>
  <div class="home-page">
    <!-- 原有欢迎模块 -->
    <el-card class="welcome-card" shadow="never">
      <div class="box">
        <img :src="userStore.avatar" alt="" class="avatar" />
        <div class="bottom">
          <h3 class="title">{{ getTime() }}好，{{ userStore.username }} !</h3>
          <div class="subtitle-row">
            <el-icon class="subtitle-icon">
              <Lock />
            </el-icon>
            <p class="subtitle">RBAC权限控制系统</p>
          </div>
        </div>
      </div>
    </el-card>

    <!-- 统计卡片 -->
    <el-row :gutter="16" class="stat-row">
      <el-col :xs="24" :sm="8">
        <el-card shadow="hover" class="stat-card" v-loading="loading">
          <div class="stat-inner">
            <div class="stat-icon stat-icon--primary">
              <el-icon :size="28"><User /></el-icon>
            </div>
            <div class="stat-meta">
              <div class="stat-label">用户总数</div>
              <div class="stat-value">{{ summary.totalUsers }}</div>
            </div>
          </div>
        </el-card>
      </el-col>
      <el-col :xs="24" :sm="8">
        <el-card shadow="hover" class="stat-card" v-loading="loading">
          <div class="stat-inner">
            <div class="stat-icon stat-icon--success">
              <el-icon :size="28"><TrendCharts /></el-icon>
            </div>
            <div class="stat-meta">
              <div class="stat-label">今日访问</div>
              <div class="stat-value">{{ summary.todayVisits }}</div>
            </div>
          </div>
        </el-card>
      </el-col>
      <el-col :xs="24" :sm="8">
        <el-card shadow="hover" class="stat-card" v-loading="loading">
          <div class="stat-inner">
            <div class="stat-icon stat-icon--warning">
              <el-icon :size="28"><View /></el-icon>
            </div>
            <div class="stat-meta">
              <div class="stat-label">在线用户（近15分钟活跃）</div>
              <div class="stat-value">{{ summary.onlineUsers }}</div>
            </div>
          </div>
        </el-card>
      </el-col>
    </el-row>

    <el-alert
      v-if="loadError"
      type="info"
      :closable="false"
      show-icon
      class="mb16"
      title="看板接口暂不可用，已使用本地示例数据展示。"
    />

    <!-- 图表区 -->
    <el-row :gutter="16" class="chart-row">
      <el-col :xs="24" :lg="16">
        <el-card shadow="never" class="chart-card">
          <template #header>
            <span class="card-head">近 7 天访问量</span>
          </template>
          <div ref="lineRef" class="chart-host"></div>
        </el-card>
      </el-col>
      <el-col :xs="24" :lg="8">
        <el-card shadow="never" class="chart-card">
          <template #header>
            <span class="card-head">用户地区分布（示例）</span>
          </template>
          <div ref="pieRef" class="chart-host chart-host--pie"></div>
        </el-card>
      </el-col>
    </el-row>

    <el-row :gutter="16">
      <el-col :span="24">
        <el-card shadow="never" class="chart-card">
          <template #header>
            <span class="card-head">近 7 天访问时段分布（0–23 时）</span>
          </template>
          <div ref="barRef" class="chart-host"></div>
        </el-card>
      </el-col>
    </el-row>
  </div>
</template>

<script setup lang="ts">
import { Lock, User, TrendCharts, View } from '@element-plus/icons-vue'
import { getTime } from '@/utils/time'
import useUserStore from '@/store/modules/user'
import useLayOutSettingStore from '@/store/modules/setting'
import { storeToRefs } from 'pinia'
import * as echarts from 'echarts'
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue'
import {
  reqDashboardSummary,
  type DashboardSummary,
} from '@/api/dashboard/index'

const userStore = useUserStore()
const settingStore = useLayOutSettingStore()
const { isDark } = storeToRefs(settingStore)

const loading = ref(false)
const loadError = ref(false)

const mockSummary = (): DashboardSummary => {
  const visitsLast7Days = []
  for (let i = 6; i >= 0; i -= 1) {
    const d = new Date()
    d.setDate(d.getDate() - i)
    visitsLast7Days.push({
      date: d.toISOString().slice(0, 10),
      value: Math.round(80 + Math.random() * 120 + (6 - i) * 15),
    })
  }
  return {
    totalUsers: 128,
    todayVisits: 356,
    onlineUsers: 12,
    visitsLast7Days,
    hourlyDistribution: Array.from({ length: 24 }, (_, h) =>
      Math.round(20 + 35 * Math.sin((h / 24) * Math.PI * 2) + (h % 5) * 12),
    ),
    regionPie: [
      { name: '华东', value: 35 },
      { name: '华北', value: 24 },
      { name: '华南', value: 20 },
      { name: '西南', value: 14 },
      { name: '其他', value: 7 },
    ],
  }
}

const summary = reactive<DashboardSummary>(mockSummary())

const lineRef = ref<HTMLDivElement | null>(null)
const barRef = ref<HTMLDivElement | null>(null)
const pieRef = ref<HTMLDivElement | null>(null)
let lineChart: echarts.ECharts | null = null
let barChart: echarts.ECharts | null = null
let pieChart: echarts.ECharts | null = null

const chartTheme = computed(() => {
  const dark = isDark.value
  return {
    text: dark ? '#cfd3dc' : '#606266',
    textSecondary: dark ? '#8b919d' : '#909399',
    axis: dark ? '#4c4d4f' : '#dcdfe6',
    split: dark ? '#363637' : '#ebeef5',
    tooltipBg: dark ? 'rgba(30,30,30,0.92)' : 'rgba(255,255,255,0.96)',
    tooltipBorder: dark ? '#4c4d4f' : '#e4e7ed',
    linePrimary: dark ? '#409eff' : '#337ecc',
    areaFrom: dark ? 'rgba(64,158,255,0.35)' : 'rgba(51,126,204,0.25)',
    barColor: dark ? '#67c23a' : '#529b2e',
    pieColors: dark
      ? ['#409eff', '#67c23a', '#e6a23c', '#f56c6c', '#909399']
      : ['#337ecc', '#529b2e', '#b88230', '#c45656', '#73767a'],
  }
})

function disposeAll() {
  lineChart?.dispose()
  barChart?.dispose()
  pieChart?.dispose()
  lineChart = null
  barChart = null
  pieChart = null
}

function renderCharts() {
  const t = chartTheme.value
  const dates = summary.visitsLast7Days.map((x) => x.date.slice(5))
  const lineVals = summary.visitsLast7Days.map((x) => x.value)

  if (lineRef.value) {
    if (!lineChart) lineChart = echarts.init(lineRef.value)
    lineChart.setOption({
      backgroundColor: 'transparent',
      textStyle: { color: t.text },
      tooltip: {
        trigger: 'axis',
        backgroundColor: t.tooltipBg,
        borderColor: t.tooltipBorder,
        textStyle: { color: t.text },
      },
      grid: { left: '3%', right: '4%', bottom: '3%', top: '12%', containLabel: true },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: dates,
        axisLine: { lineStyle: { color: t.axis } },
        axisLabel: { color: t.textSecondary },
      },
      yAxis: {
        type: 'value',
        axisLine: { show: false },
        axisLabel: { color: t.textSecondary },
        splitLine: { lineStyle: { color: t.split, type: 'dashed' } },
      },
      series: [
        {
          name: '访问量',
          type: 'line',
          smooth: true,
          symbol: 'circle',
          symbolSize: 6,
          data: lineVals,
          lineStyle: { width: 3, color: t.linePrimary },
          areaStyle: {
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: t.areaFrom },
              { offset: 1, color: 'rgba(64,158,255,0)' },
            ]),
          },
        },
      ],
    })
  }

  if (barRef.value) {
    if (!barChart) barChart = echarts.init(barRef.value)
    const hours = Array.from({ length: 24 }, (_, i) => `${i}时`)
    barChart.setOption({
      backgroundColor: 'transparent',
      textStyle: { color: t.text },
      tooltip: {
        trigger: 'axis',
        backgroundColor: t.tooltipBg,
        borderColor: t.tooltipBorder,
        textStyle: { color: t.text },
      },
      grid: { left: '3%', right: '2%', bottom: '3%', top: '10%', containLabel: true },
      xAxis: {
        type: 'category',
        data: hours,
        axisLine: { lineStyle: { color: t.axis } },
        axisLabel: { color: t.textSecondary, interval: 1, rotate: 45 },
      },
      yAxis: {
        type: 'value',
        axisLabel: { color: t.textSecondary },
        splitLine: { lineStyle: { color: t.split, type: 'dashed' } },
      },
      series: [
        {
          name: '访问次数',
          type: 'bar',
          data: summary.hourlyDistribution,
          itemStyle: {
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: t.barColor },
              { offset: 1, color: darkModeBlend(t.barColor, 0.45) },
            ]),
            borderRadius: [4, 4, 0, 0],
          },
          barMaxWidth: 22,
        },
      ],
    })
  }

  if (pieRef.value) {
    if (!pieChart) pieChart = echarts.init(pieRef.value)
    pieChart.setOption({
      backgroundColor: 'transparent',
      textStyle: { color: t.text },
      tooltip: {
        trigger: 'item',
        backgroundColor: t.tooltipBg,
        borderColor: t.tooltipBorder,
        textStyle: { color: t.text },
      },
      legend: {
        bottom: 0,
        textStyle: { color: t.textSecondary },
      },
      series: [
        {
          name: '地区',
          type: 'pie',
          radius: ['38%', '68%'],
          center: ['50%', '46%'],
          avoidLabelOverlap: true,
          itemStyle: { borderRadius: 6, borderColor: 'transparent', borderWidth: 0 },
          label: { color: t.text },
          data: summary.regionPie.map((item, i) => ({
            ...item,
            itemStyle: { color: t.pieColors[i % t.pieColors.length] },
          })),
        },
      ],
    })
  }
}

/** 将十六进制颜色与透明混合简化：dark 模式下压暗柱状渐变底部 */
function darkModeBlend(hex: string, alpha: number) {
  if (!hex.startsWith('#')) return hex
  const r = parseInt(hex.slice(1, 3), 16)
  const g = parseInt(hex.slice(3, 5), 16)
  const b = parseInt(hex.slice(5, 7), 16)
  return `rgba(${r},${g},${b},${alpha})`
}

async function loadSummary() {
  loading.value = true
  loadError.value = false
  try {
    const res = await reqDashboardSummary()
    if (res.code !== 200 || !res.data) throw new Error(res.message || 'empty')
    Object.assign(summary, res.data)
  } catch {
    loadError.value = true
    Object.assign(summary, mockSummary())
  } finally {
    loading.value = false
    await nextTick()
    renderCharts()
  }
}

function resizeCharts() {
  lineChart?.resize()
  barChart?.resize()
  pieChart?.resize()
}

onMounted(async () => {
  await loadSummary()
  window.addEventListener('resize', resizeCharts)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', resizeCharts)
  disposeAll()
})

watch(isDark, async () => {
  await nextTick()
  renderCharts()
})
</script>

<style scoped lang="scss">
.home-page {
  padding: 0;
  max-width: 100%;
}

.welcome-card {
  margin-bottom: 16px;
  border-radius: 8px;
}

.box {
  display: flex;
  align-items: center;

  .avatar {
    width: 100px;
    height: 100px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .bottom {
    margin-left: 20px;
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;

    .title {
      font-size: 28px;
      font-weight: 800;
      margin: 0 0 10px;
      color: var(--el-text-color-primary);
    }

    .subtitle-row {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-top: 4px;
    }

    .subtitle-icon {
      font-size: 20px;
      color: var(--el-color-primary);
      flex-shrink: 0;
    }

    .subtitle {
      margin: 0;
      font-style: italic;
      color: var(--el-color-primary);
    }
  }
}

.stat-row {
  margin-bottom: 8px;
}

.stat-row .el-col {
  margin-bottom: 16px;
}

.stat-card {
  border-radius: 8px;
  height: 100%;
}

.stat-inner {
  display: flex;
  align-items: center;
  gap: 16px;
}

.stat-icon {
  width: 56px;
  height: 56px;
  border-radius: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.stat-icon--primary {
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
}

.stat-icon--success {
  background: var(--el-color-success-light-9);
  color: var(--el-color-success);
}

.stat-icon--warning {
  background: var(--el-color-warning-light-9);
  color: var(--el-color-warning);
}

.stat-label {
  font-size: 13px;
  color: var(--el-text-color-secondary);
  margin-bottom: 4px;
}

.stat-value {
  font-size: 26px;
  font-weight: 700;
  color: var(--el-text-color-primary);
  line-height: 1.2;
}

.chart-row {
  margin-bottom: 16px;
}

.chart-card {
  border-radius: 8px;
  margin-bottom: 16px;
}

.card-head {
  font-weight: 600;
  font-size: 15px;
  color: var(--el-text-color-primary);
}

.chart-host {
  width: 100%;
  height: 300px;
}

.chart-host--pie {
  height: 300px;
}

.mb16 {
  margin-bottom: 16px;
}

@media (max-width: 768px) {
  .box .bottom .title {
    font-size: 22px;
  }

  .chart-host {
    height: 260px;
  }
}
</style>
