<template>
  <div class="screen-panel" v-loading="loading">
    <div class="screen-panel__head">
      <h3 class="screen-panel__title">滚动实时行为日志</h3>
      <span class="live-dot" :class="{ on: live }">实时</span>
    </div>
    <div class="screen-panel__body log-body">
      <el-empty v-if="!loading && !displayLogs.length" description="暂无行为日志" />
      <div v-else ref="viewportRef" class="log-viewport">
        <div
          ref="trackRef"
          class="log-track"
          :class="{ 'log-track--scroll': enableScrollAnim }"
          :style="trackStyle"
        >
          <div
            v-for="(item, idx) in renderList"
            :key="`${item.log_id}-${idx}`"
            class="log-item"
          >
            <div class="log-row-top">
              <span class="log-user">{{ item.display_name || item.username }}</span>
              <span class="log-time">{{ formatTime(item.timestamp) }}</span>
            </div>
            <div class="log-row-mid">
              <span class="log-path" :title="item.request_path">{{ item.menu_name }}</span>
              <span class="risk-tag" :class="`risk-${item.risk_level}`">{{ riskLabel(item.risk_level) }}</span>
            </div>
            <div class="log-row-bottom">
              <span class="log-ip">IP {{ item.ip_segment }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount } from 'vue'
import type { ScreenBehaviorLog, RiskLevel } from '@/api/screen'

const props = defineProps<{
  logs: ScreenBehaviorLog[]
  loading?: boolean
  live?: boolean
}>()

const viewportRef = ref<HTMLElement | null>(null)
const trackRef = ref<HTMLElement | null>(null)
const displayLogs = ref<ScreenBehaviorLog[]>([])
const enableScrollAnim = ref(true)
const trackStyle = ref<Record<string, string>>({})

let burstTimer: ReturnType<typeof setTimeout> | null = null
let updateTimestamps: number[] = []

const renderList = computed(() => {
  if (!enableScrollAnim.value) return displayLogs.value
  return [...displayLogs.value, ...displayLogs.value]
})

function formatTime(ts: string) {
  if (!ts) return '—'
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return String(ts).slice(0, 19)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

function riskLabel(level: RiskLevel) {
  const map: Record<RiskLevel, string> = {
    green: '低',
    yellow: '注意',
    orange: '预警',
    red: '高危',
  }
  return map[level] || level
}

function markBurst() {
  const now = Date.now()
  updateTimestamps = updateTimestamps.filter((t) => now - t < 3000)
  updateTimestamps.push(now)
  if (updateTimestamps.length >= 2) {
    enableScrollAnim.value = false
    if (burstTimer) clearTimeout(burstTimer)
    burstTimer = setTimeout(() => {
      enableScrollAnim.value = true
      updateTimestamps = []
      applyScrollAnim()
    }, 6000)
  }
}

function applyScrollAnim() {
  if (!enableScrollAnim.value || !trackRef.value || displayLogs.value.length < 4) {
    trackStyle.value = {}
    return
  }
  const h = trackRef.value.scrollHeight / 2
  if (h < 40) {
    trackStyle.value = {}
    return
  }
  const duration = Math.max(18, Math.min(40, h / 18))
  trackStyle.value = {
    '--scroll-distance': `-${h}px`,
    '--scroll-duration': `${duration}s`,
  }
}

watch(
  () => props.logs,
  (next) => {
    if (!next?.length) {
      displayLogs.value = []
      return
    }
    const prevIds = new Set(displayLogs.value.map((l) => l.log_id))
    const hasNew = next.some((l) => !prevIds.has(l.log_id))
    if (hasNew && displayLogs.value.length) markBurst()
    displayLogs.value = next.slice(0, 20)
    if (enableScrollAnim.value) {
      requestAnimationFrame(() => applyScrollAnim())
    } else if (viewportRef.value) {
      viewportRef.value.scrollTop = 0
    }
  },
  { deep: true, immediate: true },
)

watch(enableScrollAnim, () => {
  requestAnimationFrame(() => applyScrollAnim())
})

onBeforeUnmount(() => {
  if (burstTimer) clearTimeout(burstTimer)
})
</script>

<script lang="ts">
export default { name: 'BehaviorLogFeed' }
</script>

<style scoped lang="scss">
@import '../styles/panel.scss';

.live-dot {
  font-size: 12px;
  color: #8eb9e8;
  &::before {
    content: '';
    display: inline-block;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    margin-right: 6px;
    background: #5a7a9a;
    vertical-align: middle;
  }
  &.on::before {
    background: #3dd68c;
    box-shadow: 0 0 6px #3dd68c;
  }
}

.log-body {
  overflow: hidden;
}

.log-viewport {
  height: 100%;
  overflow: hidden;
  mask-image: linear-gradient(180deg, transparent, #000 8%, #000 92%, transparent);
}

.log-track {
  display: flex;
  flex-direction: column;
  gap: 8px;
  will-change: transform;
}

.log-track--scroll {
  animation: log-scroll var(--scroll-duration, 24s) linear infinite;
}

@keyframes log-scroll {
  0% { transform: translateY(0); }
  100% { transform: translateY(var(--scroll-distance, -50%)); }
}

.log-item {
  padding: 8px 10px;
  border-radius: 4px;
  background: rgba(10, 36, 72, 0.65);
  border-left: 3px solid rgba(64, 158, 255, 0.45);
  font-size: 12px;
}

.log-row-top {
  display: flex;
  justify-content: space-between;
  margin-bottom: 4px;
}

.log-user {
  font-weight: 600;
  color: #e8f4ff;
}

.log-time {
  color: #8eb9e8;
  font-variant-numeric: tabular-nums;
}

.log-row-mid {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 4px;
}

.log-path {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #b8d4f0;
}

.risk-tag {
  flex-shrink: 0;
  padding: 1px 8px;
  border-radius: 10px;
  font-size: 11px;
  font-weight: 600;
}
.risk-green { background: rgba(61, 214, 140, 0.2); color: #3dd68c; }
.risk-yellow { background: rgba(240, 208, 96, 0.2); color: #f0d060; }
.risk-orange { background: rgba(255, 184, 77, 0.2); color: #ffb84d; }
.risk-red { background: rgba(255, 107, 122, 0.25); color: #ff8a96; }

.log-ip {
  color: #7a9fc4;
  font-size: 11px;
}
</style>
