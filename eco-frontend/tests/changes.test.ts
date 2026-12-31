// 文件说明：What changed 测试：活动合并、增加、删除、单位换算，以及差值之和等于总差值。

import { describe, expect, it } from 'vitest'
import { calculateScenario } from '../src/engine/calculate'
import { activityChanges, categoryDifferences } from '../src/engine/changes'
import type { FactorsResponse, ScenarioItem } from '../src/engine/types'
import personas from './fixtures/personas.json'

const referenceData = personas.referenceData as FactorsResponse
const run = (items: ScenarioItem[]) => calculateScenario(items, referenceData)
const compare = (before: ScenarioItem[], after: ScenarioItem[]) =>
  activityChanges(run(before), run(after), referenceData.factors)
    .map(({ factor, from, to, differenceKg }) => ({ id: factor.id, from, to, kg: Number(differenceKg.toFixed(4)) }))

describe('What changed', () => {
  it('lists changed, added and removed activities, largest effect first', () => {
    // 手算：牛肉 (10−30)×99.48 = −1989.6；汽车 −1000×0.16272 = −162.72；火车 +1000×0.03546 = 35.46
    expect(compare(
      [
        { factorId: 'car', quantity: 1000, unit: 'km' },
        { factorId: 'beef', quantity: 30, unit: 'kg' },
        { factorId: 'electricity', quantity: 1500, unit: 'kWh' }
      ],
      [
        { factorId: 'rail', quantity: 1000, unit: 'passenger.km' },
        { factorId: 'beef', quantity: 10, unit: 'kg' },
        { factorId: 'electricity', quantity: 1500, unit: 'kWh' }
      ]
    )).toEqual([
      { id: 'beef', from: 30, to: 10, kg: -1989.6 },
      { id: 'car', from: 1000, to: null, kg: -162.72 },
      { id: 'rail', from: null, to: 1000, kg: 35.46 }
    ])
  })

  it('merges rows of the same activity and different units before comparing', () => {
    expect(compare(
      [{ factorId: 'beef', quantity: 0.5, unit: 'kg' }, { factorId: 'beef', quantity: 500, unit: 'g' }],
      [{ factorId: 'beef', quantity: 1, unit: 'kg' }]
    )).toEqual([])
    expect(compare(
      [{ factorId: 'beef', quantity: 0.5, unit: 'kg' }, { factorId: 'beef', quantity: 500, unit: 'g' }],
      [{ factorId: 'beef', quantity: 2000, unit: 'g' }]
    )).toEqual([{ id: 'beef', from: 1, to: 2, kg: 99.48 }])
  })

  it('keeps an entered 0 apart from an activity that is not there', () => {
    const before: ScenarioItem[] = [{ factorId: 'car', quantity: 1000, unit: 'km' }]
    expect(compare(before, [{ factorId: 'car', quantity: 0, unit: 'km' }])[0]!.to).toBe(0)
    expect(compare(before, [])[0]!.to).toBeNull()
  })

  it('adds up to the difference between the totals', () => {
    const results = personas.personas.map(persona => run(persona.scenario as ScenarioItem[]))
    for (const before of results) {
      for (const after of results) {
        const total = after.totalKgCO2e - before.totalKgCO2e
        const activities = activityChanges(before, after, referenceData.factors)
        const categories = Object.values(categoryDifferences(before, after))
        expect(activities.reduce((sum, change) => sum + change.differenceKg, 0)).toBeCloseTo(total, 4)
        expect(categories.reduce((sum, kg) => sum + kg, 0)).toBeCloseTo(total, 4)
      }
    }
  })
})
