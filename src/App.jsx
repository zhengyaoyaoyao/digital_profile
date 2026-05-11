import { useEffect, useRef, useState } from 'react'
import './App.css'

// WebSocket 地址，开发时连本地后端
const WS_URL = `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/ws`

// 状态标签映射（和后端 VALID_STATUSES 对齐）
const STATUS_LABELS = {
  idle:      '打招呼',
  detecting: '用户画像测绘',
  drawing:   '绘画',
  qa:        '问答',
}

function App() {
  const videoRef = useRef(null)
  const wsRef = useRef(null)
  const reconnectTimer = useRef(null)

  const [connStatus, setConnStatus] = useState('connecting') // connecting | connected | disconnected
  const [currentVideo, setCurrentVideo] = useState(null)
  const [currentState, setCurrentState] = useState(null)     // 当前状态枚举值
  const [idle, setIdle] = useState(true)

  // ── WebSocket 连接 ──────────────────────────
  useEffect(() => {
    function connect() {
      setConnStatus('connecting')
      const ws = new WebSocket(WS_URL)
      wsRef.current = ws

      ws.onopen = () => {
        setConnStatus('connected')
        console.log('[WS] 已连接')
      }

      ws.onclose = () => {
        setConnStatus('disconnected')
        console.warn('[WS] 断开，3秒后重连')
        reconnectTimer.current = setTimeout(connect, 3000)
      }

      ws.onerror = (e) => {
        console.error('[WS] 错误:', e)
      }

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data)
          handleMessage(msg)
        } catch (e) {
          console.error('[WS] 消息解析失败:', e)
        }
      }
    }

    connect()

    return () => {
      clearTimeout(reconnectTimer.current)
      if (wsRef.current) wsRef.current.close()
    }
  }, [])

  // ── 心跳保活 ────────────────────────────────
  useEffect(() => {
    const timer = setInterval(() => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'ping' }))
      }
    }, 30000)
    return () => clearInterval(timer)
  }, [])

  // ── 处理后端推送的消息 ──────────────────────
  function handleMessage(msg) {
    console.log('[收到指令]', msg)

    if (msg.type === 'pong') return

    if (msg.action === 'play' && msg.video) {
      playVideo(msg.video, msg.status)
    } else if (msg.action === 'stop') {
      stopVideo()
    }
  }

  // ── 播放视频 ────────────────────────────────
  function playVideo(filename, status = null) {
    const url = `/videos/${filename}`
    console.log(`[播放] ${url}, status=${status}`)

    setCurrentVideo(filename)
    setCurrentState(status)
    setIdle(false)

    const video = videoRef.current
    if (video) {
      video.src = url
      video.loop = true  // 所有视频无限循环
      video.play().catch(e => {
        console.error('[播放失败]', e)
        // 自动播放策略限制时静音重试
        video.muted = true
        video.play().catch(e2 => console.error('[静音播放也失败]', e2))
      })
    }
  }

  // ── 停止视频 ────────────────────────────────
  function stopVideo() {
    console.log('[停止播放]')
    const video = videoRef.current
    if (video) {
      video.pause()
      video.src = ''
    }
    setCurrentVideo(null)
    setCurrentState(null)
    setIdle(true)
  }

  // ── 视频播放结束 ────────────────────────────
  function handleVideoEnded() {
    console.log('[视频播放结束]')
    // 通知后端
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'ended', status: currentState, video: currentVideo }))
    }
    setIdle(true)
    setCurrentVideo(null)
    setCurrentState(null)
  }

  // ── 状态指示器 ─────────────────────────────
  const connColor = {
    connecting: '#f59e0b',
    connected: '#22c55e',
    disconnected: '#ef4444',
  }[connStatus]

  const connLabel = {
    connecting: '连接中...',
    connected: '已连接',
    disconnected: '已断开',
  }[connStatus]

  // 当前状态的中文标签
  const stateLabel = currentState ? (STATUS_LABELS[currentState] || currentState) : null

  return (
    <div className="app">
      {/* 待机画面 */}
      {idle && (
        <div className="idle-screen">
          <div className="idle-icon">
            <svg viewBox="0 0 24 24" width="56" height="56" fill="white">
              <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 14.5v-9l6 4.5-6 4.5z" />
            </svg>
          </div>
          <div className="idle-title">数字人待机中</div>
          <div className="idle-subtitle">等待播放指令...</div>
        </div>
      )}

      {/* 视频播放器 */}
      <video
        ref={videoRef}
        className="video-player"
        playsInline
        onEnded={handleVideoEnded}
      />

      {/* 连接状态（左下角） */}
      <div className="status-indicator">
        <div className="status-dot" style={{ background: connColor, boxShadow: connStatus === 'connected' ? `0 0 8px ${connColor}` : 'none' }} />
        <span className="status-text">{connLabel}</span>
        {currentVideo && <span className="status-video">| {currentVideo}</span>}
      </div>
    </div>
  )
}

export default App
