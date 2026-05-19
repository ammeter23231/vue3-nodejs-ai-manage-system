import request from '@/utils/request'

export type RiskLevel = 'green' | 'yellow' | 'orange' | 'red'

export interface ScreenSecurityOverview {
  totalUsers: number
  todayRiskEvents: number
  decayingAccounts: number
  totalAiMonitors: number
  todayBehaviorLogs: number
  todayHighRiskEvents: number
  onlineUsers: number
}

export interface ScreenBehaviorLog {
  log_id: number
  username: string
  display_name: string
  timestamp: string
  request_path: string
  menu_name: string
  risk_level: RiskLevel
  ip_segment: string
}

export interface ScreenRiskTrend {
  dates: string[]
  labels: string[]
  series: Record<RiskLevel, number[]>
}

export interface ScreenDepartmentRisk {
  department_name: string
  normal_ops: number
  risk_ops: number
}

export interface ScreenTopUser {
  username: string
  display_name: string
  op_count: number
  avg_risk_score: number
}

export interface ScreenHourlyDistribution {
  hours: number[]
  op_counts: number[]
  avg_risk_scores: number[]
}

export interface ScreenOverviewData {
  securityOverview: ScreenSecurityOverview
  recentLogs: ScreenBehaviorLog[]
  riskTrend7Days: ScreenRiskTrend
  departmentRisk: ScreenDepartmentRisk[]
  topUsers: ScreenTopUser[]
  hourlyDistribution: ScreenHourlyDistribution
  dataSource?: string
  serverTime?: string
}

export const reqScreenOverview = () =>
  request.get<any, { code: number; data: ScreenOverviewData; message: string }>(
    '/admin/screen/overview',
  )
