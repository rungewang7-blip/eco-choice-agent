// 文件说明：F5 界面测试：勾选、数量限制、说明文字，以及交给 Chart.js 的数据。

/* @vitest-environment jsdom */

import { mount, flushPromises } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ScenarioComparison from '../src/ScenarioComparison.vue'
import type { SavedScenario, ScenarioItem } from '../src/engine/types'
import personas from './fixtures/personas.json'
import benchmark from '../../data/benchmark.json'

// jsdom 不能画 canvas，所以换成一个只记录配置的假 Chart。
const { charts } = vi.hoisted(() => ({ charts: [] as any[] }))
vi.mock('chart.js', () => ({
  Chart: class {
    static register() {}
    destroy() {}
    update() {}
    draw() {}
    // 假装点中了第二根柱子
    getElementsAtEventForMode() { return [{ index: 1 }] }
    options: any
    constructor(_canvas: unknown, config: any) {
      this.options = config.options
      charts.push(config)
    }
    // 真实的 Chart.js 会取整到刻度；这里直接返回要求的最大值
    get scales() { return { y: { max: this.options.scales.y.suggestedMax } } }
  },
  BarController: {}, BarElement: {}, CategoryScale: {}, LinearScale: {}, Legend: {}, Tooltip: {}
}))

const version = personas.referenceData.factorVersion
let fetchMock: ReturnType<typeof vi.fn>
let wrapper: VueWrapper<any>

function saved(id: number, kmPerYear: number | null, factorVersion = version): SavedScenario {
  const inputs: ScenarioItem[] = kmPerYear === null
    ? []
    : [{ factorId: 'car', quantity: kmPerYear, unit: 'km' }]
  return {
    id,
    name: `Plan ${id}`,
    createdAt: '',
    updatedAt: '',
    inputs,
    result: kmPerYear === null
      ? null
      : { totalKg: 0, byCategory: { food: 0, transport: 0, home: 0, items: 0 }, factorVersion }
  }
}

async function show(scenarios: SavedScenario[]) {
  wrapper = mount(ScenarioComparison, { props: { scenarios } })
  await flushPromises()
}

const boxes = () => wrapper.findAll<HTMLInputElement>('fieldset input[type="checkbox"]')
const checked = () => boxes().map(box => box.element.checked)
const lastChart = () => charts[charts.length - 1]

// 让插件在假的坐标轴上画一次，返回它使用的刻度值。
function drawnReferenceValue() {
  const getPixelForValue = vi.fn(() => 0)
  const ctx = new Proxy({}, { get: () => () => {}, set: () => true })
  lastChart().plugins[0].afterDatasetsDraw({
    ctx,
    chartArea: { left: 0, right: 100, top: 0 },
    scales: { y: { getPixelForValue } }
  })
  return (getPixelForValue.mock.calls as unknown[][])[0]![0]
}

beforeEach(() => {
  charts.length = 0
  sessionStorage.clear()
  fetchMock = vi.fn(async (url: string) => ({
    ok: true,
    json: async () => url === '/factors' ? personas.referenceData : benchmark
  }))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  wrapper.unmount()
  vi.unstubAllGlobals()
})

describe('F5 ScenarioComparison', () => {
  it('gives Chart.js the engine output and draws the line at the reference value', async () => {
    await show([saved(1, 10000), saved(2, 20000)])

    expect(lastChart().type).toBe('bar')
    expect(lastChart().options.scales.x.stacked).toBe(true)
    expect(lastChart().options.scales.y.stacked).toBe(true)
    expect(lastChart().data.labels).toEqual([['Plan 1', '(Baseline)'], ['Plan 2']])
    // 手算：10000 × 0.16272 = 1627.2；20000 × 0.16272 = 3254.4
    const transport = lastChart().data.datasets[1].data
    expect(transport[0]).toBeCloseTo(1627.2, 6)
    expect(transport[1]).toBeCloseTo(3254.4, 6)
    expect(drawnReferenceValue()).toBeCloseTo(6494.05, 1)
    expect(wrapper.find('table').text()).toContain('3,254.4')
  })

  it('zooms to the bars on a double click and back on the next one', async () => {
    // 1000 × 0.16272 = 162.72，远小于参考值 6494.05
    await show([saved(1, 1000)])
    const axis = () => lastChart().options.scales.y.suggestedMax
    const scale = () => wrapper.find('.scale').text()
    const click = (timeStamp: number) => {
      const event = new MouseEvent('click', { bubbles: true })
      Object.defineProperty(event, 'timeStamp', { value: timeStamp })
      wrapper.find('.chart').element.dispatchEvent(event)
      return flushPromises()
    }
    expect(axis()).toBeCloseTo(6494.05, 1)
    expect(wrapper.text()).toContain('Dashed line: 6,494.05 kgCO₂e')
    expect(scale()).toMatch(/0 – 6,494.*Zoom in/)

    // 单击、或两次点击相隔太久，都不切换
    await click(1000)
    await click(2000)
    expect(axis()).toBeCloseTo(6494.05, 1)

    await click(2200)
    expect(axis()).toBeCloseTo(162.72, 6)
    expect(wrapper.text()).toContain('Reference (above this chart): 6,494.05 kgCO₂e')
    expect(charts).toHaveLength(1)

    // 按钮和双击的作用相同
    expect(scale()).toMatch(/0 – 162\.72 kg.*Reset zoom/)
    await wrapper.find('.scale button').trigger('click')
    expect(axis()).toBeCloseTo(6494.05, 1)
  })

  it('offers no zoom when a bar is already higher than the reference', async () => {
    await show([saved(1, 50000)])
    expect(wrapper.find('.scale button').exists()).toBe(false)
  })

  it('shows the values of a clicked bar and forgets it when the scenario is unticked', async () => {
    await show([saved(1, 1000), saved(2, 2000)])
    expect(wrapper.find('.picked').text()).toContain('a bar to see its values')

    await wrapper.find('.chart').trigger('click')
    expect(wrapper.find('.picked').text()).toContain('Plan 2: 325.44 kg')
    expect(wrapper.find('.picked').text()).toContain('Transport 325.44')

    await boxes()[1]!.setValue(false)
    expect(wrapper.find('.picked').text()).toContain('a bar to see its values')
  })

  it('shows the reference line by default and can hide it', async () => {
    await show([saved(1, 1000)])
    const toggle = wrapper.find<HTMLInputElement>('.tools input')
    expect(toggle.element.checked).toBe(true)

    await toggle.setValue(false)
    expect(lastChart().options.scales.y.suggestedMax).toBeCloseTo(162.72, 6)
    expect(wrapper.text()).not.toContain('Dashed line')
    expect(wrapper.find('.scale button').exists()).toBe(false)

    await toggle.setValue(true)
    expect(drawnReferenceValue()).toBeCloseTo(6494.05, 1)
    expect(wrapper.text()).toContain('Dashed line: 6,494.05 kgCO₂e')
  })

  it('summarises the result and switches between chart and table', async () => {
    await show([saved(1, 1000), saved(2, 2000)])

    // 默认 Baseline 是第一个场景；它已经最低
    expect(wrapper.find('.finding').text()).toContain('Plan 1 is already the lowest')
    // 162.72 是 325.44 的一半
    const cards = () => wrapper.findAll('details.scenario').map(card => card.text().replace(/\s+/g, ' '))
    expect(cards()).toHaveLength(1)
    expect(cards()[0]).toMatch(/^Plan 2.*\+162\.72 kg.*100% higher/)

    // 换成 Plan 2：所有差值都改为相对 Plan 2
    await wrapper.find('.baseline-choice select').setValue(2)
    expect(wrapper.find('.finding').text()).toMatch(/Potential reduction\s*162\.72 kg CO₂e a year/)
    expect(wrapper.find('.finding').text()).toContain('Plan 1 would be 50% lower than your baseline, Plan 2.')
    expect(cards()).toHaveLength(1)
    expect(cards()[0]).toMatch(/^Plan 1 Lowest.*−162\.72 kg.*50% lower/)
    expect(cards()[0]).toMatch(/−162\.72 kg\s*2,000 → 1,000 km/)
    expect(wrapper.find('.differences').text()).toContain('Compared with Plan 2, 325.44 kg CO₂e a year.')

    // 顺序：场景选择 → 核心结论 → 图表 → 差异 → 数据依据
    const order = ['fieldset', '.finding', '.chart', '.differences', '.about']
    const elements = [...wrapper.element.querySelectorAll(order.join(','))]
    expect(elements.map(element => order.findIndex(selector => element.matches(selector)))).toEqual([0, 1, 2, 3, 4])

    const table = () => (wrapper.find('.table-wrap').element as HTMLElement).style.display
    expect(table()).toBe('none')
    const drawn = charts.length
    await wrapper.findAll('.views button')[1]!.trigger('click')
    expect(table()).toBe('')
    expect(charts).toHaveLength(drawn)
  })

  it('does not present an all-zero scenario as a reduction', async () => {
    await show([saved(1, 1000), saved(2, 0)])
    expect(wrapper.find('.finding').text()).toContain('No fair comparison yet')
    const card = wrapper.find('details.scenario').text()
    expect(card).toContain('Every amount is 0')
    expect(card).not.toContain('Lowest')
    expect(card).not.toContain('%')
  })

  it('uses the first remaining scenario when the baseline is unticked or deleted', async () => {
    await show([saved(1, 1000), saved(2, 2000), saved(3, 3000)])
    const baseline = () => wrapper.find<HTMLSelectElement>('.baseline-choice select').element.selectedOptions[0]!.text
    await wrapper.find('.baseline-choice select').setValue(3)
    expect(baseline()).toBe('Plan 3')
    await boxes()[2]!.trigger('change')
    expect(baseline()).toBe('Plan 1')
    await boxes()[2]!.trigger('change')
    expect(baseline()).toBe('Plan 3')
    await wrapper.setProps({ scenarios: [saved(1, 1000), saved(2, 2000)] })
    expect(baseline()).toBe('Plan 1')
  })

  it('selects four scenarios at most and disables the fifth', async () => {
    await show([1, 2, 3, 4, 5].map(id => saved(id, 1000)))

    expect(checked()).toEqual([true, true, true, true, false])
    expect(boxes()[4]!.element.disabled).toBe(true)

    await boxes()[0]!.setValue(false)
    expect(boxes()[4]!.element.disabled).toBe(false)

    await boxes()[4]!.setValue(true)
    expect(checked()).toEqual([false, true, true, true, true])
    expect(boxes()[0]!.element.disabled).toBe(true)
    expect(lastChart().data.labels).toEqual([['Plan 2', '(Baseline)'], ['Plan 3'], ['Plan 4'], ['Plan 5']])
  })

  it('remembers the selection and the baseline after a reload', async () => {
    const scenarios = [saved(1, 1000), saved(2, 2000), saved(3, 3000)]
    await show(scenarios)
    await boxes()[0]!.setValue(false)
    await wrapper.find('.baseline-choice select').setValue(3)

    wrapper.unmount()
    await show(scenarios)
    expect(checked()).toEqual([false, true, true])
    expect(wrapper.find('.differences').text()).toContain('Compared with Plan 3')
  })

  it('asks for a selection when nothing is ticked, and opens a scenario for editing', async () => {
    await show([saved(1, 1000), saved(2, 2000)])
    expect(wrapper.find('legend').text()).toContain('(2 selected)')
    await wrapper.find('.edit').trigger('click')
    expect(wrapper.emitted('edit')).toEqual([[2]])

    await boxes()[0]!.setValue(false)
    await boxes()[1]!.setValue(false)
    expect(wrapper.find('.empty').text()).toContain('No scenario selected')
  })

  it('explains why an empty scenario cannot be selected', async () => {
    await show([saved(1, null)])

    expect(boxes()[0]!.element.disabled).toBe(true)
    expect(wrapper.text()).toContain('no activities yet')
    expect(wrapper.text()).toContain('Nothing to compare yet')
    await wrapper.find('.empty button').trigger('click')
    expect(wrapper.emitted('edit')).toEqual([[1]])
    expect(charts).toHaveLength(0)
  })

  it('states the period, the meaning of the line and a changed factor version', async () => {
    await show([saved(1, 1000, 'old-version')])

    expect(wrapper.text()).toContain('Annual Emissions per Person (kg CO₂e)')
    expect(wrapper.text()).toContain('not a national average')
    expect(wrapper.text()).toContain('Plan 1 was saved with old-version and has been recalculated')
  })

  it('shows the bars without a line when the benchmark uses another factor version', async () => {
    fetchMock.mockImplementation(async (url: string) => ({
      ok: true,
      json: async () => url === '/factors'
        ? personas.referenceData
        : { ...benchmark, factorVersion: 'other' }
    }))
    await show([saved(1, 1000)])

    const getPixelForValue = vi.fn()
    lastChart().plugins[0].afterDatasetsDraw({ ctx: {}, chartArea: {}, scales: { y: { getPixelForValue } } })
    expect(getPixelForValue).not.toHaveBeenCalled()
    expect(wrapper.find('.tools input').exists()).toBe(false)
    expect(wrapper.text()).toContain('No reference line')
  })

  it('updates the chart when a scenario changes or is deleted', async () => {
    await show([saved(1, 1000), saved(2, 2000)])
    await wrapper.setProps({ scenarios: [saved(2, 3000)] })

    expect(lastChart().data.labels).toEqual([['Plan 2']])
    expect(lastChart().data.datasets[1].data[0]).toBeCloseTo(488.16, 6)
  })

  it('only sends public GET requests without a body', async () => {
    await show([saved(1, 1000)])

    expect(fetchMock.mock.calls).toEqual([['/factors'], ['/benchmark']])
  })
})
