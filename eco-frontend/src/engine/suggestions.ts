// 文件说明：Iteration 2 增量 D（F9 简化版）：规则式减排建议。
// 借鉴 Nos Gestes Climat 的“关键行动”：对当前场景逐项改一个活动，重新计算，取差值，
// 按节省量排序取前几条。计算仍交给 calculate.ts，这里不新增计算公式。
import { calculateScenario } from './calculate'
import { unitsFor } from './units'
import type { FactorsResponse, ScenarioItem, Suggestion, SuggestionRule } from './types'

// 替换规则：数量不变，只换因子，所以节省量完全由有来源的因子决定，不含自定的百分比。
// 假设：car 因子是“单人驾驶”，1 km 车程按 1 passenger.km 公交/火车计算。
export const SUGGESTION_RULES: SuggestionRule[] = [
  { from: 'car', to: 'bus', text: 'Take the bus instead of driving' },
  { from: 'car', to: 'rail', text: 'Take the train instead of driving' },
  { from: 'bus', to: 'rail', text: 'Take the train instead of the bus' },
  { from: 'flight', to: 'rail', text: 'Take the train instead of flying' },
  { from: 'beef', to: 'chicken', text: 'Eat chicken instead of beef' },
  { from: 'beef', to: 'tofu', text: 'Eat tofu instead of beef' },
  { from: 'chicken', to: 'tofu', text: 'Eat tofu instead of chicken' }
]

export function suggestReductions(
  scenario: ScenarioItem[],
  referenceData: FactorsResponse,
  limit = 3
): Suggestion[] {
  const baseTotal = calculateScenario(scenario, referenceData).totalKgCO2e
  const best: Suggestion[] = []

  scenario.forEach((item, index) => {
    let bestForItem: Suggestion | null = null

    for (const rule of SUGGESTION_RULES) {
      const target = referenceData.factors.find(f => f.id === rule.to)
      if (rule.from !== item.factorId || !target) continue

      // 两种食物都能按 g 或 kg 填，所以保留用户的单位；车程换成乘客公里时用目标因子的单位。
      const unit = unitsFor(target).includes(item.unit) ? item.unit : target.unit

      // 只改这一项，其他活动保持不变，然后用同一个引擎重算。
      const changed = scenario.map((other, i) =>
        i === index ? { factorId: target.id, quantity: item.quantity, unit } : other
      )
      const savingKg = baseTotal - calculateScenario(changed, referenceData).totalKgCO2e

      if (savingKg > 0 && (!bestForItem || savingKg > bestForItem.savingKg)) {
        bestForItem = { index, rule, quantity: item.quantity, unit: item.unit, savingKg }
      }
    }

    // 每项活动只保留节省最多的一条，避免前 3 条都是同一项活动的不同替代。
    if (bestForItem) best.push(bestForItem)
  })

  return best.sort((a, b) => b.savingKg - a.savingKg).slice(0, limit)
}
