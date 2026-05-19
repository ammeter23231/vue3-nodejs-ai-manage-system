<template>
  <div class="screen-panel" v-loading="loading">
    <div class="screen-panel__head">
      <h3 class="screen-panel__title">各部门风险分布</h3>
      <span class="sub-hint">按角色统计</span>
    </div>
    <div class="screen-panel__body">
      <div ref="chartRef" class="screen-panel__chart"></div>
    </div>
  </div>
</template>

<script setup lang="ts">
import * as echarts from 'echarts'
import { ref, watch, onMounted, onBeforeUnmount, nextTick, inject } from 'vue'
import { REPORT_SCREEN_CHART_READY_KEY } from '../chartReadiness'
import type { ScreenDepartmentRisk } from '@/api/screen'
import { useScreenTheme } from '../composables/useScreenTheme'

const props = defineProps<{
  data: ScreenDepartmentRisk[]
  loading?: boolean
}>()

const { theme, isDark } = useScreenTheme()
const reportReady = inject(REPORT_SCREEN_CHART_READY_KEY, null)
const chartRef = ref<HTMLDivElement | null>(null)
let chart: echarts.ECharts | null = null
let reported = false

function render() {
  if (!chartRef.value) return
  if (!chart) chart = echarts.init(chartRef.value)
  const t = theme.value
  const names = props.data.map((x) => x.department_name)
  chart.setOption({
    backgroundColor: 'transparent',
    textStyle: { color: t.text },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      backgroundColor: t.tooltipBg,
      borderColor: t.tooltipBorder,
      textStyle: { color: t.text },
    },
    legend: {
      top: 0,
      textStyle: { color: t.textSecondary },
    },
    grid: { left: '3%', right: '4%', bottom: '3%', top: '16%', containLabel: true },
    xAxis: {
      type: 'category',
      data: names,
      axisLabel: { color: t.textSecondary, rotate: names.length > 6 ? 28 : 0 },
      axisLine: { lineStyle: { color: t.axis } },
    },
    yAxis: {
      type: 'value',
      name: '操作次数',
      nameTextStyle: { color: t.textSecondary },
      axisLabel: { color: t.textSecondary },
      splitLine: { lineStyle: { color: t.split, type: 'dashed' } },
    },
    series: [
      {
        name: '正常操作',
        type: 'bar',
        barGap: 0,
        itemStyle: { color: t.success, borderRadius: [4, 4, 0, 0] },
        data: props.data.map((x) => x.normal_ops),
      },
      {
        name: '风险操作',
        type: 'bar',
        itemStyle: { color: t.orange, borderRadius: [4, 4, 0, 0] },
        data: props.data.map((x) => x.risk_ops),
      },
    ],
  }, true)
  if (!reported) {
    reported = true
    reportReady?.()
  }
}

function onResize() { chart?.resize() }

onMounted(async () => {
  await nextTick()
  render()
  window.addEventListener('resize', onResize)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', onResize)
  chart?.dispose()
  chart = null
})

watch([() => props.data, theme, isDark], async () => {
  await nextTick()
  render()
}, { deep: true })
</script>

<style scoped lang="scss">
@import '../styles/panel.scss';
.sub-hint { font-size: 12px; color: #8eb9e8; }
</style>
