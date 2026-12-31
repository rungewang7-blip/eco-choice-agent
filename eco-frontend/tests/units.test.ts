// 文件说明：F6 测试：单位换算、按 g/ml/个数计算，以及编辑器里的单位和来源。预期值都是手算的。

/* @vitest-environment jsdom */

import { readFileSync } from 'node:fs'
import { mount, flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ScenarioEditor from '../src/ScenarioEditor.vue'
import { calculateScenario } from '../src/engine/calculate'
import { explainItem } from '../src/engine/format'
import { suggestReductions } from '../src/engine/suggestions'
import { convertQuantity, unitsFor } from '../src/engine/units'
import type { Factor, FactorsResponse, InputUnit } from '../src/engine/types'
// 直接读后端真实的因子表，确认牛奶和鸡蛋真的在里面
import benchmark from '../../data/benchmark.json'

const csv = readFileSync('../data/factors.csv', 'utf-8')
const [header, ...lines] = csv.replace(/^\uFEFF/, '').trim().split(/\r?\n/).map(line => line.split(','))
const factors = lines.map(values => {
  const row = Object.fromEntries(header!.map((key, i) => [key, values[i]]))
  return { ...row, kgCO2ePerUnit: Number(row.kgCO2ePerUnit), sourceYear: Number(row.sourceYear) }
}) as unknown as Factor[]
const referenceData: FactorsResponse = { factorVersion: factors[0]!.factorVersion, factors }
const factor = (id: string) => factors.find(f => f.id === id)!

const food = (factorId: string, quantity: number, unit: InputUnit) =>
  calculateScenario([{ factorId, quantity, unit }], referenceData).categoryTotals.food

describe('F6 calculation', () => {
  it('adds 0.2 × factor for 200 g beef', () => {
    // 0.2 × 99.48 = 19.896
    expect(food('beef', 200, 'g')).toBeCloseTo(19.896, 9)
    expect(food('beef', 200, 'g')).toBeCloseTo(food('beef', 0.2, 'kg'), 9)
  })

  it('converts ml of milk and a count of eggs', () => {
    // 1.03 × 3.15 = 3.2445；10 × 0.058 × 4.67 = 2.7086
    expect(food('milk', 1000, 'ml')).toBeCloseTo(3.2445, 9)
    expect(food('eggs', 10, 'count')).toBeCloseTo(2.7086, 9)
  })

  it('rejects units that do not fit the item', () => {
    expect(() => food('beef', 1, 'ml')).toThrow('Wrong unit')
    expect(() => food('milk', 1, 'count')).toThrow('Wrong unit')
    expect(() => food('beef', 1, 'km')).toThrow('Wrong unit')
    expect(() => food('car', 1, 'g')).toThrow('Wrong unit')
  })

  it('shows the converted amount in the explanation', () => {
    const [item] = calculateScenario([{ factorId: 'beef', quantity: 200, unit: 'g' }], referenceData).items
    expect(explainItem(item!, factor('beef')))
      .toBe('Beef (beef herd): 200 g (0.2 kg) × 99.48 kgCO₂e/kg = 19.9 kgCO₂e')
  })

  it('keeps grams when suggesting another food', () => {
    const [suggestion] = suggestReductions([{ factorId: 'beef', quantity: 200, unit: 'g' }], referenceData)
    // 0.2 × (99.48 − 3.16) = 19.264
    expect(suggestion!.savingKg).toBeCloseTo(19.264, 9)
    expect(suggestion!.unit).toBe('g')
  })
})

describe('F6 units', () => {
  it('offers only the units that fit', () => {
    expect(unitsFor(factor('beef'))).toEqual(['kg', 'g'])
    expect(unitsFor(factor('milk'))).toEqual(['ml', 'kg', 'g'])
    expect(unitsFor(factor('eggs'))).toEqual(['count', 'kg', 'g'])
    expect(unitsFor(factor('car'))).toEqual(['km'])
  })

  it('keeps the same amount when the unit changes', () => {
    expect(convertQuantity(0.2, 'kg', 'g', factor('beef'))).toBe(200)
    expect(convertQuantity(200, 'g', 'kg', factor('beef'))).toBe(0.2)
    expect(convertQuantity(10, 'count', 'g', factor('eggs'))).toBe(580)
    expect(convertQuantity(NaN, 'kg', 'g', factor('beef'))).toBeNaN()
  })

  it('publishes the reference with the current factor version', () => {
    expect(benchmark.factorVersion).toBe(referenceData.factorVersion)
  })
})

describe('F6 ScenarioEditor', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  async function open() {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => referenceData })))
    const wrapper = mount(ScenarioEditor)
    await flushPromises()
    await wrapper.findAll('button').find(b => b.text() === 'Add activity')!.trigger('click')
    return wrapper
  }

  it('converts the quantity when the unit changes and saves the chosen unit', async () => {
    const wrapper = await open()
    await wrapper.find('select').setValue('beef')
    await wrapper.find('input').setValue('0.2')
    await wrapper.find('.unit select').setValue('g')

    expect(wrapper.find<HTMLInputElement>('input').element.value).toBe('200')
    expect(wrapper.text()).toContain('Total: 19.9 kgCO₂e')
    const saved = wrapper.emitted('change')!.at(-1)![0]
    expect(saved).toEqual([{ factorId: 'beef', quantity: 200, unit: 'g' }])
    wrapper.unmount()
  })

  it('uses a unit that fits after picking another item', async () => {
    const wrapper = await open()
    const unit = () => wrapper.find<HTMLSelectElement>('.unit select').element.value
    await wrapper.find('select').setValue('beef')
    await wrapper.find('.unit select').setValue('g')
    await wrapper.find('select').setValue('rice')
    expect(unit()).toBe('g')
    await wrapper.find('select').setValue('eggs')
    expect(unit()).toBe('count')
    expect(wrapper.find('.source').text()).toContain('1 egg = 58 g (assumed')
    await wrapper.find('select').setValue('milk')
    expect(unit()).toBe('ml')

    await wrapper.find('select').setValue('car')
    expect(wrapper.find('.unit').exists()).toBe(false)
    expect(wrapper.text()).toContain('Quantity per year (km)')
    wrapper.unmount()
  })

  it.each(factors.map(f => f.id))('shows the source of %s in its row', async id => {
    const wrapper = await open()
    await wrapper.find('select').setValue(id)
    const source = wrapper.find('.activity-row .source')
    expect(source.text()).toContain(`Source: ${factor(id).source}`)
    expect(source.find('a').attributes('href')).toBe(factor(id).sourceUrl)
    wrapper.unmount()
  })
})
