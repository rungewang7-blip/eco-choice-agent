// 文件说明：Iteration 2 增量 C 测试：参考场景换算、与参考值对比，以及编辑器中的对比区。
// 预期值来自 personas.json 中手算的 benchmark-resident（6494.05 kg/年）。

/* @vitest-environment jsdom */

import { mount, flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ScenarioEditor from '../src/ScenarioEditor.vue'
import { benchmarkToScenario, compareWithReference } from '../src/engine/benchmark'
import { calculateScenario } from '../src/engine/calculate'
import type { BenchmarkResponse, CalculationResult, FactorsResponse } from '../src/engine/types'
import personas from './fixtures/personas.json'
// 直接读后端真实的 data/benchmark.json：数据一旦改动，这里的预期值就会提醒我们重新手算。
import benchmarkJson from '../../data/benchmark.json'

const referenceData = personas.referenceData as FactorsResponse
const benchmark = benchmarkJson as unknown as BenchmarkResponse

function totals(total: number): CalculationResult {
  return {
    factorVersion: '2026-10-f1',
    items: [],
    categoryTotals: { food: 0, transport: 0, home: 0, items: 0 },
    totalKgCO2e: total
  }
}

describe('benchmarkToScenario', () => {
  it('reproduces the hand-calculated benchmark resident', () => {
    const result = calculateScenario(
      benchmarkToScenario(benchmark.scenario.inputs, referenceData),
      referenceData
    )

    expect(result.totalKgCO2e).toBeCloseTo(6494.05, 1)
    expect(result.categoryTotals.food).toBeCloseTo(4668.35, 1)
    expect(result.categoryTotals.transport).toBeCloseTo(748.51, 1)
    expect(result.categoryTotals.home).toBeCloseTo(1070.46, 1)
    expect(result.categoryTotals.items).toBeCloseTo(6.73, 1)
  })

  it('splits home energy by household size', () => {
    const items = benchmarkToScenario(benchmark.scenario.inputs, referenceData)

    expect(items.find(i => i.factorId === 'electricity')?.quantity).toBeCloseTo(4513 / 3, 6)
    expect(items.find(i => i.factorId === 'gas')?.quantity).toBeCloseTo(4212, 6)
  })

  it('rejects an unknown diet and an invalid household size', () => {
    const inputs = benchmark.scenario.inputs

    expect(() => benchmarkToScenario({ ...inputs, diet: 'vegan' }, referenceData)).toThrow('Unsupported diet')
    expect(() => benchmarkToScenario({ ...inputs, householdSize: 0 }, referenceData)).toThrow('Invalid household size')
  })
})

describe('compareWithReference', () => {
  it('returns difference and percent against the reference', () => {
    // 手算：(3000 - 6000) / 6000 = -50%
    expect(compareWithReference(totals(3000), totals(6000))).toEqual({ differenceKg: -3000, percent: -50 })
  })

  it('returns null when the reference total is zero', () => {
    expect(compareWithReference(totals(10), totals(0))).toBeNull()
  })
})

describe('ScenarioEditor reference comparison', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function stubApi(benchmarkData: unknown) {
    const fetchMock = vi.fn(async (url: string) => ({
      ok: true,
      json: async () => (url === '/benchmark' ? benchmarkData : referenceData)
    }))
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
  }

  async function enterBeef(kg: string) {
    const wrapper = mount(ScenarioEditor)
    await flushPromises()
    const add = wrapper.findAll('button').find(b => b.text() === 'Add activity')
    await add!.trigger('click')
    await wrapper.find('select').setValue('beef')
    await wrapper.find('input').setValue(kg)
    return wrapper
  }

  it('shows the user total against the reference resident', async () => {
    const fetchMock = stubApi(benchmark)
    const wrapper = await enterBeef('10')
    const text = wrapper.find('.reference').text()

    // 手算：10 kg × 99.48 = 994.8；(994.8 - 6494.05) / 6494.05 ≈ -84.7% → 85% lower
    expect(text).toContain('85% lower than')
    expect(text).toContain('6,494.05 kgCO₂e per person per year')
    expect(text).toContain('Food: you 994.8 · reference 4,668.35')
    expect(text).toContain('not a national average')

    // 两次请求都是不带请求体的 GET，用户场景没有被发送。
    expect(fetchMock).toHaveBeenCalledWith('/benchmark')
    expect(fetchMock).toHaveBeenCalledWith('/factors')
    for (const call of fetchMock.mock.calls) {
      expect(call).toHaveLength(1)
    }
    wrapper.unmount()
  })

  it('hides the comparison when the factor versions differ', async () => {
    stubApi({ ...benchmark, factorVersion: 'other-version' })
    const wrapper = await enterBeef('10')

    expect(wrapper.text()).toContain('Total: 994.8 kgCO₂e')
    expect(wrapper.find('.reference').exists()).toBe(false)
    wrapper.unmount()
  })

  it('keeps the calculator working when /benchmark fails', async () => {
    const fetchMock = stubApi(benchmark)
    fetchMock.mockImplementation(async (url: string) => (
      url === '/benchmark'
        ? { ok: false, json: async () => ({}) }
        : { ok: true, json: async () => referenceData }
    ))
    const wrapper = await enterBeef('10')

    expect(wrapper.text()).toContain('Total: 994.8 kgCO₂e')
    expect(wrapper.find('.reference').exists()).toBe(false)
    wrapper.unmount()
  })
})
