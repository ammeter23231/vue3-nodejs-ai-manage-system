<template>
  <div class="sec-settings" v-loading="loading">
    <el-alert v-if="error" type="error" :title="error" show-icon class="mb12" />

    <el-card shadow="never">
      <template #header>AI 行为监测</template>
      <div class="row">
        <span>启用 AI 行为监测</span>
        <el-switch v-model="form.ai_monitoring_enabled" :disabled="loading" />
      </div>
    </el-card>

    <el-card shadow="never" class="mt12">
      <template #header>安全提醒强度</template>
      <el-select v-model="form.alert_level" style="width: 280px" :disabled="loading">
        <el-option label="仅记录" value="record_only" />
        <el-option label="高风险自动锁定" value="high_risk_lock" />
        <el-option label="全部通知" value="all_notify" />
      </el-select>
    </el-card>

    <div class="mt12">
      <el-button type="primary" :loading="saving" @click="onSave">保存设置</el-button>
    </div>

    <el-card shadow="never" class="mt16">
      <template #header>权限衰减状态</template>
      <el-alert
        v-if="decay.is_decayed"
        type="error"
        show-icon
        :closable="false"
        title="当前处于权限衰减中"
        :description="`剩余约 ${decay.remaining_minutes} 分钟，已拦截敏感按钮约 ${decay.blocked_menu_count} 个。`"
      />
      <el-alert v-else type="success" show-icon :closable="false" title="未处于权限衰减" />
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { storeToRefs } from 'pinia'
import { ElMessage } from 'element-plus'
import { useSecurityStore } from '@/store/security'
import type { SecuritySettings } from '@/api/security'

const securityStore = useSecurityStore()
const { decay } = storeToRefs(securityStore)
const loading = ref(false)
const saving = ref(false)
const error = ref<string | null>(null)

const form = reactive<SecuritySettings>({
  ai_monitoring_enabled: true,
  alert_level: 'high_risk_lock',
})

async function init() {
  loading.value = true
  error.value = null
  try {
    await securityStore.fetchSettings()
    await securityStore.fetchDecayStatus()
    form.ai_monitoring_enabled = securityStore.settings.ai_monitoring_enabled
    form.alert_level = securityStore.settings.alert_level
  } catch (e: any) {
    error.value = e?.message || '加载失败'
  } finally {
    loading.value = false
  }
}

async function onSave() {
  saving.value = true
  error.value = null
  const ok = await securityStore.updateSettings({ ...form })
  saving.value = false
  if (ok) ElMessage.success('已保存')
  else error.value = securityStore.settingsError || '保存失败'
}

onMounted(init)
</script>

<style scoped>
.sec-settings {
  padding: 8px;
  max-width: 640px;
}
.mb12 {
  margin-bottom: 12px;
}
.mt12 {
  margin-top: 12px;
}
.mt16 {
  margin-top: 16px;
}
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
</style>
