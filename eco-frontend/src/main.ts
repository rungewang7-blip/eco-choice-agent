// 文件说明：前端入口：根据当前路径选择普通页面或基准管理页面。
import { createApp } from 'vue'
import './style.css'
import App from './App.vue'
import BenchmarkAdmin from './BenchmarkAdmin.vue'

// 这里使用简单路径判断，不是完整的前端路由系统。
createApp(window.location.pathname === '/admin/benchmark' ? BenchmarkAdmin : App).mount('#app')
