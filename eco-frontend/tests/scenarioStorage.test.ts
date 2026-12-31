// 文件说明：F4 存储测试：用 fake-indexeddb 检查保存、复制、改名和删除。
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as storage from '../src/storage/scenarios'
import type { ScenarioItem, ScenarioResult } from '../src/engine/types'

const inputs: ScenarioItem[] = [{ factorId: 'beef', quantity: 2, unit: 'kg' }]
const result: ScenarioResult = {
  totalKg: 198.96,
  byCategory: { food: 198.96, transport: 0, home: 0, items: 0 },
  factorVersion: '2026-10-f1'
}

beforeEach(() => storage.deleteAllScenarios())

describe('F4 scenario storage', () => {
  it('creates an empty scenario', async () => {
    const id = await storage.createScenario('Current me')

    expect(await storage.listScenarios()).toEqual([{
      id,
      name: 'Current me',
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
      inputs: [],
      result: null
    }])
  })

  it('keeps scenarios when the page is loaded again', async () => {
    const id = await storage.createScenario('Current me')
    await storage.updateScenario(id, { inputs, result })

    // 重新加载模块会打开新的数据库连接，相当于刷新页面。
    vi.resetModules()
    const reloaded = await import('../src/storage/scenarios')

    expect(await reloaded.listScenarios()).toMatchObject([
      { id, name: 'Current me', inputs, result }
    ])
  })

  it('duplicates into an independent copy', async () => {
    const id = await storage.createScenario('Current me')
    await storage.updateScenario(id, { inputs, result })
    const copyId = await storage.duplicateScenario(id)

    await storage.updateScenario(copyId, {
      inputs: [{ factorId: 'beef', quantity: 9, unit: 'kg' }]
    })

    const [original, copy] = await storage.listScenarios()
    expect(copyId).not.toBe(id)
    expect(original).toMatchObject({ id, name: 'Current me', inputs })
    expect(copy).toMatchObject({ id: copyId, name: 'Current me (copy)', result })
    expect(copy!.inputs[0]!.quantity).toBe(9)
  })

  it('renames without changing the inputs', async () => {
    const id = await storage.createScenario('Old')
    await storage.updateScenario(id, { inputs, result })
    await storage.updateScenario(id, { name: 'New' })

    expect(await storage.listScenarios()).toMatchObject([{ id, name: 'New', inputs, result }])
  })

  it('deletes only the chosen scenario', async () => {
    const first = await storage.createScenario('A')
    const second = await storage.createScenario('B')
    await storage.deleteScenario(first)

    expect((await storage.listScenarios()).map(s => s.id)).toEqual([second])
  })

  it('does not bring back a deleted scenario when a late save arrives', async () => {
    const id = await storage.createScenario('A')
    await storage.deleteScenario(id)
    await storage.updateScenario(id, { inputs, result })

    expect(await storage.listScenarios()).toEqual([])
  })

  it('delete all leaves the storage empty', async () => {
    await storage.createScenario('A')
    await storage.createScenario('B')
    await storage.deleteAllScenarios()

    expect(await storage.listScenarios()).toEqual([])
  })
})
