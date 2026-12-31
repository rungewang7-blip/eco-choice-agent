// 文件说明：计算引擎：被 ScenarioEditor 调用，使用 types.ts 定义的数据结构。
import { toFactorQuantity } from './units'
import type {
  Category,
  FactorsResponse,
  ScenarioItem,
  CalculationItem,
  CalculationResult
} from './types'

// 提示：这是纯计算函数；不访问界面、数据库或网络。
export function calculateScenario(
  scenario: ScenarioItem[],
  referenceData: FactorsResponse
): CalculationResult {

  // 每次调用都创建新的明细和汇总，避免沿用上次结果。
  const items: CalculationItem[] = []

  // Record 要求每个类别都有数字；没有活动的类别也保持 0。
  const categoryTotals: Record<Category, number> = {
    food: 0,
    transport: 0,
    home: 0,
    items: 0
  }

  let totalKgCO2e = 0

  // Calculate each activity
  for (const activity of scenario) {

    // Check quantity
    // NaN、无穷大和负数无效；0 是允许的。
    if (!Number.isFinite(activity.quantity) || activity.quantity < 0) {
      throw new Error('Invalid quantity')
    }

    // Find emission factor from F1 data
    // find 按 ID 找第一个因子；找不到返回 undefined。
    const factor = referenceData.factors.find(
      factor => factor.id === activity.factorId
    )

    if (!factor) {
      throw new Error('Unknown factor')
    }

    // Convert to the factor's unit
    // F6：g、ml、个数先换算成因子的单位；不支持的单位会抛出 Wrong unit。
    const factorQuantity = toFactorQuantity(activity.quantity, activity.unit, factor)

    // Check emission factor
    if (
      !Number.isFinite(factor.kgCO2ePerUnit) ||
      factor.kgCO2ePerUnit < 0
    ) {
      throw new Error('Invalid emission factor')
    }

    // Calculate emissions
    // 排放 = 换算后的数量 × 因子；输入应已对应所需统计周期，此处不自动年化。
    const emission = factorQuantity * factor.kgCO2ePerUnit

    // 有限数相乘也可能溢出为 Infinity，所以计算后再次检查。
    if (!Number.isFinite(emission)) {
      throw new Error('Invalid emission')
    }

    // Save result
    items.push({
      factorId: activity.factorId,
      category: factor.category,
      quantity: activity.quantity,
      unit: activity.unit,
      kgCO2e: emission
    })

    // Add emissions to totals
    // 分别累加分类和总量；计算中不提前舍入。
    categoryTotals[factor.category] += emission
    totalKgCO2e += emission

    // Check total emissions
    if (
      !Number.isFinite(categoryTotals[factor.category]) ||
      !Number.isFinite(totalKgCO2e)
    ) {
      throw new Error('Invalid total emission')
    }
  }

  return {
    // 返回因子版本，帮助识别结果使用的数据；场景持久化是另一个功能。
    factorVersion: referenceData.factorVersion,
    items: items,
    categoryTotals: categoryTotals,
    totalKgCO2e: totalKgCO2e
  }
}