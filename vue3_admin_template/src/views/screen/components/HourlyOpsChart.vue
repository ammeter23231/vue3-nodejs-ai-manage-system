<template>
  <div class="screen-panel" v-loading="loading">
    <div class="screen-panel__head">
      <h3 class="screen-panel__title">24 小时操作量分布</h3>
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
import type { ScreenHourlyDistribution } from '@/api/screen'
import { useScreenTheme } from '../composables/useScreenTheme'

const props = defineProps<{
  data: ScreenHourlyDistribution | null
  loading?: boolean
}>()

const { theme, isDark } = useScreenTheme()
const reportReady = inject(REPORT_SCREEN_CHART_READY_KEY, null)
const chartRef = ref<HTMLDivElement | null>(null)
let chart: echarts.ECharts | null = null
let reported = false

function render() {
  if (!chartRef.value || !props.data) return
  if (!chart) chart = echarts.init(chartRef.value)
  const t = theme.value
  const d = props.data
  const labels = (d.hours ?? []).map((h) => `${h}时`)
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
    },
    grid: { left: '3%', right: '6%', bottom: '3%', top: '18%', containLabel: true },
    xAxis: {
      type: 'category',
      data: labels,
      axisLine: { lineStyle: { color: t.axis } },
      axisLabel: { color: t.textSecondary, interval: 1 },
    },
    yAxis: [
      {
        type: 'value',
        name: '操作次数',
        position: 'left',
        nameTextStyle: { color: t.textSecondary },
        axisLabel: { color: t.textSecondary },
        splitLine: { lineStyle: { color: t.split, type: 'dashed' } },
      },
      {
        type: 'value',
        name: '平均风险分',
        position: 'right',
        nameTextStyle: { color: t.textSecondary },
        axisLabel: { color: t.textSecondary },
        splitLine: { show: false },
      },
    ],
    series: [
      {
        name: '操作次数',
        type: 'bar',
        yAxisIndex: 0,
        barMaxWidth: 18,
        itemStyle: { color: t.primary, borderRadius: [3, 3, 0, 0] },
        data: d.op_counts ?? [],
      },
      {
        name: '平均风险分',
        type: 'line',
        smooth: true,
        yAxisIndex: 1,
        symbol: 'circle',
        symbolSize: 5,
        lineStyle: { width: 2, color: t.orange },
        itemStyle: { color: t.orange },
        data: d.avg_risk_scores ?? [],
      },
    ],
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
