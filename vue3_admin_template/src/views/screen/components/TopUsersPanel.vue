<template>
  <div class="screen-panel" v-loading="loading">
    <div class="screen-panel__head">
      <h3 class="screen-panel__title">操作 Top5 用户</h3>
      <span class="sub-hint">近 7 天</span>
    </div>
    <div class="screen-panel__body">
      <el-empty v-if="!loading && !users.length" description="暂无数据" />
      <div v-else class="user-list">
        <div v-for="(u, i) in users" :key="u.username" class="user-card">
          <div class="rank-badge">{{ i + 1 }}</div>
          <div class="user-meta">
            <div class="user-name">{{ u.display_name || u.username }}</div>
            <div class="user-stats">
              <span>操作 <b>{{ u.op_count }}</b> 次</span>
              <span class="sep">|</span>
              <span>均分 <b :class="scoreClass(u.avg_risk_score)">{{ u.avg_risk_score }}</b></span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { ScreenTopUser } from '@/api/screen'

defineProps<{
  users: ScreenTopUser[]
  loading?: boolean
}>()

function scoreClass(score: number) {
  if (score >= 50) return 'score-high'
  if (score >= 30) return 'score-mid'
  return 'score-low'
}
</script>

<script lang="ts">
export default { name: 'TopUsersPanel' }
</script>

<style scoped lang="scss">
@import '../styles/panel.scss';
.sub-hint { font-size: 12px; color: #8eb9e8; }
.user-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  height: 100%;
  justify-content: space-between;
}
.user-card {
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 12px;
  border-radius: 6px;
  background: rgba(12, 40, 78, 0.55);
  border: 1px solid rgba(64, 158, 255, 0.2);
}
.rank-badge {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
  font-size: 13px;
  color: #fff;
  background: #3aa0ff;
}
.user-card:nth-child(1) .rank-badge { background: #e6a23c; }
.user-card:nth-child(2) .rank-badge { background: #7a8fa8; }
.user-card:nth-child(3) .rank-badge { background: #cd7f32; }
.user-name { font-weight: 600; font-size: 14px; margin-bottom: 4px; color: #e8f4ff; }
.user-stats { font-size: 12px; color: #8eb9e8; }
.user-stats b { color: #e8f4ff; }
.sep { margin: 0 8px; opacity: 0.5; }
.score-high { color: #ff8a96 !important; }
.score-mid { color: #ffb84d !important; }
.score-low { color: #3dd68c !important; }
</style>
