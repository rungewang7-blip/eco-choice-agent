// 文件说明：Iteration 2 增量 B 测试：检查“怎么算的”说明文字，以及编辑器里显示了因子来源。

/* @vitest-environment jsdom */

import { mount, flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ScenarioEditor from '../src/ScenarioEditor.vue'
import { explainItem } from '../src/engine/format'
import type { Factor, FactorsResponse } from '../src/engine/types'

const bus: Factor = {
  id: 'bus',
  category: 'transport',
  activity: 'Average local bus',
  unit: 'passenger.km',
  kgCO2ePerUnit: 0.10385,
  source: 'DESNZ 2025',
  sourceYear: 2025,
  sourceUrl: 'https://www.gov.uk/example',
  factorVersion: '2026-10-f1'
}

describe('explainItem', () => {
  it('shows quantity, factor and result', () => {
    const text = explainItem(
      { factorId: 'bus', category: 'transport', quantity: 10, unit: 'passenger.km', kgCO2e: 1.0385 },
      bus
    )
    expect(text).toBe(
      'Average local bus: 10 passenger.km × 0.10385 kgCO₂e/passenger.km = 1.04 kgCO₂e'
    )
  })

  it('formats the result the same way as the results panel', () => {
    const text = explainItem(
      { factorId: 'bus', category: 'transport', quantity: 0.01, unit: 'passenger.km', kgCO2e: 0.0010385 },
      bus
    )
    expect(text.endsWith('= 0.001 kgCO₂e')).toBe(true)
  })
})

describe('ScenarioEditor explanation', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('lists each activity with its source link', async () => {
    const referenceData: FactorsResponse = { factorVersion: '2026-10-f1', factors: [bus] }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => referenceData }))
    const wrapper = mount(ScenarioEditor)
    await flushPromises()

    // 没有活动时不显示说明区。
    expect(wrapper.find('details.explain').exists()).toBe(false)

    const add = wrapper.findAll('button').find(b => b.text() === 'Add activity')
    await add!.trigger('click')
    await wrapper.find('input').setValue('10')

    const details = wrapper.find('details.explain')
    expect(details.text()).toContain('How is this calculated?')
    expect(details.text()).toContain('10 passenger.km × 0.10385 kgCO₂e/passenger.km = 1.04 kgCO₂e')
    expect(details.text()).toContain('Source: DESNZ 2025 (2025)')

    // 逐步过程：填的数量、查到的因子、相乘、加总
    const steps = details.findAll('p.step').map(step => step.text())
    expect(steps[0]).toContain('10 passenger.km')
    expect(steps[1]).toContain('0.10385 per passenger.km')
    expect(steps[2]).toContain('10 × 0.10385 = 1.04 kg CO₂e')
    expect(steps[3]).toContain('1.04 kg CO₂e')

    // 展开后开始播放
    expect(details.find('.playing').exists()).toBe(false)
    ;(details.element as HTMLDetailsElement).open = true
    await details.trigger('toggle')
    expect(details.find('.playing').exists()).toBe(true)
    // 播完后停止，再点 Replay 重新播放
    await details.find('.sum').trigger('animationend')
    expect(details.find('.playing').exists()).toBe(false)
    await details.find('.replay').trigger('click')
    expect(details.find('.playing').exists()).toBe(true)

    const link = details.find('a')
    expect(link.attributes('href')).toBe('https://www.gov.uk/example')
    expect(link.attributes('target')).toBe('_blank')
    expect(link.attributes('rel')).toBe('noopener noreferrer')
  })
})
