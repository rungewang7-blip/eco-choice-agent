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

const boxes = () => wrapper.findAll<HTMLInputElement>('input[type="checkbox"]')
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
    expect(lastChart().data.labels).toEqual(['Plan 1', 'Plan 2'])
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
    const scale = () => wrapper.find('button.scale').text()
    const click = (timeStamp: number) => {
      const event = new MouseEvent('click', { bubbles: true })
      Object.defineProperty(event, 'timeStamp', { value: timeStamp })
      wrapper.find('.chart').element.dispatchEvent(event)
      return flushPromises()
    }
    expect(axis()).toBeCloseTo(6494.05, 1)
    expect(wrapper.text()).toContain('Dashed line: 6,494.05 kgCO₂e')
    expect(scale()).toContain('0 – 6,494')

    // 单击、或两次点击相隔太久，都不切换
    await click(1000)
    await click(2000)
    expect(axis()).toBeCloseTo(6494.05, 1)

    await click(2200)
    expect(axis()).toBeCloseTo(162.72, 6)
    expect(wrapper.text()).toContain('Reference (above this chart): 6,494.05 kgCO₂e')
    expect(charts).toHaveLength(1)

    // 标签也是按钮，键盘用户可以切换
    await wrapper.find('button.scale').trigger('click')
    expect(axis()).toBeCloseTo(6494.05, 1)
  })

  it('offers no zoom when a bar is already higher than the reference', async () => {
    await show([saved(1, 50000)])
    expect(wrapper.find('button.scale').exists()).toBe(false)
  })

  it('summarises the result and switches between chart and table', async () => {
    await show([saved(1, 1000), saved(2, 2000)])

    // 162.72 是 325.44 的一半
    expect(wrapper.find('.verdict').text()).toBe('Plan 1 is 50% lower than Plan 2, a difference of 162.72 kg CO₂e a year.')
    const cards = wrapper.findAll('ul.summary li').map(card => card.text())
    expect(cards[0]).toContain('Lowest')
    expect(cards[1]).toContain('+162.72 kg')

    const table = () => (wrapper.find('.table-wrap').element as HTMLElement).style.display
    expect(table()).toBe('none')
    await wrapper.findAll('.views button')[1]!.trigger('click')
    expect(table()).toBe('')
    expect(charts).toHaveLength(1)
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
    expect(lastChart().data.labels).toEqual(['Plan 2', 'Plan 3', 'Plan 4', 'Plan 5'])
  })

  it('explains why an empty scenario cannot be selected', async () => {
    await show([saved(1, null)])

    expect(boxes()[0]!.element.disabled).toBe(true)
    expect(wrapper.text()).toContain('no activities yet')
    expect(wrapper.text()).toContain('Select a scenario with at least one activity.')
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

    expect(lastChart().plugins).toEqual([])
    expect(wrapper.text()).toContain('No reference line')
  })

  it('updates the chart when a scenario changes or is deleted', async () => {
    await show([saved(1, 1000), saved(2, 2000)])
    await wrapper.setProps({ scenarios: [saved(2, 3000)] })

    expect(lastChart().data.labels).toEqual(['Plan 2'])
    expect(lastChart().data.datasets[1].data[0]).toBeCloseTo(488.16, 6)
  })

  it('only sends public GET requests without a body', async () => {
    await show([saved(1, 1000)])

    expect(fetchMock.mock.calls).toEqual([['/factors'], ['/benchmark']])
  })
})
