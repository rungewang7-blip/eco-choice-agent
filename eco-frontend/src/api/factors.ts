// 文件说明：API 客户端：供 ScenarioEditor 获取 main.py 提供的公开因子。
import type { FactorsResponse } from '../engine/types'

export async function getFactors(): Promise<FactorsResponse> {

  // 只请求公共参考数据；这里没有将用户场景作为请求体发送。
  const response = await fetch('/factors')

  if (!response.ok) {
    throw new Error('Failed to load factors')
  }

  // 类型标注不等于验证服务器返回的 JSON 内容。
  const data: FactorsResponse = await response.json()

  return data
}