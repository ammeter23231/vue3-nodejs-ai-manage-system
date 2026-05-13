<template>
  <div class="login-his" v-loading="loading">
    <el-alert v-if="error" type="error" :title="error" show-icon class="mb12" />
    <el-alert v-if="infoMsg" type="info" :title="infoMsg" show-icon class="mb12" closable />

    <el-row :gutter="16" class="mb12">
      <el-col :span="8">
        <el-card shadow="hover">总登录次数：{{ stats.total_logins }}</el-card>
      </el-col>
      <el-col :span="8">
        <el-card shadow="hover">异常登录次数：{{ stats.abnormal_count }}</el-card>
      </el-col>
      <el-col :span="8">
        <el-card shadow="hover">最近登录 IP：{{ stats.last_ip || '—' }}</el-card>
      </el-col>
    </el-row>

    <el-empty v-if="!loading && !error && !rows.length" description="暂无登录记录" />

    <el-table v-if="rows.length" :data="rows" border stripe :row-class-name="rowClass">
      <el-table-column prop="login_time" label="登录时间" width="170" />
      <el-table-column prop="ip_address" label="IP" width="140" />
      <el-table-column prop="device_label" label="设备" min-width="120" />
      <el-table-column label="异常" width="90">
        <template #default="{ row }">
          <el-tag :type="row.is_abnormal ? 'danger' : 'success'" size="small">{{
            row.is_abnormal ? '异常' : '正常'
          }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="200" fixed="right">
        <template #default="{ row }">
          <el-button type="danger" link @click="markRow(row, 'abnormal')">标记为异常</el-button>
          <el-button type="success" link @click="markRow(row, 'safe')">确认安全</el-button>
        </template>
      </el-table-column>
    </el-table>

    <div class="pager" v-if="total > 0">
      <el-pagination
        background
        layout="prev, pager, next, sizes, total"
        :total="total"
        v-model:page-size="pageSize"
        v-model:current-page="page"
        :page-sizes="[10, 20, 50]"
        @current-change="load"
        @size-change="load"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { reqLoginHistory, reqMarkLoginLog } from '@/api/security'

interface Row {
  log_id: number
  login_time: string
  ip_address: string
  user_agent: string
  device_label: string
  is_abnormal: number
}

const loading = ref(false)
const error = ref<string | null>(null)
const infoMsg = ref('')
const rows = ref<Row[]>([])
const total = ref(0)
const page = ref(1)
const pageSize = ref(20)
const stats = ref({ total_logins: 0, abnormal_count: 0, last_ip: '' })

function rowClass({ row }: { row: Row }) {
  return row.is_abnormal ? 'row-abnormal' : ''
}

async function load() {
  loading.value = true
  error.value = null
  infoMsg.value = ''
  try {
    const res = await reqLoginHistory({ page: page.value, pageSize: pageSize.value })
    if (res.code !== 200) throw new Error(res.message || '加载失败')
    if (res.data?.message) infoMsg.value = res.data.message
    rows.value = res.data?.records || []
    total.value = res.data?.total || 0
    stats.value = res.data?.stats || { total_logins: 0, abnormal_count: 0, last_ip: '' }
  } catch (e: any) {
    error.value = e?.message || '加载失败'
    rows.value = []
    total.value = 0
  } finally {
    loading.value = false
  }
}

async function markRow(row: Row, mark: 'abnormal' | 'safe') {
  try {
    const res = await reqMarkLoginLog(row.log_id, mark)
    if (res.code !== 200) throw new Error(res.message || '操作失败')
    row.is_abnormal = res.data?.is_abnormal ?? (mark === 'abnormal' ? 1 : 0)
    ElMessage.success('已更新')
    await load()
  } catch (e: any) {
    ElMessage.error(e?.message || '操作失败')
  }
}

onMounted(load)
</script>

<style scoped>
.login-his {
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
</style>

<style>
.login-his .row-abnormal > td {
  background: #fff1f0 !important;
}
</style>
