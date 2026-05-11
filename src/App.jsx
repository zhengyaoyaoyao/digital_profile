import { useEffect, useRef, useState, useCallback } from 'react'
import './App.css'

// WebSocket 地址
const WS_URL = `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/ws`

// 所有状态对应的视频文件，页面加载时预加载到浏览器缓存
const ALL_VIDEOS = ['idle.mp4', 'detecting.mp4', 'drawing.mp4', 'qa.mp4']

function App() {
  const videoRef = useRef(null)
  const wsRef = useRef(null)
  const reconnectTimer = useRef(null)
  const currentStatusRef = useRef(null) // 用 ref 跟踪当前状态，避免闭包问题

  const [connStatus, setConnStatus] = useState('connecting')
  const [currentVideo, setCurrentVideo] = useState(null)
  const [idle, setIdle] = useState(true)
  const [preloaded, setPreloaded] = useState(false)

  // ── 页面加载时预加载所有视频 ─────────────────
  useEffect(() => {
    let loaded = 0
    ALL_VIDEOS.forEach(name => {
      const link = document.createElement('link')
      link.rel = 'prefetch'
      link.href = `/videos/${name}`
      link.as = 'video'
      link.onload = () => {
        loaded++
        if (loaded >= ALL_VIDEOS.length) {
          setPreloaded(true)
          console.log('[预加载] 所有视频预加载完成')
        }
      }
      link.onerror = () => {
        loaded++
        console.warn(`[预加载] ${name} 预加载失败`)
      }
      document.head.appendChild(link)
    })
  }, [])

  // ── 播放视频（用 useCallback 避免闭包问题）───
  const playVideo = useCallback((filename, status = null) => {
    // 前端也做去重：相同状态不重复设置 src
    if (currentStatusRef.current === status) {
      console.log(`[播放] 状态未变 ${status}，忽略`)
      return
    }

    const url = `/videos/${filename}`
    console.log(`[播放] ${url}, status=${status}`)

    currentStatusRef.current = status
    setCurrentVideo(filename)
    setIdle(false)

    const video = videoRef.current
    if (video) {
      video.src = url
      video.loop = true
      video.play().catch(e => {
        console.error('[播放失败]', e)
        video.muted = true
        video.play().catch(e2 => console.error('[静音播放也失败]', e2))
      })
    }
  }, [])

  // ── 停止视频 ────────────────────────────────
  const stopVideo = useCallback(() => {
    console.log('[停止播放]')
    const video = videoRef.current
    if (video) {
      video.pause()
      video.src = ''
    }
    currentStatusRef.current = null
    setCurrentVideo(null)
    setIdle(true)
  }, [])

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
        console.warn('[WS] 断开，1秒后重连')
        reconnectTimer.current = setTimeout(connect, 1000)
      }

      ws.onerror = () => {}

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data)
          if (msg.type === 'pong') return
          if (msg.action === 'play' && msg.video) {
            playVideo(msg.video, msg.status)
          } else if (msg.action === 'stop') {
            stopVideo()
          }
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
  }, [playVideo, stopVideo])

  // ── 心跳保活（10秒一次，防止 frp 断连）─────
  useEffect(() => {
    const timer = setInterval(() => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'ping' }))
      }
    }, 10000)
    return () => clearInterval(timer)
  }, [])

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
          <div className="idle-subtitle">
            {preloaded ? '等待播放指令...' : '视频加载中...'}
          </div>
        </div>
      )}

      {/* 视频播放器 */}
      <video
        ref={videoRef}
        className="video-player"
        playsInline
        preload="auto"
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
