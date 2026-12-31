// 文件说明：Iteration 2 增量 D（F9 简化版）测试：规则式减排建议。预期值都是手算的。

/* @vitest-environment jsdom */

import { mount, flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ScenarioEditor from '../src/ScenarioEditor.vue'
import { suggestReductions } from '../src/engine/suggestions'
import type { FactorsResponse, ScenarioItem } from '../src/engine/types'
import personas from './fixtures/personas.json'

const referenceData = personas.referenceData as FactorsResponse

const scenario: ScenarioItem[] = [
  { factorId: 'car', quantity: 3000, unit: 'km' },
  { factorId: 'beef', quantity: 20, unit: 'kg' },
  { factorId: 'flight', quantity: 1000, unit: 'passenger.km' },
  { factorId: 'chicken', quantity: 10, unit: 'kg' }
]

describe('suggestReductions', () => {
  it('returns the top 3 savings, best rule per activity', () => {
    const result = suggestReductions(scenario, referenceData)

    // 手算：
    // 牛肉→豆腐 20 × (99.48 − 3.16) = 1926.4（比牛肉→鸡肉 1792.2 多，所以选豆腐）
    // 开车→火车 3000 × (0.16272 − 0.03546) = 381.78（比开车→公交 176.61 多）
    // 飞机→火车 1000 × (0.12576 − 0.03546) = 90.3
    // 鸡肉→豆腐 10 × (9.87 − 3.16) = 67.1，排第 4，被截掉
    expect(result.map(s => s.rule.to)).toEqual(['tofu', 'rail', 'rail'])
    expect(result.map(s => s.index)).toEqual([1, 0, 2])
    expect(result[0]!.savingKg).toBeCloseTo(1926.4, 6)
    expect(result[1]!.savingKg).toBeCloseTo(381.78, 6)
    expect(result[2]!.savingKg).toBeCloseTo(90.3, 6)
  })

  it('respects a custom limit', () => {
    expect(suggestReductions(scenario, referenceData, 4)).toHaveLength(4)
  })

  it('gives no suggestion when no rule applies or nothing is saved', () => {
    expect(suggestReductions([], referenceData)).toEqual([])
    expect(suggestReductions([{ factorId: 'electricity', quantity: 100, unit: 'kWh' }], referenceData)).toEqual([])
    expect(suggestReductions([{ factorId: 'beef', quantity: 0, unit: 'kg' }], referenceData)).toEqual([])
  })

  it('skips a rule whose target factor is missing', () => {
    const withoutRail: FactorsResponse = {
      ...referenceData,
      factors: referenceData.factors.filter(f => f.id !== 'rail')
    }
    const result = suggestReductions([{ factorId: 'car', quantity: 3000, unit: 'km' }], withoutRail)

    expect(result.map(s => s.rule.to)).toEqual(['bus'])
    expect(result[0]!.savingKg).toBeCloseTo(176.61, 6)
  })
})

describe('ScenarioEditor suggestions', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('shows the suggestions for the entered scenario', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => referenceData })))
    const wrapper = mount(ScenarioEditor)
    await flushPromises()

    const add = wrapper.findAll('button').find(b => b.text() === 'Add activity')
    await add!.trigger('click')
    await wrapper.find('select').setValue('beef')
    await wrapper.find('input').setValue('20')

    const items = wrapper.findAll('.suggestions li')
    expect(items).toHaveLength(1)
    expect(items[0]!.text()).toContain('Eat tofu instead of beef (20 kg): save 1,926.4 kgCO₂e')
    wrapper.unmount()
  })
})
