import { defineStore } from 'pinia'
import {
  reqDecayStatus,
  reqPutSecuritySettings,
  reqSecuritySettings,
  reqUserSecurityProfile,
  type DecayStatus,
  type SecuritySettings,
} from '@/api/security'

export interface RiskStats {
  total: number
  by_level: Record<string, number>
  last_event_at: string | null
  last_risk_level: string | null
}

const defaultSettings: SecuritySettings = {
  ai_monitoring_enabled: true,
  alert_level: 'high_risk_lock',
}

export const useSecurityStore = defineStore('Security', {
  state: () => ({
    overviewLoading: false,
    overviewError: '' as string | null,
    profile: null as Record<string, unknown> | null,
    profileMessage: null as string | null,
    riskStats: null as RiskStats | null,

    decayLoading: false,
    decayError: '' as string | null,
    decay: {
      is_decayed: false,
      risk_level: null,
      remaining_minutes: 0,
      decay_reason: null,
      blocked_menu_count: 0,
    } as DecayStatus,

    settingsLoading: false,
    settingsError: '' as string | null,
    settings: { ...defaultSettings } as SecuritySettings,
  }),
  actions: {
    async fetchSecurityOverview() {
      this.overviewLoading = true
      this.overviewError = null
      try {
        const res = await reqUserSecurityProfile({ include_risk_stats: '1' })
        if (res.code !== 200) throw new Error(res.message || '加载失败')
        this.profile = (res.data?.profile as Record<string, unknown>) || null
        this.profileMessage = res.data?.message || null
        this.riskStats = (res.data?.risk_stats as RiskStats) || null
      } catch (e: any) {
        this.overviewError = e?.message || '加载失败'
        this.profile = null
        this.riskStats = null
      } finally {
        this.overviewLoading = false
      }
    },

    async fetchDecayStatus() {
      this.decayLoading = true
      this.decayError = null
      try {
        const res = await reqDecayStatus()
        if (res.code !== 200) throw new Error(res.message || '加载失败')
        this.decay = res.data as DecayStatus
      } catch (e: any) {
        this.decayError = e?.message || '加载失败'
        this.decay = {
          is_decayed: false,
          risk_level: null,
          remaining_minutes: 0,
          decay_reason: null,
          blocked_menu_count: 0,
        }
      } finally {
        this.decayLoading = false
      }
    },

    async fetchSettings() {
      this.settingsLoading = true
      this.settingsError = null
      try {
        const res = await reqSecuritySettings()
        if (res.code !== 200) throw new Error(res.message || '加载失败')
        this.settings = { ...defaultSettings, ...res.data } as SecuritySettings
      } catch (e: any) {
        this.settingsError = e?.message || '加载失败'
      } finally {
        this.settingsLoading = false
      }
    },

    async updateSettings(payload: Partial<SecuritySettings>) {
      this.settingsLoading = true
      this.settingsError = null
      try {
        const res = await reqPutSecuritySettings(payload)
        if (res.code !== 200) throw new Error(res.message || '保存失败')
        this.settings = { ...this.settings, ...res.data } as SecuritySettings
        return true
      } catch (e: any) {
        this.settingsError = e?.message || '保存失败'
        return false
      } finally {
        this.settingsLoading = false
      }
    },
  },
})
