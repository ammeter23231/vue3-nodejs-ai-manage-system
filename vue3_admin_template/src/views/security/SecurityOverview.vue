<template>
  <div class="sec-overview" v-loading="loading">
    <el-alert
      v-if="decay.is_decayed && !decayLoading"
      type="error"
      show-icon
      :closable="false"
      class="mb16"
    >
      <template #title>权限已衰减</template>
      <div>
        当前账号处于高风险权限衰减期，约 {{ decay.remaining_minutes }} 分钟后自动恢复；被拦截的敏感按钮约
        {{ decay.blocked_menu_count }} 个。原因摘要：{{ decayReasonText }}
      </div>
      <div class="mt8">
        <el-button type="primary" link @click="applyHelp">申请管理员解除</el-button>
      </div>
    </el-alert>

    <el-alert v-if="error" type="error" :title="error" show-icon class="mb16" />

    <template v-if="!loading && !error">
      <el-row :gutter="16" class="mb16">
        <el-col :span="6">
          <el-card shadow="hover">
            <div class="card-title">当前安全等级</div>
            <el-tag :type="levelTag(currentLevel)" effect="dark" size="large">{{ levelLabel(currentLevel) }}</el-tag>
          </el-card>
        </el-col>
        <el-col :span="6">
          <el-card shadow="hover">
            <div class="card-title">累计风险次数</div>
            <div class="card-num">{{ riskTotal }}</div>
          </el-card>
        </el-col>
        <el-col :span="6">
          <el-card shadow="hover">
            <div class="card-title">最近风险事件</div>
            <div class="card-sub">{{ lastEventText }}</div>
          </el-card>
        </el-col>
        <el-col :span="6">
          <el-card shadow="hover">
            <div class="card-title">AI 监测</div>
            <el-tag :type="aiOn ? 'success' : 'info'">{{ aiOn ? '开启' : '关闭' }}</el-tag>
          </el-card>
        </el-col>
      </el-row>

      <el-row :gutter="16" class="mb16">
        <el-col :span="10">
          <el-card shadow="never">
            <template #header>风险等级分布</template>
            <div v-if="!hasRiskPie" class="empty-tip">暂无风险事件数据</div>
            <div v-else ref="pieRef" class="chart-box"></div>
          </el-card>
        </el-col>
        <el-col :span="14">
          <el-card shadow="never">
            <template #header>常用登录时段（画像）</template>
            <div v-if="!hasHourBar" class="empty-tip">{{ emptyProfileHint }}</div>
            <div v-else ref="barRef" class="chart-box"></div>
          </el-card>
        </el-col>
      </el-row>

      <el-card shadow="never">
        <template #header>常用 IP 段</template>
        <div v-if="!ipSegments.length" class="empty-tip">{{ emptyProfileHint }}</div>
        <el-tag v-for="(s, i) in ipSegments" :key="i" class="mr8 mb8" type="info">{{ s }}</el-tag>
      </el-card>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import * as echarts from 'echarts'
import { useSecurityStore } from '@/store/security'
import { reqSecuritySettings } from '@/api/security'

const securityStore = useSecurityStore()
const loading = ref(false)
const error = ref<string | null>(null)
const decayLoading = ref(false)

const pieRef = ref<HTMLDivElement | null>(null)
const barRef = ref<HTMLDivElement | null>(null)
let pieChart: echarts.ECharts | null = null
let barChart: echarts.ECharts | null = null

const decay = computed(() => securityStore.decay)
const riskStats = computed(() => securityStore.riskStats)
const profile = computed(() => securityStore.profile)

const currentLevel = computed(() => {
  if (decay.value.is_decayed && decay.value.risk_level) return decay.value.risk_level
  return riskStats.value?.last_risk_level || 'green'
})

const riskTotal = computed(() => riskStats.value?.total ?? 0)
const lastEventText = computed(() => riskStats.value?.last_event_at || '—')

const aiOn = ref(true)
const emptyProfileHint = computed(() => securityStore.profileMessage || '暂无画像数据')

const ipSegments = computed(() => {
  const raw = profile.value?.common_ip_segments
  if (!raw) return []
  return Array.isArray(raw) ? raw.map((x) => String(x)) : []
})

const hasRiskPie = computed(() => {
  const b = riskStats.value?.by_level
  if (!b) return false
  return Object.values(b).some((n) => Number(n) > 0)
})

const hasHourBar = computed(() => {
  const h = profile.value?.login_hour_distribution
  return Array.isArray(h) && h.length > 0
})

const decayReasonText = computed(() => {
  const r = decay.value.decay_reason
  if (!r) return '（无详细说明）'
  if (typeof r === 'object' && r !== null && 'summary' in r) return String((r as any).summary)
  try {
    return JSON.stringify(r).slice(0, 200)
  } catch {
    return '—'
  }
})

function levelLabel(lv: string) {
  const m: Record<string, string> = {
    green: '低风险（绿）',
    yellow: '注意（黄）',
    orange: '预警（橙）',
    red: '高危（红）',
  }
  return m[lv] || lv
}

function levelTag(lv: string): 'success' | 'warning' | 'danger' | 'info' {
  if (lv === 'green') return 'success'
  if (lv === 'yellow') return 'warning'
  if (lv === 'orange') return 'warning'
  if (lv === 'red') return 'danger'
  return 'info'
}

function disposeCharts() {
  pieChart?.dispose()
  barChart?.dispose()
  pieChart = null
  barChart = null
}

function renderPie() {
  if (!pieRef.value || !hasRiskPie.value) return
  const b = riskStats.value?.by_level || {}
  pieChart?.dispose()
  pieChart = echarts.init(pieRef.value)
  pieChart.setOption({
    tooltip: { trigger: 'item' },
    series: [
      {
        type: 'pie',
        radius: '70%',
        data: [
          { name: '绿', value: Number(b.green) || 0, itemStyle: { color: '#67c23a' } },
          { name: '黄', value: Number(b.yellow) || 0, itemStyle: { color: '#e6a23c' } },
          { name: '橙', value: Number(b.orange) || 0, itemStyle: { color: '#f56c6c' } },
          { name: '红', value: Number(b.red) || 0, itemStyle: { color: '#f5222d' } },
        ],
      },
    ],
  })
}

function renderBar() {
  if (!barRef.value || !hasHourBar.value) return
  const h = (profile.value?.login_hour_distribution as number[]) || []
  const hours = Array.from({ length: 24 }, (_, i) => `${i}点`)
  barChart?.dispose()
  barChart = echarts.init(barRef.value)
  barChart.setOption({
    tooltip: { trigger: 'axis' },
    xAxis: { type: 'category', data: hours },
    yAxis: { type: 'value', name: '相对频次' },
    series: [{ type: 'bar', data: h.map((v) => Number(v) || 0), itemStyle: { color: '#409eff' } }],
  })
}

async function load() {
  loading.value = true
  error.value = null
  try {
    await securityStore.fetchSecurityOverview()
    decayLoading.value = true
    await securityStore.fetchDecayStatus()
    const st = await reqSecuritySettings()
    if (st.code === 200 && st.data) {
      aiOn.value = Boolean(st.data.ai_monitoring_enabled)
    }
  } catch (e: any) {
    error.value = e?.message || '加载失败'
  } finally {
    loading.value = false
    decayLoading.value = false
    await nextTick()
    renderPie()
    renderBar()
  }
}

function applyHelp() {
  ElMessage.info('请联系系统超级管理员，在「管理员安全监控」中为您解除权限衰减。')
}

watch([hasRiskPie, hasHourBar, () => riskStats.value, () => profile.value], async () => {
  await nextTick()
  renderPie()
  renderBar()
})

onMounted(() => {
  load()
  window.addEventListener('resize', resizeCharts)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', resizeCharts)
  disposeCharts()
})

function resizeCharts() {
  pieChart?.resize()
  barChart?.resize()
}
</script>

<style scoped>
.sec-overview {
  padding: 8px;
}
.mb16 {
  margin-bottom: 16px;
}
.mt8 {
  margin-top: 8px;
}
.mr8 {
  margin-right: 8px;
}
.mb8 {
  margin-bottom: 8px;
}
.card-title {
  font-size: 13px;
  color: #909399;
  margin-bottom: 8px;
}
.card-num {
  font-size: 26px;
  font-weight: 600;
}
.card-sub {
  font-size: 14px;
}
.chart-box {
  height: 260px;
}
.empty-tip {
  color: #909399;
  padding: 24px 0;
  text-align: center;
}
</style>
