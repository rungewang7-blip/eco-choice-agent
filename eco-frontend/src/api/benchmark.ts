// 文件说明：API 客户端（增量 C）：获取 main.py 提供的公开参考场景 GET /benchmark。
import type { BenchmarkResponse } from '../engine/types'

export async function getBenchmark(): Promise<BenchmarkResponse> {

  // 只下载公共参考数据，不发送用户场景。
  const response = await fetch('/benchmark')

  if (!response.ok) {
    throw new Error('Failed to load benchmark')
  }

  return response.json()
}
