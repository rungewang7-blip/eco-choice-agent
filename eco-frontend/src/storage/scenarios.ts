// 文件说明：F4 场景存储：只负责读写浏览器的 IndexedDB，不含界面代码，也不发任何网络请求。
import { openDB } from 'idb'
import type { DBSchema, IDBPDatabase } from 'idb'
import type { SavedScenario } from '../engine/types'

interface EcoChoiceDB extends DBSchema {
  scenarios: { key: number; value: SavedScenario }
}

const STORE = 'scenarios'
let connection: Promise<IDBPDatabase<EcoChoiceDB>> | undefined

// 整个页面共用一个连接；浏览器中断连接后（例如 iPhone 切到后台），下次操作会重新打开。
function getDb() {
  connection ??= openDB<EcoChoiceDB>('ecochoice', 1, {
    upgrade(db) {
      db.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true })
    },
    terminated() {
      connection = undefined
    }
  })
  return connection
}

// id 由 IndexedDB 自增生成，所以写入时还没有 id。
async function insert(scenario: Omit<SavedScenario, 'id'>): Promise<number> {
  return (await getDb()).add(STORE, scenario as SavedScenario)
}

export async function listScenarios(): Promise<SavedScenario[]> {
  return (await getDb()).getAll(STORE)
}

export function createScenario(name: string): Promise<number> {
  const now = new Date().toISOString()
  return insert({ name, createdAt: now, updatedAt: now, inputs: [], result: null })
}

// IndexedDB 读出来的是全新的对象，所以副本和原场景互不影响。
export async function duplicateScenario(id: number): Promise<number> {
  const original = await (await getDb()).get(STORE, id)
  if (!original) throw new Error('Scenario not found')

  const { id: _oldId, ...copy } = original
  const now = new Date().toISOString()
  return insert({ ...copy, name: `${original.name} (copy)`, createdAt: now, updatedAt: now })
}

// 改名和保存输入都用它。读和写在同一个事务里；场景已被删除时不会重新写回去。
export async function updateScenario(
  id: number,
  changes: Partial<Pick<SavedScenario, 'name' | 'inputs' | 'result'>>
): Promise<void> {
  const tx = (await getDb()).transaction(STORE, 'readwrite')
  const current = await tx.store.get(id)
  if (current) {
    await tx.store.put({ ...current, ...changes, updatedAt: new Date().toISOString() })
  }
  await tx.done
}

export async function deleteScenario(id: number): Promise<void> {
  await (await getDb()).delete(STORE, id)
}

export async function deleteAllScenarios(): Promise<void> {
  await (await getDb()).clear(STORE)
}
