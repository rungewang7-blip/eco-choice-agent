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

// 图表横轴的名称：按单词分成最多两行，每行约 12 个字符，Baseline 再加一行标记。
export function chartLabel(name: string, isBaseline: boolean): string[] {
  const short = (text: string) => text.length > 12 ? `${text.slice(0, 11)}…` : text
  const words = name.split(' ')
  let first = words.shift()!
  while (words.length && `${first} ${words[0]}`.length <= 12) first += ` ${words.shift()}`

  const lines = [short(first)]
  if (words.length) lines.push(short(words.join(' ')))
  return isBaseline ? [...lines, '(Baseline)'] : lines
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

// 差值小于这个数就算相同（例如 500 g 和 0.5 kg 换算时的浮点误差）
const SAME_KG = 1e-6

// 每个场景与 Baseline 的比较。所有差值和百分比都相对 Baseline，与参考居民、最低场景无关。
// baselineId 不在列表里时（取消勾选或已删除），用第一个场景。
export function compareWithBaseline(entries: ComparisonEntry[], baselineId: number | null) {
  const baseline = entries.find(entry => entry.id === baselineId) ?? entries[0]
  if (!baseline) return []

  const baselineKg = baseline.result.totalKgCO2e
  const rows = entries.map(entry => {
    const { totalKgCO2e: total, categoryTotals, items } = entry.result
    const difference = total - baselineKg
    const differenceKg = Math.abs(difference) < SAME_KG ? 0 : difference
    const top = [...CATEGORY_SERIES].sort((a, b) => categoryTotals[b.key] - categoryTotals[a.key])[0]!
    // Baseline 有排放、而这个场景一项活动都没有的类别，可能是漏填。明确填 0 的不算。
    const missing = CATEGORY_SERIES
      .filter(({ key }) =>
        baseline.result.categoryTotals[key] > 0 && !items.some(item => item.category === key)
      )
      .map(({ label }) => label)

    return {
      entry,
      isBaseline: entry === baseline,
      differenceKg,
      // Baseline 为 0 时百分比没有意义
      percent: baselineKg > 0 ? differenceKg / baselineKg * 100 : null,
      missing,
      // 全部是 0、或可能漏填的场景，不参加"最低"的评选
      isComplete: total > 0 && missing.length === 0,
      top: total > 0 ? { label: top.label, percent: categoryTotals[top.key] / total * 100 } : null
    }
  })

  // 至少两个完整的场景、而且有高低之分时，才有"最低"
  const totals = rows.filter(row => row.isComplete).map(row => row.entry.result.totalKgCO2e)
  const lowestKg = Math.min(...totals)
  const hasLowest = Math.max(...totals) - lowestKg >= SAME_KG
  return rows.map(row => ({
    ...row,
    isLowest: hasLowest && row.isComplete && row.entry.result.totalKgCO2e - lowestKg < SAME_KG
  }))
}

export type ComparisonRow = ReturnType<typeof compareWithBaseline>[number]

// 核心结论属于哪种情况；文字由界面决定。
export function keyFinding(rows: ComparisonRow[]) {
  const baseline = rows.find(row => row.isBaseline)
  if (!baseline) return null
  if (rows.length === 1) return { kind: 'single' as const, baseline }
  if (!baseline.isComplete) return { kind: 'zeroBaseline' as const, baseline }
  if (rows.filter(row => row.isComplete).length < 2) return { kind: 'incomplete' as const, baseline }

  const lowest = rows.find(row => row.isLowest)
  if (!lowest) return { kind: 'same' as const, baseline }
  if (baseline.isLowest) return { kind: 'baselineLowest' as const, baseline }
  return { kind: 'reduction' as const, baseline, lowest }
}
