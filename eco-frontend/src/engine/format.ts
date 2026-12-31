// 文件说明：显示格式：由 ScenarioEditor 调用，负责格式化数字而不改变计算结果。
import { toFactorQuantity } from './units'
import type { CalculationItem, Factor } from './types'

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
