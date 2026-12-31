// 文件说明：典型用户（personas）回归测试：用固定的典型用户输入运行真实的计算引擎，结果与手算值对照。
// 借鉴 Nos Gestes Climat 的 personas 测试：改因子或改计算代码后，结果一旦变化这里就会失败。
import { describe, it, expect } from 'vitest'
import { calculateScenario } from '../src/engine/calculate'
import type { Category, FactorsResponse, ScenarioItem } from '../src/engine/types'
import data from './fixtures/personas.json'

interface Persona {
  id: string
  description: string
  scenario: ScenarioItem[]
  expected: {
    totalKgCO2e: number
    categoryTotals: Record<Category, number>
  }
}

// JSON 导入没有精确类型，这里按 types.ts 的契约标注。
const referenceData = data.referenceData as FactorsResponse
const personas = data.personas as Persona[]

describe('Personas regression', () => {
  it.each(personas)('$id matches hand-calculated totals', persona => {
    const result = calculateScenario(persona.scenario, referenceData)

    // 手算值四舍五入到两位小数，所以允许误差小于 0.05 kg。
    expect(result.totalKgCO2e).toBeCloseTo(persona.expected.totalKgCO2e, 1)

    for (const [category, expected] of Object.entries(persona.expected.categoryTotals)) {
      expect(result.categoryTotals[category as Category]).toBeCloseTo(expected, 1)
    }
  })

  // 各类别之和应等于总量，防止某个类别被漏算。
  it.each(personas)('$id category totals add up to the total', persona => {
    const result = calculateScenario(persona.scenario, referenceData)
    const sum = Object.values(result.categoryTotals).reduce((a, b) => a + b, 0)

    expect(sum).toBeCloseTo(result.totalKgCO2e, 6)
  })
})
