// 文件说明：数据类型：描述因子、用户输入和计算结果，供计算与界面使用。
// F2 - Calculation Engine data types

// 1. Categories supported by the F1 API
export type Category =
  | 'food'
  | 'transport'
  | 'home'
  | 'items'

// 2. Units supported by the current F1 factors
export type FactorUnit =
  | 'kg'
  | 'km'
  | 'passenger.km'
  | 'kWh'

// F6：用户可以选的输入单位；g、ml、count 由 units.ts 换算成因子的单位
export type InputUnit = FactorUnit | 'g' | 'ml' | 'count'

// 3. One emission factor returned by F1
// 类型只在编译时检查；API 返回内容仍可能需要运行时校验。
export interface Factor {
  id: string
  category: Category
  activity: string
  unit: FactorUnit
  kgCO2ePerUnit: number
  source: string
  sourceYear: number
  sourceUrl: string
  factorVersion: string
}

// 4. Full response from GET /factors
export interface FactorsResponse {
  factorVersion: string
  factors: Factor[]
}

// 5. One activity entered by the user
// 用户活动通过 factorId 关联参考因子，并保存数量和单位。
export interface ScenarioItem {
  factorId: string
  quantity: number
  unit: InputUnit
}

// 6. One calculated activity result
export interface CalculationItem {
  factorId: string
  category: Category
  quantity: number
  unit: InputUnit
  kgCO2e: number
}

// 7. Complete calculation result
export interface CalculationResult {
  factorVersion: string
  items: CalculationItem[]
  categoryTotals: Record<Category, number>
  totalKgCO2e: number
}

// 8. Iteration 2 增量 C：GET /benchmark 返回的参考场景（只列出前端用到的字段）
// inputs 是“高层输入”（每天开车公里数、饮食类型等），要先换算成 ScenarioItem[] 再计算。
export interface BenchmarkInputs {
  transportMode: string
  kmPerDay: number
  travelDays: number
  flightKm: number
  diet: string
  foodKgPerDay: number
  electricityKwh: number
  heatingKwh: number
  householdSize: number
  paperKg: number
}

export interface BenchmarkResponse {
  status: string
  label: string
  factorVersion: string
  scenario: { inputs: BenchmarkInputs }
}

// 9. 用户结果与参考结果的差值；percent 为正表示高于参考值
export interface ReferenceComparison {
  differenceKg: number
  percent: number
}

// 10. Iteration 2 增量 D（F9 简化版）：一条替换规则，“把 from 换成 to，数量不变”
export interface SuggestionRule {
  from: string
  to: string
  text: string
}

// 11. 一条建议：对第 index 项活动套用 rule 后，一年可少排 savingKg
export interface Suggestion {
  index: number
  rule: SuggestionRule
  quantity: number
  unit: InputUnit
  savingKg: number
}

// 12. F4：保存在场景里的结果；factorVersion 让旧结果在因子更新后仍可追溯
export interface ScenarioResult {
  totalKg: number
  byCategory: Record<Category, number>
  factorVersion: string
}

// 13. F4：一个已保存的场景（规格书第 6 节）；result 为 null 表示还没有输入过活动
export interface SavedScenario {
  id: number
  name: string
  createdAt: string
  updatedAt: string
  inputs: ScenarioItem[]
  result: ScenarioResult | null
}

// 14. F5：对比图里的一个场景；result 用当前因子重新计算，savedFactorVersion 是保存时的版本
export interface ComparisonEntry {
  id: number
  name: string
  savedFactorVersion: string | null
  result: CalculationResult
}
