import request from '@/utils/request'

export type RiskLevel = 'green' | 'yellow' | 'orange' | 'red'

export interface RiskEventRow {
  event_id: number
  risk_score: number
  risk_level: RiskLevel
  trigger_reason: Record<string, unknown> | null
  trigger_summary?: string
  action_taken: string
  is_llm_verified: boolean
  llm_verdict: string | null
  created_at: string
}

export interface DecayStatus {
  is_decayed: boolean
  risk_level: RiskLevel | null
  remaining_minutes: number
  decay_reason: Record<string, unknown> | null
  blocked_menu_count: number
}

export interface SecuritySettings {
  ai_monitoring_enabled: boolean
  alert_level: 'record_only' | 'high_risk_lock' | 'all_notify'
}

export const reqRiskEvents = (params: {
  page?: number
  pageSize?: number
  risk_level?: string
  start_time?: string
  end_time?: string
  user_id?: number | string
}) => request.get<any, any>('/security/risk-events', { params })

export const reqUserSecurityProfile = (params?: {
  include_risk_stats?: string
  user_id?: number | string
}) => request.get<any, any>('/security/user-profile', { params })

export const reqDecayStatus = () => request.get<any, any>('/security/decay-status')

export const reqSecuritySettings = () => request.get<any, any>('/security/settings')

export const reqPutSecuritySettings = (data: Partial<SecuritySettings>) =>
  request.put<any, any>('/security/settings', data)

export const reqRemoveDecay = (data: { target_user_id: number; reason: string }) =>
  request.post<any, any>('/security/decay/remove', data)

export const reqLoginHistory = (params: {
  page?: number
  pageSize?: number
  user_id?: number | string
}) => request.get<any, any>('/security/login-history', { params })

export const reqMarkLoginLog = (logId: number, mark: 'abnormal' | 'safe') =>
  request.post<any, any>(`/security/login-log/${logId}/mark`, { mark })

export const reqAdminRiskTrend = (user_id: number | string) =>
  request.get<any, any>('/security/admin/risk-trend', { params: { user_id } })

export const reqAdminUserRiskLevels = () =>
  request.get<any, any>('/security/admin/user-risk-levels')
