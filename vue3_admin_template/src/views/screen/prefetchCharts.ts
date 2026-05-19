/**
 * 与 index.vue 中图表异步组件相同的动态 import，提前并行拉取 chunk。
 */
let prefetchPromise: Promise<unknown[]> | null = null

export function prefetchScreenChartChunks(): Promise<unknown[]> {
  if (prefetchPromise) return prefetchPromise
  prefetchPromise = Promise.all([
    import('./components/RiskTrendChart.vue'),
    import('./components/DepartmentRiskChart.vue'),
    import('./components/HourlyOpsChart.vue'),
  ])
  return prefetchPromise
}
