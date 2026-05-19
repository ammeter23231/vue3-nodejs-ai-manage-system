import { onBeforeUnmount, onMounted, ref } from 'vue'
import { GET_ACCESS_TOKEN } from '@/utils/token'
import type { ScreenOverviewData, ScreenBehaviorLog } from '@/api/screen'

function wsBaseUrl() {
  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws'
  return `${proto}://${window.location.host}`
}

export function useScreenWebSocket(handlers: {
  onOverview: (data: ScreenOverviewData) => void
  onLogsAppend?: (logs: ScreenBehaviorLog[]) => void
}) {
  const connected = ref(false)
  const useMock = ref(false)
  let socket: WebSocket | null = null
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null

  function connect() {
    const token = GET_ACCESS_TOKEN()
    if (!token) {
      useMock.value = true
      return
    }
    const url = `${wsBaseUrl()}/ws/screen?token=${encodeURIComponent(token)}`
    try {
      socket = new WebSocket(url)
    } catch {
      useMock.value = true
      return
    }

    socket.onopen = () => {
      connected.value = true
      useMock.value = false
    }

    socket.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data))
        if (msg.type === 'overview' && msg.data) {
          handlers.onOverview(msg.data as ScreenOverviewData)
        } else if (msg.type === 'logs_append' && msg.data && handlers.onLogsAppend) {
          handlers.onLogsAppend(msg.data as ScreenBehaviorLog[])
        }
      } catch {
        /* ignore malformed */
      }
    }

    socket.onclose = () => {
      connected.value = false
      scheduleReconnect()
    }

    socket.onerror = () => {
      connected.value = false
      useMock.value = true
    }
  }

  function scheduleReconnect() {
    if (reconnectTimer) return
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      connect()
    }, 5000)
  }

  function close() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
    socket?.close()
    socket = null
  }

  onMounted(connect)
  onBeforeUnmount(close)

  return { connected, useMock, reconnect: connect }
}
