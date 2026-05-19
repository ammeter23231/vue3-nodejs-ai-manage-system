<template>
  <div class="screen-panel" v-loading="loading">
    <div class="screen-panel__head">
      <h3 class="screen-panel__title">七日风险趋势</h3>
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
import type { ScreenRiskTrend } from '@/api/screen'
import { useScreenTheme } from '../composables/useScreenTheme'

const props = defineProps<{
  data: ScreenRiskTrend | null
  loading?: boolean
}>()

const { theme, isDark } = useScreenTheme()
const reportReady = inject(REPORT_SCREEN_CHART_READY_KEY, null)
const chartRef = ref<HTMLDivElement | null>(null)
let chart: echarts.ECharts | null = null
let reported = false

const LEVELS = [
  { key: 'green', name: '低风险', colorKey: 'green' as const },
  { key: 'yellow', name: '注意', colorKey: 'yellow' as const },
  { key: 'orange', name: '预警', colorKey: 'orange' as const },
  { key: 'red', name: '高危', colorKey: 'red' as const },
]

function render() {
  if (!chartRef.value || !props.data) return
  if (!chart) chart = echarts.init(chartRef.value)
  const t = theme.value
  const d = props.data
  chart.setOption({
    backgroundColor: 'transparent',
    textStyle: { color: t.text },
    tooltip: {
      trigger: 'axis',
      backgroundColor: t.tooltipBg,
      borderColor: t.tooltipBorder,
      textStyle: { color: t.text },
    },
    legend: {
      top: 0,
      textStyle: { color: t.textSecondary },
      data: LEVELS.map((x) => x.name),
    },
    grid: { left: '3%', right: '4%', bottom: '3%', top: '18%', containLabel: true },
    xAxis: {
      type: 'category',
      boundaryGap: false,
      data: d.labels?.length ? d.labels : d.dates,
      axisLine: { lineStyle: { color: t.axis } },
      axisLabel: { color: t.textSecondary },
    },
    yAxis: {
      type: 'value',
      name: '事件次数',
      nameTextStyle: { color: t.textSecondary },
      axisLabel: { color: t.textSecondary },
      splitLine: { lineStyle: { color: t.split, type: 'dashed' } },
    },
    series: LEVELS.map((lv) => ({
      name: lv.name,
      type: 'line',
      smooth: true,
      symbol: 'circle',
      symbolSize: 6,
      lineStyle: { width: 2 },
      itemStyle: { color: t[lv.colorKey] },
      data: d.series?.[lv.key as keyof typeof d.series] ?? [],
    })),
  }, true)
  if (!reported && props.data) {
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
</style>
