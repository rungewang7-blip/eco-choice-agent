// 文件说明：What changed 分析：一个场景相对 Baseline 改了哪些活动、各类别差多少。纯函数。
// 只用计算引擎已经算好的 kgCO2e 相减，不重新计算，所以各项差值加起来等于总差值。
import { toFactorQuantity } from './units'
import type { CalculationResult, Category, Factor } from './types'

export interface ActivityChange {
  factor: Factor
  // 以因子的单位表示的一年用量；null 表示这个场景里没有这项活动（和填 0 不同）
  from: number | null
  to: number | null
  differenceKg: number
}

// 同一种活动可能分几行填写，单位也可能不同，所以先按因子合并。
function totalsByFactor(result: CalculationResult, factors: Factor[]) {
  const totals = new Map<string, { quantity: number; kg: number }>()
  for (const item of result.items) {
    const factor = factors.find(f => f.id === item.factorId)
    if (!factor) throw new Error('Unknown factor')
    const sum = totals.get(factor.id) ?? { quantity: 0, kg: 0 }
    sum.quantity += toFactorQuantity(item.quantity, item.unit, factor)
    sum.kg += item.kgCO2e
    totals.set(factor.id, sum)
  }
  return totals
}

// 有变化的活动，影响大的排前面；没有变化的不列出。
export function activityChanges(
  baseline: CalculationResult,
  scenario: CalculationResult,
  factors: Factor[]
): ActivityChange[] {
  const before = totalsByFactor(baseline, factors)
  const after = totalsByFactor(scenario, factors)

  return factors
    .filter(factor => before.has(factor.id) || after.has(factor.id))
    .map(factor => {
      const from = before.get(factor.id)
      const to = after.get(factor.id)
      return {
        factor,
        from: from?.quantity ?? null,
        to: to?.quantity ?? null,
        differenceKg: (to?.kg ?? 0) - (from?.kg ?? 0)
      }
    })
    // 小于一毫克的差别是换算的浮点误差（例如 500 g 和 0.5 kg）
    .filter(change => Math.abs(change.differenceKg) >= 1e-6)
    .sort((a, b) => Math.abs(b.differenceKg) - Math.abs(a.differenceKg))
}

// 每个类别相对 Baseline 的差值
export function categoryDifferences(
  baseline: CalculationResult,
  scenario: CalculationResult
): Record<Category, number> {
  const difference = (key: Category) => {
    const kg = scenario.categoryTotals[key] - baseline.categoryTotals[key]
    return Math.abs(kg) < 1e-6 ? 0 : kg
  }
  return {
    food: difference('food'),
    transport: difference('transport'),
    home: difference('home'),
    items: difference('items')
  }
}
