<template>
  <div class="admin-sec" v-loading="pageLoading">
    <el-alert v-if="error" type="error" :title="error" show-icon class="mb12" />

    <el-table v-if="users.length" :data="users" border stripe>
      <el-table-column prop="username" label="用户名" width="140" />
      <el-table-column prop="name" label="姓名" width="120" />
      <el-table-column prop="id" label="业务用户ID" width="140" />
      <el-table-column label="安全状态" width="140">
        <template #default="{ row }">
          <el-tag v-if="riskMap[String(row.id)]" :type="tagType(riskMap[String(row.id)].risk_level)" size="small">
            {{ riskMap[String(row.id)].risk_level }}
          </el-tag>
          <span v-else class="muted">暂无事件</span>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="160" fixed="right">
        <template #default="{ row }">
          <el-button type="primary" link @click="openUser(row)">安全详情</el-button>
        </template>
      </el-table-column>
    </el-table>

    <el-empty v-if="!pageLoading && !error && !users.length" description="暂无用户数据" />

    <div class="pager" v-if="userTotal > 0">
      <el-pagination
        background
        layout="prev, pager, next, total"
        :total="userTotal"
        v-model:current-page="userPage"
        :page-size="pageSize"
        @current-change="loadUsers"
      />
    </div>

    <el-dialog v-model="dialogVisible" title="用户安全详情" width="760px" destroy-on-close @closed="onDialogClosed">
      <div v-loading="detailLoading">
        <el-alert v-if="detailError" type="error" :title="detailError" class="mb12" />

        <template v-if="activeUser && !detailError">
          <p><b>用户：</b>{{ activeUser.username }}（业务ID: {{ activeUser.id }}）</p>

          <el-card shadow="never" class="mb12">
            <template #header>近 7 天风险评分趋势</template>
            <div v-if="!trend.length" class="muted">暂无风险事件</div>
            <div v-else ref="lineRef" class="line-chart"></div>
          </el-card>

          <el-card shadow="never" class="mb12">
            <template #header>行为画像摘要</template>
            <div v-if="!profileText" class="muted">{{ profileHint }}</div>
            <pre v-else class="pre">{{ profileText }}</pre>
          </el-card>

          <el-card shadow="never" class="mb12">
            <template #header>最近风险事件</template>
            <el-table :data="riskRows" size="small" max-height="240">
              <el-table-column prop="created_at" label="时间" width="165" />
              <el-table-column prop="risk_level" label="等级" width="80" />
              <el-table-column prop="risk_score" label="分" width="70" />
              <el-table-column prop="action_taken" label="处置" min-width="120" />
            </el-table>
          </el-card>

          <el-form label-width="100px">
            <el-form-item label="解除原因">
              <el-input v-model="removeReason" type="textarea" :rows="2" placeholder="管理员操作备注（必填）" />
            </el-form-item>
            <el-form-item>
              <el-button type="danger" :loading="removeLoading" @click="removeDecay">解除衰减</el-button>
            </el-form-item>
          </el-form>
        </template>
      </div>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import * as echarts from 'echarts'
import { reqUserInfo } from '@/api/acl/user'
import {
  reqAdminRiskTrend,
  reqAdminUserRiskLevels,
  reqRiskEvents,
  reqRemoveDecay,
  reqUserSecurityProfile,
} from '@/api/security'

const pageLoading = ref(false)
const error = ref<string | null>(null)
const users = ref<any[]>([])
const userPage = ref(1)
const pageSize = 10
const userTotal = ref(0)
const riskMap = ref<Record<string, { risk_level: string; updated_at?: string }>>({})

const dialogVisible = ref(false)
const detailLoading = ref(false)
const detailError = ref<string | null>(null)
const activeUser = ref<any>(null)
const trend = ref<{ date: string; avg_score: number }[]>([])
const riskRows = ref<any[]>([])
const profileText = ref('')
const profileHint = ref('无画像数据')
const removeReason = ref('')
const removeLoading = ref(false)

const lineRef = ref<HTMLDivElement | null>(null)
let lineChart: echarts.ECharts | null = null

function tagType(lv: string): 'success' | 'warning' | 'danger' | 'info' {
  if (lv === 'green') return 'success'
  if (lv === 'yellow' || lv === 'orange') return 'warning'
  if (lv === 'red') return 'danger'
  return 'info'
}

function disposeLine() {
  lineChart?.dispose()
  lineChart = null
}

function renderLine() {
  if (!lineRef.value || !trend.value.length) return
  disposeLine()
  lineChart = echarts.init(lineRef.value)
  lineChart.setOption({
    tooltip: { trigger: 'axis' },
    xAxis: { type: 'category', data: trend.value.map((x) => x.date) },
    yAxis: { type: 'value', name: '平均分' },
    series: [{ type: 'line', data: trend.value.map((x) => x.avg_score), smooth: true }],
  })
}

async function loadUsers() {
  pageLoading.value = true
  error.value = null
  try {
    const [uRes, rRes] = await Promise.all([
      reqUserInfo(userPage.value, pageSize, ''),
      reqAdminUserRiskLevels(),
    ])
    if (uRes.code !== 200) throw new Error(uRes.message || '用户列表失败')
    if (rRes.code !== 200) throw new Error(rRes.message || '风险状态失败')
    users.value = uRes.data?.records || []
    userTotal.value = uRes.data?.total || 0
    riskMap.value = rRes.data || {}
  } catch (e: any) {
    error.value = e?.message || '加载失败'
    users.value = []
  } finally {
    pageLoading.value = false
  }
}

async function openUser(row: any) {
  activeUser.value = row
  dialogVisible.value = true
  detailLoading.value = true
  detailError.value = null
  trend.value = []
  riskRows.value = []
  profileText.value = ''
  profileHint.value = '加载中…'
  removeReason.value = ''
  const uid = row.id
  try {
    const [tRes, evRes, pfRes] = await Promise.all([
      reqAdminRiskTrend(uid),
      reqRiskEvents({ user_id: uid, page: 1, pageSize: 30 }),
      reqUserSecurityProfile({ user_id: uid }),
    ])
    if (tRes.code !== 200) throw new Error(tRes.message || '趋势加载失败')
    if (evRes.code !== 200) throw new Error(evRes.message || '事件加载失败')
    if (pfRes.code !== 200) throw new Error(pfRes.message || '画像加载失败')
    trend.value = tRes.data?.series || []
    riskRows.value = evRes.data?.records || []
    if (pfRes.data?.profile) {
      profileText.value = JSON.stringify(pfRes.data.profile, null, 2)
      profileHint.value = ''
    } else {
      profileText.value = ''
      profileHint.value = pfRes.data?.message || '无画像数据'
    }
    await nextTick()
    renderLine()
  } catch (e: any) {
    detailError.value = e?.message || '加载详情失败'
  } finally {
    detailLoading.value = false
  }
}

async function removeDecay() {
  if (!activeUser.value) return
  const reason = removeReason.value.trim()
  if (!reason) {
    ElMessage.warning('请填写解除原因')
    return
  }
  removeLoading.value = true
  try {
    const res = await reqRemoveDecay({ target_user_id: Number(activeUser.value.id), reason })
    if (res.code !== 200) throw new Error(res.message || '操作失败')
    ElMessage.success('已解除该用户的内存衰减状态')
    dialogVisible.value = false
    await loadUsers()
  } catch (e: any) {
    ElMessage.error(e?.message || '操作失败')
  } finally {
    removeLoading.value = false
  }
}

function onDialogClosed() {
  disposeLine()
  activeUser.value = null
}

watch(
  () => trend.value,
  async () => {
    await nextTick()
    renderLine()
  },
)

onMounted(loadUsers)
onBeforeUnmount(() => disposeLine())
</script>

<style scoped>
.admin-sec {
  padding: 8px;
}
.mb12 {
  margin-bottom: 12px;
}
.pager {
  margin-top: 16px;
  display: flex;
  justify-content: flex-end;
}
.muted {
  color: #909399;
}
.pre {
  white-space: pre-wrap;
  font-size: 12px;
  background: #f6f8fa;
  padding: 8px;
  border-radius: 4px;
}
.line-chart {
  height: 240px;
}
</style>
