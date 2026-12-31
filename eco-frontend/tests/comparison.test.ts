// 文件说明：F5 规则测试：重新计算、最多 4 个场景、图表数据和基准值。
import { describe, expect, it } from 'vitest'
import { calculateReference } from '../src/engine/benchmark'
import {
  axisMaximum,
  canFitToBars,
  chartLabel,
  compareWithBaseline,
  keyFinding,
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

describe('F5 chart labels', () => {
  it('wraps long names and marks the baseline', () => {
    expect(chartLabel('Plan 1', false)).toEqual(['Plan 1'])
    expect(chartLabel('Take the train', true)).toEqual(['Take the', 'train', '(Baseline)'])
    expect(chartLabel('Less red meat every single week', false)).toEqual(['Less red', 'meat every …'])
    expect(chartLabel('Supercalifragilistic', false)).toEqual(['Supercalifr…'])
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

  const kind = (entries: ReturnType<typeof entry>[], baselineId: number | null) =>
    keyFinding(compareWithBaseline(entries, baselineId))?.kind

  it('measures every difference against the chosen baseline', () => {
    // 660.12 - 994.8 = -334.68，占 994.8 的 -33.64%；反过来是 +50.70%
    const [first, second] = compareWithBaseline([high, low], 1)
    expect(first).toMatchObject({ isBaseline: true, differenceKg: 0, percent: 0, isLowest: false })
    expect(second!.differenceKg).toBeCloseTo(-334.68, 6)
    expect(second!.percent).toBeCloseTo(-33.64, 2)
    expect(second!.isLowest).toBe(true)
    // 497.4 / 660.12 = 75.35%
    expect(second!.top).toMatchObject({ label: 'Food' })
    expect(second!.top!.percent).toBeCloseTo(75.35, 2)

    const reversed = compareWithBaseline([high, low], 2)
    expect(reversed[0]!.differenceKg).toBeCloseTo(334.68, 6)
    expect(reversed[0]!.percent).toBeCloseTo(50.70, 2)
  })

  it('falls back to the first scenario when the baseline is not selected', () => {
    expect(compareWithBaseline([high, low], null)[0]!.isBaseline).toBe(true)
    expect(compareWithBaseline([high, low], 99)[0]!.isBaseline).toBe(true)
    expect(compareWithBaseline([], 1)).toEqual([])
  })

  it('never calls an all-zero scenario the lowest', () => {
    const rows = compareWithBaseline([high, zero], 1)
    expect(rows.map(row => row.isLowest)).toEqual([false, false])
    expect(kind([high, zero], 1)).toBe('incomplete')
    // 有另一个完整的场景时，最低的是它，不是 0
    const foodOnly = entry(4, [{ factorId: 'beef', quantity: 1, unit: 'kg' }])
    expect(compareWithBaseline([high, zero, foodOnly], 1).map(row => row.isLowest)).toEqual([false, false, true])
  })

  it('treats a category without activities as missing, but an entered 0 as a real 0', () => {
    // low 有交通，high 没有任何交通活动
    const noTransport = entry(5, [{ factorId: 'beef', quantity: 1, unit: 'kg' }])
    const zeroTransport = entry(6, [{ factorId: 'beef', quantity: 1, unit: 'kg' }, { factorId: 'car', quantity: 0, unit: 'km' }])
    const rows = compareWithBaseline([low, noTransport, zeroTransport], 2)
    expect(rows.map(row => row.missing)).toEqual([[], ['Transport'], []])
    expect(rows.map(row => row.isLowest)).toEqual([false, false, true])
    expect(kind([low, noTransport], 2)).toBe('incomplete')
  })

  it('shows no percentage against a baseline of 0', () => {
    const rows = compareWithBaseline([zero, high], 3)
    expect(rows[1]!.differenceKg).toBeCloseTo(994.8, 6)
    expect(rows[1]!.percent).toBeNull()
    expect(kind([zero, high], 3)).toBe('zeroBaseline')
  })

  it('distinguishes equal scenarios, a lowest baseline and a reduction', () => {
    const inGrams = entry(7, [{ factorId: 'beef', quantity: 10000, unit: 'g' }])
    expect(kind([high], null)).toBe('single')
    expect(kind([high, inGrams], 1)).toBe('same')
    expect(compareWithBaseline([high, inGrams], 1)[1]!.differenceKg).toBe(0)
    expect(kind([high, low], 1)).toBe('reduction')
    expect(kind([low, { ...low, id: 8, result: { ...low.result, totalKgCO2e: 700 } }], 2)).toBe('baselineLowest')
    expect(keyFinding([])).toBeNull()
  })
})
