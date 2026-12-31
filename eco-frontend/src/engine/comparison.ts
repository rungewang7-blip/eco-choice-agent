// 文件说明：F5 场景对比的规则和图表数据。纯函数：不访问界面、存储或网络。
// 每个场景都用同一份当前因子重新计算，所以柱子之间、柱子与基准线之间可以直接比较。
import { calculateScenario } from './calculate'
import type {
  CalculationResult,
  Category,
  ComparisonEntry,
  FactorsResponse,
  SavedScenario
} from './types'

// 规格书 F5：最多同时比较 4 个场景
export const MAX_COMPARED = 4

// 颜色跟着类别走，场景增减时不会变
export const CATEGORY_SERIES: { key: Category; label: string; color: string }[] = [
  { key: 'food', label: 'Food', color: '#257de0' },
  { key: 'transport', label: 'Transport', color: '#f47230' },
  { key: 'home', label: 'Home', color: '#00b894' },
  { key: 'items', label: 'Items', color: '#f2a600' }
]

// 没有活动、或含有当前因子表里不存在的因子时，不能比较，返回 null。
export function toComparisonEntry(
  scenario: SavedScenario,
  referenceData: FactorsResponse
): ComparisonEntry | null {
  if (scenario.inputs.length === 0) return null

  try {
    return {
      id: scenario.id,
      name: scenario.name,
      savedFactorVersion: scenario.result?.factorVersion ?? null,
      result: calculateScenario(scenario.inputs, referenceData)
    }
  } catch {
    return null
  }
}

// 勾选或取消一个场景；已选满 4 个时，第 5 个不会加入。
export function toggleSelection(selected: number[], id: number): number[] {
  if (selected.includes(id)) return selected.filter(other => other !== id)
  return selected.length < MAX_COMPARED ? [...selected, id] : selected
}

// 堆叠柱的数据：每个类别一组，每组里每个场景一个值，直接取自计算引擎的结果。
export function toDatasets(entries: ComparisonEntry[]) {
  return CATEGORY_SERIES.map(({ key, label, color }) => ({
    label,
    data: entries.map(entry => entry.result.categoryTotals[key]),
    backgroundColor: color
  }))
}

// 基准线超过最高柱子的 5 倍时，柱子会被压得几乎看不见，这时纵轴只按柱子的大小来定。
export const MAX_REFERENCE_RATIO = 5

export function isReferenceOffScale(entries: ComparisonEntry[], reference: CalculationResult | null): boolean {
  const highest = axisMaximum(entries, null)
  return reference !== null && highest > 0 && reference.totalKgCO2e > highest * MAX_REFERENCE_RATIO
}

// 纵轴要放得下最高的柱子；需要画基准线时，也要放得下基准线。
export function axisMaximum(entries: ComparisonEntry[], reference: CalculationResult | null): number {
  return Math.max(reference?.totalKgCO2e ?? 0, ...entries.map(entry => entry.result.totalKgCO2e))
}
