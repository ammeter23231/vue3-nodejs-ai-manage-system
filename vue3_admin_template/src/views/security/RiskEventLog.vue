<template>
  <div class="risk-log" v-loading="loading">
    <el-alert v-if="error" type="error" :title="error" show-icon class="mb12" />

    <el-form :inline="true" class="mb12">
      <el-form-item label="风险等级">
        <el-select v-model="filters.risk_level" clearable placeholder="全部" style="width: 140px">
          <el-option label="绿" value="green" />
          <el-option label="黄" value="yellow" />
          <el-option label="橙" value="orange" />
          <el-option label="红" value="red" />
        </el-select>
      </el-form-item>
      <el-form-item label="时间范围">
        <el-date-picker
          v-model="dateRange"
          type="datetimerange"
          range-separator="至"
          start-placeholder="开始"
          end-placeholder="结束"
          value-format="YYYY-MM-DD HH:mm:ss"
        />
      </el-form-item>
      <el-form-item>
        <el-button type="primary" @click="onSearch">查询</el-button>
      </el-form-item>
    </el-form>

    <el-empty v-if="!loading && !error && !tableData.length" description="暂无风险事件" />

    <el-table v-if="tableData.length" :data="tableData" border stripe>
      <el-table-column prop="created_at" label="时间" width="170" />
      <el-table-column label="等级" width="100">
        <template #default="{ row }">
          <el-tag :type="tagType(row.risk_level)" size="small">{{ row.risk_level }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="risk_score" label="评分" width="90" />
      <el-table-column prop="trigger_summary" label="触发摘要" min-width="200" show-overflow-tooltip />
      <el-table-column prop="action_taken" label="处置" width="140" show-overflow-tooltip />
      <el-table-column label="操作" width="100" fixed="right">
        <template #default="{ row }">
          <el-button type="primary" link @click="openDetail(row)">详情</el-button>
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

    <el-drawer v-model="drawerVisible" title="风险事件详情" size="40%">
      <template v-if="current">
        <p><b>时间：</b>{{ current.created_at }}</p>
        <p><b>等级：</b>{{ current.risk_level }} / <b>评分：</b>{{ current.risk_score }}</p>
        <p><b>处置：</b>{{ current.action_taken }}</p>
        <p><b>LLM 验证：</b>{{ current.is_llm_verified ? '是' : '否' }}</p>
        <p><b>LLM 结论：</b>{{ current.llm_verdict || '—' }}</p>
        <p><b>触发原因 JSON：</b></p>
        <el-input type="textarea" :rows="12" readonly :model-value="prettyJson(current.trigger_reason)" />
      </template>
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { reqRiskEvents, type RiskEventRow } from '@/api/security'

const loading = ref(false)
const error = ref<string | null>(null)
const tableData = ref<RiskEventRow[]>([])
const total = ref(0)
const page = ref(1)
const pageSize = ref(10)
const filters = ref<{ risk_level: string }>({ risk_level: '' })
const dateRange = ref<[string, string] | ''>('')

const drawerVisible = ref(false)
const current = ref<RiskEventRow | null>(null)

function tagType(lv: string): 'success' | 'warning' | 'danger' | 'info' {
  if (lv === 'green') return 'success'
  if (lv === 'yellow') return 'warning'
  if (lv === 'orange') return 'warning'
  if (lv === 'red') return 'danger'
  return 'info'
}

function prettyJson(v: unknown) {
  try {
    return JSON.stringify(v, null, 2)
  } catch {
    return String(v)
  }
}

async function load() {
  loading.value = true
  error.value = null
  try {
    const params: Record<string, unknown> = {
      page: page.value,
      pageSize: pageSize.value,
    }
    if (filters.value.risk_level) params.risk_level = filters.value.risk_level
    if (dateRange.value && dateRange.value.length === 2) {
      params.start_time = dateRange.value[0]
      params.end_time = dateRange.value[1]
    }
    const res = await reqRiskEvents(params as any)
    if (res.code !== 200) throw new Error(res.message || '加载失败')
    tableData.value = res.data?.records || []
    total.value = res.data?.total || 0
  } catch (e: any) {
    error.value = e?.message || '加载失败'
    tableData.value = []
    total.value = 0
  } finally {
    loading.value = false
  }
}

function onSearch() {
  page.value = 1
  load()
}

function openDetail(row: RiskEventRow) {
  current.value = row
  drawerVisible.value = true
}

onMounted(load)
</script>

<style scoped>
.risk-log {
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
