// 文件说明：Iteration 2 增量 C：把 /benchmark 的参考场景换算成活动列表，并与用户结果对比。
// 纯函数：不访问界面或网络；计算本身仍交给 calculate.ts 的 calculateScenario。
import { calculateScenario } from './calculate'
import type {
  BenchmarkInputs,
  BenchmarkResponse,
  CalculationResult,
  FactorsResponse,
  ReferenceComparison,
  ScenarioItem
} from './types'

// 饮食类型 → 各食物占总重量的比例。
// 来源：data/benchmark.json 的 assumptions.food（"brassicas" 对应因子 vegetables）。
// JSON 里只有文字说明，没有结构化字段，所以在这里写成常量。
export const DIET_SHARES: Record<string, Record<string, number>> = {
  mixed: { beef: 0.1, chicken: 0.1, tofu: 0.1, rice: 0.3, vegetables: 0.4 }
}

// 按因子 ID 生成一项活动，单位取因子自己的单位（calculateScenario 还会再检查）。
function item(referenceData: FactorsResponse, factorId: string, quantity: number): ScenarioItem {
  const factor = referenceData.factors.find(f => f.id === factorId)
  if (!factor) {
    throw new Error(`Unknown factor: ${factorId}`)
  }
  return { factorId, quantity, unit: factor.unit }
}

// 把参考场景的高层输入换算成一年、一个人的活动列表：
// 交通 = 每天公里数 × 出行天数（开车不分摊）；食物 = 每天公斤数 × 365 × 饮食比例；
// 用电和供暖按家庭人数平均分摊（供暖按天然气计算）；纸张算个人用量。
export function benchmarkToScenario(
  inputs: BenchmarkInputs,
  referenceData: FactorsResponse
): ScenarioItem[] {
  const shares = DIET_SHARES[inputs.diet]
  if (!shares) {
    throw new Error(`Unsupported diet: ${inputs.diet}`)
  }
  if (!(inputs.householdSize > 0)) {
    throw new Error('Invalid household size')
  }

  const items = [item(referenceData, inputs.transportMode, inputs.kmPerDay * inputs.travelDays)]
  if (inputs.flightKm > 0) {
    items.push(item(referenceData, 'flight', inputs.flightKm))
  }
  for (const [factorId, share] of Object.entries(shares)) {
    items.push(item(referenceData, factorId, inputs.foodKgPerDay * 365 * share))
  }
  items.push(item(referenceData, 'electricity', inputs.electricityKwh / inputs.householdSize))
  items.push(item(referenceData, 'gas', inputs.heatingKwh / inputs.householdSize))
  items.push(item(referenceData, 'paper', inputs.paperKg))
  return items
}

// 参考居民的结果。基准与当前因子不是同一版本、或无法计算时返回 null，避免混用不同版本。
export function calculateReference(
  benchmark: BenchmarkResponse | null,
  referenceData: FactorsResponse
): CalculationResult | null {
  const inputs = benchmark?.scenario?.inputs
  if (!inputs || benchmark?.factorVersion !== referenceData.factorVersion) return null

  try {
    return calculateScenario(benchmarkToScenario(inputs, referenceData), referenceData)
  } catch {
    return null
  }
}

// 用户总量与参考总量的差值和百分比；参考值为 0 时百分比没有意义，返回 null。
export function compareWithReference(
  user: CalculationResult,
  reference: CalculationResult
): ReferenceComparison | null {
  if (!(reference.totalKgCO2e > 0)) {
    return null
  }
  const differenceKg = user.totalKgCO2e - reference.totalKgCO2e
  return { differenceKg, percent: differenceKg / reference.totalKgCO2e * 100 }
}
