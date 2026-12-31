// 文件说明：F6 单位换算：食物因子都按 kg 发布，用户可以按 g、kg、ml 或个数填写。纯函数，不访问界面或网络。
import type { Factor, InputUnit } from './types'

interface Conversion {
  unit: InputUnit
  kgPerUnit: number
  note: string
  sourceUrl: string
}

// 只有个别物品能按 ml 或个数填；换算依据写在 note 里，界面会显示。
const ITEM_CONVERSIONS: Record<string, Conversion> = {
  // CSO：1 tonne = 971.1585 litres，即每升约 1.03 kg
  milk: {
    unit: 'ml',
    kgPerUnit: 0.00103,
    note: '1,000 ml of milk = 1.03 kg (CSO Ireland)',
    sourceUrl: 'https://www.cso.ie/en/releasesandpublications/ep/p-ms/milkstatisticsmay2025/backgroundnotes/'
  },
  // 欧盟 M 号鸡蛋为 53–63 g；取中间值 58 g 是本项目的假设
  eggs: {
    unit: 'count',
    kgPerUnit: 0.058,
    note: '1 egg = 58 g (assumed: middle of EU size M, 53–63 g)',
    sourceUrl: 'https://eur-lex.europa.eu/eli/reg_del/2023/2465/oj'
  }
}

export function conversionOf(factor: Factor): Conversion | undefined {
  return ITEM_CONVERSIONS[factor.id]
}

// 这个因子可以选的单位；第一个是默认单位。km、kWh 等不换算。
export function unitsFor(factor: Factor): InputUnit[] {
  if (factor.unit !== 'kg') return [factor.unit]
  const special = conversionOf(factor)
  return special ? [special.unit, 'kg', 'g'] : ['kg', 'g']
}

// 1 个输入单位等于多少个因子单位；不支持的单位直接报错，避免算错。
function factorUnitsPer(unit: InputUnit, factor: Factor): number {
  if (unit === factor.unit) return 1
  if (factor.unit === 'kg') {
    if (unit === 'g') return 0.001
    const special = conversionOf(factor)
    if (special?.unit === unit) return special.kgPerUnit
  }
  throw new Error('Wrong unit')
}

// 把用户填的数量换算成因子的单位，例如 200 g → 0.2 kg。
export function toFactorQuantity(quantity: number, unit: InputUnit, factor: Factor): number {
  return quantity * factorUnitsPer(unit, factor)
}

// 用户切换单位时换算数量，实际用量不变；去掉浮点误差（0.1 + 0.2 这类尾数）。
export function convertQuantity(
  quantity: number, from: InputUnit, to: InputUnit, factor: Factor
): number {
  if (!Number.isFinite(quantity)) return quantity
  return Number((toFactorQuantity(quantity, from, factor) / factorUnitsPer(to, factor)).toPrecision(10))
}
