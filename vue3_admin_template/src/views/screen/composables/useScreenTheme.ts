import { computed } from 'vue'

/** 数据大屏固定科技蓝主题（不跟随 Element 亮暗切换，保证与深蓝背景对比清晰） */
export function useScreenTheme() {
  const theme = computed(() => ({
    text: '#e8f4ff',
    textSecondary: '#8eb9e8',
    axis: 'rgba(100, 180, 255, 0.35)',
    split: 'rgba(60, 120, 200, 0.22)',
    tooltipBg: 'rgba(6, 22, 48, 0.92)',
    tooltipBorder: 'rgba(64, 158, 255, 0.55)',
    primary: '#3aa0ff',
    success: '#3dd68c',
    orange: '#ffb84d',
    yellow: '#f0d060',
    red: '#ff6b7a',
    green: '#3dd68c',
    panelBg: 'rgba(8, 28, 58, 0.72)',
    panelBorder: 'rgba(64, 158, 255, 0.35)',
    glow: 'rgba(58, 160, 255, 0.15)',
  }))

  return { theme, isDark: computed(() => true) }
}
