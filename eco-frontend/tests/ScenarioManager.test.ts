// 文件说明：F4 界面测试：从用户操作的角度检查场景管理。

/* @vitest-environment jsdom */

import 'fake-indexeddb/auto'
import { mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import ScenarioManager from '../src/ScenarioManager.vue'
import { listScenarios, deleteAllScenarios } from '../src/storage/scenarios'

// 对比图另有自己的测试；jsdom 不能画 canvas，这里用空的 Chart 代替。
vi.mock('chart.js', () => ({
  Chart: class { static register() {} destroy() {} update() {} scales = { y: { max: 1 } } },
  BarController: {}, BarElement: {}, CategoryScale: {}, LinearScale: {}, Legend: {}, Tooltip: {}
}))

const referenceData = {
  factorVersion: '2026-10-f1',
  factors: [{
    id: 'beef',
    category: 'food',
    activity: 'Beef',
    unit: 'kg',
    kgCO2ePerUnit: 99.48,
    source: 'test',
    sourceYear: 2026,
    sourceUrl: 'https://example.com/beef',
    factorVersion: '2026-10-f1'
  }]
}

let fetchMock: ReturnType<typeof vi.fn>
let wrapper: VueWrapper

async function open() {
  wrapper = mount(ScenarioManager)
  await vi.waitFor(() => expect(wrapper.text()).toContain('New scenario'))
}

async function click(text: string) {
  const button = wrapper.findAll('button').find(b => b.text() === text)
  if (!button) throw new Error(`Button missing: ${text}`)
  await button.trigger('click')
}

const nameInput = () => wrapper.find<HTMLInputElement>('input[type="text"]')
const quantityInput = () => wrapper.find<HTMLInputElement>('input[type="number"]')

async function createWithBeef(quantity: string) {
  await click('New scenario')
  await vi.waitFor(() => expect(wrapper.text()).toContain('Add activity'))
  await click('Add activity')
  await quantityInput().setValue(quantity)
  await vi.waitFor(async () => {
    expect((await listScenarios())[0]?.inputs[0]?.quantity).toBe(Number(quantity))
  })
}

beforeEach(async () => {
  sessionStorage.clear()
  await deleteAllScenarios()
  fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => referenceData })
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('confirm', vi.fn(() => true))
})

afterEach(() => {
  wrapper.unmount()
  vi.unstubAllGlobals()
})

describe('F4 ScenarioManager', () => {
  it('start button creates the first scenario only when there is none', async () => {
    await open()
    await wrapper.find('a.start').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Add activity'))
    expect(await listScenarios()).toHaveLength(1)

    await wrapper.find('a.start').trigger('click')
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(await listScenarios()).toHaveLength(1)
  })

  it('starts empty and does not create a scenario by itself', async () => {
    await open()

    expect(wrapper.text()).toContain('No scenarios yet.')
    expect(await listScenarios()).toEqual([])
  })

  it('saves edits and shows them after reopening', async () => {
    await open()
    await createWithBeef('2')
    wrapper.unmount()

    await open()
    await vi.waitFor(() => expect(wrapper.text()).toContain('198.96 kgCO₂e'))
    expect(quantityInput().element.value).toBe('2')
    expect((await listScenarios())[0]!.result).toMatchObject({
      totalKg: 198.96,
      factorVersion: '2026-10-f1'
    })
  })

  it('keeps the last valid inputs when a quantity is invalid', async () => {
    await open()
    await createWithBeef('2')
    await quantityInput().setValue('-3')
    await quantityInput().setValue('')
    await new Promise(resolve => setTimeout(resolve, 50))

    expect((await listScenarios())[0]!.inputs[0]!.quantity).toBe(2)
  })

  it('edits a duplicate without changing the original', async () => {
    await open()
    await createWithBeef('2')
    await click('Duplicate')
    await vi.waitFor(() => {
      expect(nameInput().element.value).toBe('Scenario 1 (copy)')
      expect(quantityInput().element.value).toBe('2')
    })
    await quantityInput().setValue('9')

    await vi.waitFor(async () => {
      const quantities = (await listScenarios()).map(s => s.inputs[0]!.quantity)
      expect(quantities).toEqual([2, 9])
    })

    await click('Scenario 1')
    await vi.waitFor(() => expect(quantityInput().element.value).toBe('2'))
  })

  it('renames a scenario and rejects an empty name', async () => {
    await open()
    await click('New scenario')
    await vi.waitFor(() => expect(nameInput().exists()).toBe(true))

    await nameInput().setValue('  Cycle to college ')
    await vi.waitFor(async () => {
      expect((await listScenarios())[0]!.name).toBe('Cycle to college')
    })
    await vi.waitFor(() => expect(wrapper.find('li').text()).toBe('Cycle to college'))

    await nameInput().setValue('   ')
    expect(nameInput().element.value).toBe('Cycle to college')
    expect((await listScenarios())[0]!.name).toBe('Cycle to college')
  })

  it('deletes only after confirmation', async () => {
    await open()
    await createWithBeef('2')

    vi.mocked(window.confirm).mockReturnValueOnce(false)
    await click('Delete')
    expect(await listScenarios()).toHaveLength(1)

    await click('Delete')
    await vi.waitFor(() => expect(wrapper.text()).toContain('No scenarios yet.'))
    expect(await listScenarios()).toEqual([])
  })

  it('deletes all scenarios only after confirmation', async () => {
    await open()
    await createWithBeef('2')
    await click('Duplicate')
    await vi.waitFor(async () => expect(await listScenarios()).toHaveLength(2))

    vi.mocked(window.confirm).mockReturnValueOnce(false)
    await click('Delete all')
    expect(await listScenarios()).toHaveLength(2)

    await click('Delete all')
    await vi.waitFor(() => expect(wrapper.text()).toContain('No scenarios yet.'))
    expect(await listScenarios()).toEqual([])
  })

  it('opens a scenario from the comparison and offers the way back', async () => {
    await open()
    await createWithBeef('10')
    await click('Duplicate')
    await vi.waitFor(() => expect(nameInput().element.value).toBe('Scenario 1 (copy)'))
    // 先切回第一个场景，再从对比页打开副本
    await wrapper.findAll('button').find(b => b.text() === 'Scenario 1')!.trigger('click')
    expect(nameInput().element.value).toBe('Scenario 1')
    expect(wrapper.find('.back').exists()).toBe(false)

    await vi.waitFor(() => expect(wrapper.find('.edit').exists()).toBe(true))
    await click('Edit Scenario 1 (copy)')
    expect(nameInput().element.value).toBe('Scenario 1 (copy)')

    await click('Back to comparison')
    expect(wrapper.find('.back').exists()).toBe(false)
  })

  it('Delete all also forgets the comparison selection', async () => {
    await open()
    await createWithBeef('10')
    await vi.waitFor(() => expect(wrapper.find<HTMLInputElement>('fieldset input:enabled').exists()).toBe(true))
    await wrapper.find('fieldset input').trigger('change')
    expect(sessionStorage.length).toBe(1)
    await click('Delete all')
    await vi.waitFor(async () => expect(await listScenarios()).toHaveLength(0))
    await vi.waitFor(() => expect(sessionStorage.length).toBe(0))
  })

  it('never sends scenario data to the server', async () => {
    await open()
    await createWithBeef('2')

    // 每次请求只有 URL 一个参数，没有请求体。
    for (const call of fetchMock.mock.calls) {
      expect([['/factors'], ['/benchmark']]).toContainEqual(call)
    }
  })
})
