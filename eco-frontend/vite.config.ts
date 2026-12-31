// 文件说明：开发与测试配置：启动 Vue 插件，并将本地 API 请求代理到 FastAPI。

import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [vue()],

  // Local development: proxy API requests to FastAPI
  server: {
    proxy: {
      '/factors': 'http://127.0.0.1:8000',
      '/benchmark': 'http://127.0.0.1:8000',
      '/admin/benchmark/': 'http://127.0.0.1:8000'
    }
  },

  // Vitest: exclude Playwright E2E tests
  test: {
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/e2e/**'
    ]
  }
})
