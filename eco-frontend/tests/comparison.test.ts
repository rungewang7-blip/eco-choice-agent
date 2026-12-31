// 文件说明：F5 规则测试：重新计算、最多 4 个场景、图表数据和基准值。
import { describe, expect, it } from 'vitest'
import { calculateReference } from '../src/engine/benchmark'
import {
  axisMaximum,
  canFitToBars,
  extremes,
  summarize,
  toComparisonEntry,
  toDatasets,
  toggleSelection
} from '../src/engine/comparison'
import type {
  BenchmarkResponse,
  FactorsResponse,
  SavedScenario,
  ScenarioItem
} from '../src/engine/types'
import personas from './fixtures/personas.json'
import benchmarkJson from '../../data/benchmark.json'

const referenceData = personas.referenceData as FactorsResponse
const benchmark = benchmarkJson as unknown as BenchmarkResponse

function saved(id: number, inputs: ScenarioItem[], factorVersion = referenceData.factorVersion): SavedScenario {
  return {
    id,
    name: `Scenario ${id}`,
    createdAt: '2026-12-31T00:00:00.000Z',
    updatedAt: '2026-12-31T00:00:00.000Z',
    inputs,
    // 故意放一个错误的旧结果：对比图不能直接使用它
    result: { totalKg: 1, byCategory: { food: 1, transport: 0, home: 0, items: 0 }, factorVersion }
  }
}

const car: ScenarioItem = { factorId: 'car', quantity: 1000, unit: 'km' }
const beef: ScenarioItem = { factorId: 'beef', quantity: 10, unit: 'kg' }

describe('F5 comparison entries', () => {
  it('recalculates with the current factors instead of using the saved result', () => {
    const entry = toComparisonEntry(saved(1, [car, beef], 'old-version'), referenceData)!

    // 手算：1000 × 0.16272 + 10 × 99.48 = 162.72 + 994.8 = 1157.52
    expect(entry.result.totalKgCO2e).toBeCloseTo(1157.52, 6)
    expect(entry.result.factorVersion).toBe(referenceData.factorVersion)
    expect(entry.savedFactorVersion).toBe('old-version')
  })

  it('leaves out empty scenarios and unknown factors', () => {
    const unknown: ScenarioItem = { factorId: 'removed', quantity: 1, unit: 'kg' }

    expect(toComparisonEntry(saved(1, []), referenceData)).toBeNull()
    expect(toComparisonEntry(saved(1, [car, unknown]), referenceData)).toBeNull()
  })
})

describe('F5 selection limit', () => {
  it('cannot add a fifth scenario', () => {
    expect(toggleSelection([1, 2, 3], 4)).toEqual([1, 2, 3, 4])
    expect(toggleSelection([1, 2, 3, 4], 5)).toEqual([1, 2, 3, 4])
  })

  it('can remove a scenario when four are selected', () => {
    expect(toggleSelection([1, 2, 3, 4], 2)).toEqual([1, 3, 4])
  })
})

describe('F5 chart data', () => {
  const entries = [saved(1, [car, beef]), saved(2, [car])]
    .map(scenario => toComparisonEntry(scenario, referenceData)!)

  it('uses the engine output for every bar segment', () => {
    const datasets = toDatasets(entries)

    expect(datasets.map(d => d.label)).toEqual(['Food', 'Transport', 'Home', 'Items'])
    expect(datasets[0]!.data[0]).toBeCloseTo(994.8, 6)
    expect(datasets[1]!.data[0]).toBeCloseTo(162.72, 6)
    entries.forEach((entry, index) => {
      const barTotal = datasets.reduce((sum, dataset) => sum + dataset.data[index]!, 0)
      expect(barTotal).toBeCloseTo(entry.result.totalKgCO2e, 6)
    })
  })

  it('makes room for the reference line', () => {
    const reference = calculateReference(benchmark, referenceData)!

    expect(axisMaximum(entries, reference)).toBeCloseTo(6494.05, 1)
    expect(axisMaximum(entries, null)).toBeCloseTo(1157.52, 6)
  })
})

describe('F5 chart scale', () => {
  const entry = (km: number) => [toComparisonEntry(
    { id: 1, name: 'x', createdAt: '', updatedAt: '', inputs: [{ factorId: 'car', quantity: km, unit: 'km' }], result: null },
    referenceData
  )!]
  const reference = calculateReference(benchmark, referenceData)

  it.each([
    [1000, true], // 162.72 kg
    [40000, false], // 6508.8 kg，已经比参考值 6494.05 高
    [0, false]
  ])('car %s km: can zoom to the bars is %s', (km, expected) => {
    expect(canFitToBars(entry(km), reference)).toBe(expected)
  })

  it('needs a reference', () => {
    expect(canFitToBars(entry(1), null)).toBe(false)
  })
})

describe('F5 reference value', () => {
  it('is calculated from the published benchmark inputs', () => {
    expect(calculateReference(benchmark, referenceData)!.totalKgCO2e).toBeCloseTo(6494.05, 1)
  })

  it('is not available when the factor versions differ', () => {
    expect(calculateReference({ ...benchmark, factorVersion: 'other' }, referenceData)).toBeNull()
    expect(calculateReference(null, referenceData)).toBeNull()
  })
})

describe('F5 summary below the chart', () => {
  const entry = (id: number, inputs: ScenarioItem[]) => toComparisonEntry(
    { id, name: `S${id}`, createdAt: '', updatedAt: '', inputs, result: null },
    referenceData
  )!
  // 手算：10 kg 牛肉 994.8；5 kg 牛肉 497.4 + 开车 1000 km 162.72 = 660.12
  const high = entry(1, [{ factorId: 'beef', quantity: 10, unit: 'kg' }])
  const low = entry(2, [{ factorId: 'beef', quantity: 5, unit: 'kg' }, { factorId: 'car', quantity: 1000, unit: 'km' }])
  const zero = entry(3, [{ factorId: 'beef', quantity: 0, unit: 'kg' }])

  it('shows how much more each scenario emits than the lowest one', () => {
    const [first, second] = summarize([high, low])
    expect(first!.extraKg).toBeCloseTo(334.68, 6)
    expect(first!.top).toEqual({ label: 'Food', percent: 100 })
    expect(second!.extraKg).toBe(0)
    // 497.4 / 660.12 = 75.35%
    expect(second!.top!.percent).toBeCloseTo(75.35, 2)
    expect(summarize([zero])[0]!.top).toBeNull()
  })

  it('names the lowest and the highest scenario', () => {
    const result = extremes([high, low])!
    expect(result.lowest.id).toBe(2)
    expect(result.highest.id).toBe(1)
    expect(result.differenceKg).toBeCloseTo(334.68, 6)
    // -334.68 / 994.8 = -33.64%
    expect(result.percent).toBeCloseTo(-33.64, 2)
  })

  it('has no verdict for one scenario or equal totals', () => {
    expect(extremes([])).toBeNull()
    expect(extremes([high])).toBeNull()
    expect(extremes([high, { ...high, id: 9 }])).toBeNull()
    expect(extremes([zero, { ...zero, id: 9 }])).toBeNull()
  })
})
