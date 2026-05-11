const express = require('express')
const { WebSocketServer } = require('ws')
const http = require('http')
const path = require('path')
const fs = require('fs')

// ── 配置 ──────────────────────────────────────
const PORT = process.env.PORT || 8082
const VIDEOS_DIR = path.join(__dirname, '..', 'public', 'videos')
const VIDEO_EXT = '.mp4' // 视频统一扩展名

// 确保视频目录存在
if (!fs.existsSync(VIDEOS_DIR)) {
  fs.mkdirSync(VIDEOS_DIR, { recursive: true })
}

// ── 合法状态枚举 ─────────────────────────────
// 视频文件名 = 状态名 + .mp4，如 idle.mp4、drawing.mp4
const VALID_STATUSES = {
  idle:       { label: '打招呼' },
  detecting:  { label: '用户画像测绘' },
  drawing:    { label: '绘画' },
  qa:         { label: '问答' },
}

// ── Express 应用 ──────────────────────────────
const app = express()
const server = http.createServer(app)

// 托管前端构建产物（生产模式）
const distDir = path.join(__dirname, '..', 'dist')
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir))
}

// 托管视频文件
app.use('/videos', express.static(VIDEOS_DIR))

// ── WebSocket 服务 ────────────────────────────
const wss = new WebSocketServer({ server, path: '/ws' })
const clients = new Set()

// 当前播放状态
let currentState = {
  playing: false,
  status: null,
}

// 服务端每 15 秒主动 ping，检测死连接
const PING_INTERVAL = 15000
setInterval(() => {
  for (const ws of clients) {
    if (ws.isAlive === false) {
      clients.delete(ws)
      ws.terminate()
      console.log(`[WS] 清理死连接，剩余: ${clients.size}`)
      continue
    }
    ws.isAlive = false
    ws.ping()
  }
}, PING_INTERVAL)

wss.on('connection', (ws) => {
  ws.isAlive = true
  clients.add(ws)
  console.log(`[WS] 新连接，当前连接数: ${clients.size}`)

  ws.on('pong', () => { ws.isAlive = true })

  // 新客户端连入时同步当前状态
  if (currentState.playing && currentState.status) {
    ws.send(JSON.stringify({
      action: 'play',
      status: currentState.status,
      video: currentState.status + VIDEO_EXT,
    }))
  }

  ws.on('message', (data) => {
    try {
      const msg = JSON.parse(data.toString())
      if (msg.type === 'ping') {
        ws.isAlive = true
        ws.send(JSON.stringify({ type: 'pong' }))
      } else if (msg.type === 'ended') {
        console.log(`[WS] 视频播放结束: ${msg.status}`)
      }
    } catch (e) {
      // 忽略
    }
  })

  ws.on('close', () => {
    clients.delete(ws)
    console.log(`[WS] 断开，剩余连接数: ${clients.size}`)
  })
})

// 广播消息给所有前端
function broadcast(msg) {
  const data = JSON.stringify(msg)
  for (const ws of clients) {
    if (ws.readyState === 1) {
      ws.send(data)
    }
  }
}

// ── API 路由 ──────────────────────────────────

/**
 * 切换状态（播放对应视频）
 * GET /api/play?status=thinking
 *
 * status 为枚举值，视频文件名 = status + .mp4
 * 例: status=thinking → 播放 videos/thinking.mp4
 */
app.get('/api/play', (req, res) => {
  const { status } = req.query

  if (!status) {
    return res.status(400).json({ status: 'error', message: '缺少 status 参数' })
  }

  const config = VALID_STATUSES[status]
  if (!config) {
    return res.status(400).json({
      status: 'error',
      message: `未知状态: ${status}`,
      available: Object.keys(VALID_STATUSES),
    })
  }

  const videoFile = status + VIDEO_EXT

  // 检查视频文件是否存在（仅警告，不阻止播放指令下发）
  const videoPath = path.join(VIDEOS_DIR, videoFile)
  if (!fs.existsSync(videoPath)) {
    console.warn(`[API] 警告: 视频文件不存在 ${videoFile}，但仍下发播放指令`)
  }

  // 相同状态不重复下发，避免前端重设 src 导致卡帧
  if (currentState.playing && currentState.status === status) {
    console.log(`[API] 状态未变: ${status}，忽略`)
    return res.json({ status: 'ok', message: `状态未变(${config.label})，已忽略` })
  }

  currentState.playing = true
  currentState.status = status

  broadcast({
    action: 'play',
    status,
    video: videoFile,
  })

  console.log(`[API] 状态切换: ${status}(${config.label}) → ${videoFile}`)
  res.json({ status: 'ok', message: `${config.label}，播放 ${videoFile}` })
})

/**
 * 停止播放
 * GET /api/stop
 */
app.get('/api/stop', (req, res) => {
  currentState.playing = false
  currentState.status = null

  broadcast({ action: 'stop' })

  console.log('[API] 停止播放')
  res.json({ status: 'ok', message: '已停止播放' })
})

/**
 * 查询当前状态
 * GET /api/status
 */
app.get('/api/status', (req, res) => {
  res.json({
    status: 'ok',
    state: currentState,
    clients: clients.size,
    available_statuses: Object.entries(VALID_STATUSES).map(([k, v]) => ({
      status: k,
      label: v.label,
      loop: v.loop,
      video: k + VIDEO_EXT,
    })),
  })
})

/**
 * 列出可用视频
 * GET /api/videos
 */
app.get('/api/videos', (req, res) => {
  const exts = ['.mp4', '.webm', '.mov', '.mkv']
  const videos = []

  if (fs.existsSync(VIDEOS_DIR)) {
    const files = fs.readdirSync(VIDEOS_DIR).sort()
    for (const f of files) {
      if (exts.includes(path.extname(f).toLowerCase())) {
        const stat = fs.statSync(path.join(VIDEOS_DIR, f))
        videos.push({
          name: f,
          size_mb: Math.round(stat.size / 1024 / 1024 * 100) / 100,
        })
      }
    }
  }

  res.json({ status: 'ok', videos })
})

// SPA 回退：所有未匹配的路由返回 index.html
app.use((req, res) => {
  const indexPath = path.join(distDir, 'index.html')
  if (fs.existsSync(indexPath)) {
    res.sendFile(indexPath)
  } else {
    res.status(404).send('前端未构建，请先执行 npm run build')
  }
})

// ── 启动 ──────────────────────────────────────
server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n🎬 数字人视频播放服务已启动`)
  console.log(`   前端页面:  http://localhost:${PORT}/`)
  console.log(`   播放API:   http://localhost:${PORT}/api/play?status=idle`)
  console.log(`   停止API:   http://localhost:${PORT}/api/stop`)
  console.log(`   状态查询:  http://localhost:${PORT}/api/status`)
  console.log(`   视频目录:  ${VIDEOS_DIR}`)
  console.log(`   合法状态:  ${Object.keys(VALID_STATUSES).join(', ')}`)
  console.log(`   视频命名:  {status}.mp4（如 idle.mp4, thinking.mp4）`)
  console.log()
})
