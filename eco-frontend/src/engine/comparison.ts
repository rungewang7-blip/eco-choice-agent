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

// 基准线比所有柱子都高时，才有必要把纵轴放大到柱子的大小。
export function canFitToBars(entries: ComparisonEntry[], reference: CalculationResult | null): boolean {
  const highest = axisMaximum(entries, null)
  return reference !== null && highest > 0 && reference.totalKgCO2e > highest
}

// 纵轴要放得下最高的柱子；需要画基准线时，也要放得下基准线。
export function axisMaximum(entries: ComparisonEntry[], reference: CalculationResult | null): number {
  return Math.max(reference?.totalKgCO2e ?? 0, ...entries.map(entry => entry.result.totalKgCO2e))
}

// 图下方卡片的数据：比最低的场景多多少，以及哪个类别最多（总量为 0 时没有）。
export function summarize(entries: ComparisonEntry[]) {
  const lowest = Math.min(...entries.map(entry => entry.result.totalKgCO2e))
  return entries.map(entry => {
    const { totalKgCO2e: total, categoryTotals } = entry.result
    const top = [...CATEGORY_SERIES].sort((a, b) => categoryTotals[b.key] - categoryTotals[a.key])[0]!
    return {
      entry,
      extraKg: total - lowest,
      top: total > 0 ? { label: top.label, percent: categoryTotals[top.key] / total * 100 } : null
    }
  })
}

// 最低和最高的场景；不到两个场景、或总量都一样时没有结论，返回 null。
export function extremes(entries: ComparisonEntry[]) {
  const sorted = [...entries].sort((a, b) => a.result.totalKgCO2e - b.result.totalKgCO2e)
  const lowest = sorted[0]
  const highest = sorted[sorted.length - 1]
  if (!lowest || !highest) return null
  const differenceKg = highest.result.totalKgCO2e - lowest.result.totalKgCO2e
  if (differenceKg <= 0) return null
  return { lowest, highest, differenceKg, percent: -differenceKg / highest.result.totalKgCO2e * 100 }
}
