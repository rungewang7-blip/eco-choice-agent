<script setup lang="ts">
// 文件说明：F4 场景管理界面：显示场景列表，处理新建、复制、改名、删除；计算仍由 ScenarioEditor 完成。
import { ref, computed, onMounted } from 'vue'
import ScenarioEditor from './ScenarioEditor.vue'
import ScenarioComparison from './ScenarioComparison.vue'
import {
  listScenarios,
  createScenario,
  duplicateScenario,
  updateScenario,
  deleteScenario,
  deleteAllScenarios
} from './storage/scenarios'
import type { SavedScenario, ScenarioItem, ScenarioResult } from './engine/types'

const scenarios = ref<SavedScenario[]>([])
const currentId = ref<number | null>(null)
const loading = ref(true)
const error = ref('')

const current = computed(() => scenarios.value.find(s => s.id === currentId.value))

// 每次操作后都从 IndexedDB 重新读取，界面显示的就是实际保存的内容。
async function run(action: () => Promise<void>) {
  try {
    await action()
    scenarios.value = await listScenarios()
    error.value = ''
  } catch {
    error.value = 'Could not read or save scenarios in this browser'
  }
}

// 打开最近修改过的场景；没有场景时不自动创建。
function selectLatest(list: SavedScenario[]) {
  const latest = [...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
  currentId.value = latest?.id ?? null
}

onMounted(async () => {
  await run(async () => selectLatest(await listScenarios()))
  loading.value = false
})

function create() {
  return run(async () => {
    currentId.value = await createScenario(`Scenario ${scenarios.value.length + 1}`)
  })
}

function duplicate(id: number) {
  return run(async () => {
    currentId.value = await duplicateScenario(id)
  })
}

// 名称为空时不保存，输入框恢复原名。
function rename(scenario: SavedScenario, input: HTMLInputElement) {
  const name = input.value.trim()
  if (!name) {
    input.value = scenario.name
    return
  }
  return run(() => updateScenario(scenario.id, { name }))
}

function remove(scenario: SavedScenario) {
  if (!window.confirm(`Delete "${scenario.name}"?`)) return
  return run(async () => {
    await deleteScenario(scenario.id)
    selectLatest(await listScenarios())
  })
}

function removeAll() {
  if (!window.confirm('Delete all scenarios? This cannot be undone.')) return
  return run(async () => {
    await deleteAllScenarios()
    currentId.value = null
  })
}

function save(id: number, inputs: ScenarioItem[], result: ScenarioResult) {
  return run(() => updateScenario(id, { inputs, result }))
}
</script>

<template>
  <div class="scenario-manager">
    <h1>EcoChoice Carbon Calculator</h1>

    <h2>My scenarios</h2>
    <p><small>Scenarios are saved automatically, only in this browser.</small></p>

    <p v-if="error" role="alert">{{ error }}</p>

    <template v-if="!loading">
      <p v-if="scenarios.length === 0">No scenarios yet.</p>

      <ul v-else>
        <li v-for="scenario in scenarios" :key="scenario.id">
          <button
            type="button"
            :aria-pressed="scenario.id === currentId"
            @click="currentId = scenario.id"
          >
            {{ scenario.name }}
          </button>
        </li>
      </ul>

      <div class="actions">
        <button type="button" @click="create">New scenario</button>
        <button v-if="scenarios.length" type="button" @click="removeAll">Delete all</button>
      </div>

      <div v-if="current" class="actions">
        <label>
          Scenario name
          <input
            type="text"
            maxlength="60"
            :value="current.name"
            @change="rename(current, $event.target as HTMLInputElement)"
          />
        </label>
        <button type="button" @click="duplicate(current.id)">Duplicate</button>
        <button type="button" @click="remove(current)">Delete</button>
      </div>
    </template>
  </div>

  <!-- key 让切换场景时重新创建编辑器，不会混用两个场景的输入 -->
  <ScenarioEditor
    v-if="current"
    :key="current.id"
    :initial-items="current.inputs"
    @change="(inputs, result) => save(current!.id, inputs, result)"
  />

  <ScenarioComparison v-if="scenarios.length" :scenarios="scenarios" />
</template>

<style scoped>
.scenario-manager {
  width: 100%;
  max-width: 850px;
  box-sizing: border-box;
  margin: 40px auto 0;
  padding: 24px 24px 0;
  font-family: Arial, sans-serif;
}

ul,
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: end;
  justify-content: center;
  margin: 16px 0;
  padding: 0;
  list-style: none;
}

label {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

input,
button {
  padding: 9px;
  font-size: 14px;
}

button {
  cursor: pointer;
  overflow-wrap: anywhere;
}

/* 当前场景用边框和粗体标出，不只靠颜色区分 */
button[aria-pressed='true'] {
  border: 2px solid currentColor;
  font-weight: bold;
}

/* 与 ScenarioEditor 相同的手机断点、字号和按钮高度 */
@media (max-width: 600px) {
  .scenario-manager {
    margin-top: 0;
    padding: 16px 16px 0;
  }

  ul,
  .actions {
    justify-content: flex-start;
  }

  label {
    width: 100%;
  }

  input,
  button {
    min-height: 44px;
    font-size: 16px;
    box-sizing: border-box;
  }
}
</style>
