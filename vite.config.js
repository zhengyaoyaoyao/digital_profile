import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      // 开发时将 API 和 WebSocket 请求代理到 Express 后端
      '/api': 'http://localhost:8082',
      '/ws': {
        target: 'http://localhost:8082',
        ws: true,
      },
      '/videos': 'http://localhost:8082',
    },
  },
})
