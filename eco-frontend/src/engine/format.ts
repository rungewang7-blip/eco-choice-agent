// 文件说明：显示格式：由 ScenarioEditor 调用，负责格式化数字而不改变计算结果。
import { toFactorQuantity } from './units'
import type { CalculationItem, Factor } from './types'

// 规格书第 7 节要求的免责声明原文，显示在每个结果旁边。
export const DISCLAIMER = 'Results are estimates based on average emission factors and should not be ' +
  'interpreted as a measurement of your actual carbon footprint.'

export function formatEmission(value: number): string {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error('Invalid emission value')
  }

  if (value === 0) {
    return '0'
  }

  // 注意：小于 0.01 的非零值使用两位有效数字，其他数最多两位小数。
  if (value < 0.01) {
    return Number(value.toPrecision(2)).toLocaleString('en-US', {
      maximumFractionDigits: 20
    })
  }

  return value.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  })
}

// 带正负号的差值，例如 "−585.4 kg"、"+35.46 kg"
export function formatDifference(kg: number): string {
  const sign = kg === 0 ? '' : kg < 0 ? '−' : '+'
  return `${sign}${formatEmission(Math.abs(kg))} kg`
}

// 与参考值的差距，例如 "85% lower than"。只有真正为 0 时才显示 100% lower，
// 其余接近 100% 的情况写成 more than 99%，避免四舍五入造成误解。
export function describeDifference(percent: number): string {
  const rounded = Math.abs(Math.round(percent))
  if (rounded === 0) return 'about the same as'
  if (percent > 0) return `${rounded}% higher than`
  return percent > -100 && rounded === 100 ? 'more than 99% lower than' : `${rounded}% lower than`
}

// Iteration 2 增量 B：生成一行“这个数字怎么算的”，例如
// "Bus: 10 passenger.km × 0.10385 kgCO₂e/passenger.km = 1.04 kgCO₂e"。
// 因子按原始精度显示，方便用户对照来源核对；结果沿用 formatEmission，与结果区一致。
// F6：换算过的数量会写出来，例如 "Beef: 200 g (0.2 kg) × 99.48 kgCO₂e/kg = 19.9 kgCO₂e"。
export function explainItem(item: CalculationItem, factor: Factor): string {
  const converted = item.unit === factor.unit
    ? ''
    : ` (${Number(toFactorQuantity(item.quantity, item.unit, factor).toPrecision(6))} ${factor.unit})`
  return `${factor.activity}: ${item.quantity} ${item.unit}${converted} × ` +
    `${factor.kgCO2ePerUnit} kgCO₂e/${factor.unit} = ${formatEmission(item.kgCO2e)} kgCO₂e`
}
