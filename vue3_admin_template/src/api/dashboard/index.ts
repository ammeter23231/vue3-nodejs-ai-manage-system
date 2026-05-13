import request from '@/utils/request'

export interface DashboardVisitPoint {
  date: string
  value: number
}

export interface DashboardRegionSlice {
  name: string
  value: number
}

export interface DashboardSummary {
  totalUsers: number
  todayVisits: number
  onlineUsers: number
  visitsLast7Days: DashboardVisitPoint[]
  hourlyDistribution: number[]
  regionPie: DashboardRegionSlice[]
}

/** 首页看板汇总（需登录） */
export const reqDashboardSummary = () =>
  request.get<any, { code: number; data: DashboardSummary; message: string }>(
    '/admin/dashboard/summary',
  )
