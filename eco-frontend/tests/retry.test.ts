// 文件说明：遗留问题的回归测试：断网后可以重试、差距文字不误导、每个结果旁都有免责声明。

/* @vitest-environment jsdom */

import { mount, flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ScenarioEditor from '../src/ScenarioEditor.vue'
import ScenarioComparison from '../src/ScenarioComparison.vue'
import { DISCLAIMER, describeDifference } from '../src/engine/format'
import type { ScenarioItem } from '../src/engine/types'
import personas from './fixtures/personas.json'
import benchmark from '../../data/benchmark.json'

vi.mock('chart.js', () => ({
  Chart: class { static register() {} destroy() {} scales = { y: { max: 1 } } },
  BarController: {}, BarElement: {}, CategoryScale: {}, LinearScale: {}, Legend: {}, Tooltip: {}
}))

const inputs: ScenarioItem[] = [{ factorId: 'beef', quantity: 10, unit: 'kg' }]
const scenario = { id: 1, name: 'Plan', createdAt: '', updatedAt: '', inputs, result: null }

describe.each([
  ['ScenarioEditor', () => mount(ScenarioEditor, { props: { initialItems: inputs } })],
  ['ScenarioComparison', () => mount(ScenarioComparison, { props: { scenarios: [scenario] } })]
])('%s after a network failure', (_name, open) => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('loads the factors when the user tries again', async () => {
    let online = false
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (!online) throw new TypeError('Failed to fetch')
      return { ok: true, json: async () => url === '/factors' ? personas.referenceData : benchmark }
    }))
    const wrapper = open()
    await flushPromises()
    expect(wrapper.find('[role="alert"]').text()).toBe('Failed to load carbon factors')

    online = true
    await wrapper.findAll('button').find(b => b.text() === 'Try again')!.trigger('click')
    await flushPromises()

    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Try again')
    expect(wrapper.text()).toContain('994.8')
    expect(wrapper.text()).toContain('6,494.05')
    expect(wrapper.text()).toContain(DISCLAIMER)
    wrapper.unmount()
  })
})

describe('describeDifference', () => {
  it.each([
    [-99.8, 'more than 99% lower than'],
    [-100, '100% lower than'],
    [-84.7, '85% lower than'],
    [-0.4, 'about the same as'],
    [0.4, 'about the same as'],
    [100, '100% higher than'],
    [41.3, '41% higher than']
  ])('%s → %s', (percent, text) => {
    expect(describeDifference(percent)).toBe(text)
  })
})
