<script setup lang="ts">
// 文件说明：F4 场景管理界面：显示场景列表，处理新建、复制、改名、删除；计算仍由 ScenarioEditor 完成。
import { ref, computed, nextTick, onMounted } from 'vue'
import earth from './assets/earth.svg?no-inline'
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
import { prefersReducedMotion, vReveal } from './reveal'
import { clearComparisonState } from './storage/comparisonState'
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

// 首屏按钮：还没有场景时直接建第一个；已有场景时只跳转，不新建。
function start() {
  if (!loading.value && scenarios.value.length === 0) return create()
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
    clearComparisonState()
    currentId.value = null
  })
}

function save(id: number, inputs: ScenarioItem[], result: ScenarioResult) {
  return run(() => updateScenario(id, { inputs, result }))
}

// 从对比页打开编辑，改完可以回到原来的位置；对比页一直在页面上，选择和展开状态不会丢。
const fromComparison = ref(false)

async function scrollTo(selector: string) {
  await nextTick()
  document.querySelector(selector)?.scrollIntoView?.({ behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
}

function editFromComparison(id: number) {
  currentId.value = id
  fromComparison.value = true
  return scrollTo('.scenario-editor')
}

function backToComparison() {
  fromComparison.value = false
  return scrollTo('#comparison')
}
</script>

<template>
  <header class="banner">
    <p class="bubble">Let's look at your everyday choices!</p>
    <picture>
      <!-- 图片里读不到"减少动画"的系统设置，所以在这里换成静止的地址 -->
      <source media="(prefers-reduced-motion: reduce)" :srcset="`${earth}#still`" />
      <img :src="earth" alt="" width="388" height="220" />
    </picture>
    <h1>EcoChoice Carbon Calculator</h1>
    <p>Add your yearly activities in four categories:</p>
    <p><strong>Food</strong>, <strong>Transport</strong>, <strong>Home</strong> and <strong>Items</strong></p>
    <a class="start" href="#my-scenarios" @click="start">Start calculating</a>
  </header>

  <div id="my-scenarios" v-reveal class="card">
    <h2>My Scenarios</h2>
    <p><small>Scenarios are saved automatically, only in this browser.</small></p>

    <p v-if="error" role="alert">{{ error }}</p>

    <p v-if="loading" role="status">Loading your scenarios...</p>
    <template v-else>
      <p v-if="scenarios.length === 0">No scenarios yet.</p>

      <ul v-else>
        <li v-for="scenario in scenarios" :key="scenario.id" class="appear">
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
        <button type="button" class="primary" @click="create">New scenario</button>
        <button v-if="scenarios.length" type="button" class="danger" @click="removeAll">Delete all</button>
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
        <button type="button" class="danger" @click="remove(current)">Delete</button>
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

  <div v-if="current && fromComparison" class="back">
    <button type="button" class="primary" @click="backToComparison">Back to comparison</button>
  </div>

  <ScenarioComparison v-if="scenarios.length" :scenarios="scenarios" @edit="editFromComparison" />
</template>

<style scoped>
.banner {
  padding: 32px 24px 48px;
  text-align: center;
}

.banner img {
  display: block;
  width: 388px;
  max-width: 100%;
  height: auto;
  margin: 12px auto 0;
}

.banner h1 {
  margin: 12px 0;
  line-height: 1.1;
}

/* 带小尾巴的对话气泡 */
.bubble {
  position: relative;
  display: inline-block;
  padding: 10px 18px;
  color: var(--text-h);
  background: var(--card);
  border-radius: 14px;
  box-shadow: 0 4px 14px rgba(13, 69, 52, 0.12);
}

.bubble::after {
  position: absolute;
  bottom: -9px;
  left: calc(50% - 10px);
  border: 10px solid transparent;
  border-top-color: var(--card);
  border-bottom: 0;
  content: '';
}

.start {
  display: inline-block;
  margin-top: 20px;
  padding: 12px 28px;
  font-weight: 600;
  color: #fff;
  text-decoration: none;
  background: var(--brand);
  border-radius: 8px;
}

.start:hover {
  background: var(--brand-dark);
}

@media (prefers-reduced-motion: no-preference) {
  .bubble {
    animation: appear 0.5s ease-out;
  }
}

ul,
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: end;
  margin: 16px 0 0;
  padding: 0;
  list-style: none;
}

label {
  display: flex;
  flex: 1 1 240px;
  flex-direction: column;
  gap: 6px;
}

/* 编辑时一直停在屏幕下方，不用滚到最后才能返回 */
.back {
  position: sticky;
  bottom: 16px;
  z-index: 1;
  margin-bottom: 24px;
  text-align: center;
}

.back button {
  box-shadow: 0 4px 14px rgba(13, 69, 52, 0.3);
}

/* 当前场景用粗边框和粗体标出，不只靠颜色区分 */
button[aria-pressed='true'] {
  border-width: 2px;
  font-weight: 800;
  background: var(--bg);
}

button[aria-pressed='false'] {
  font-weight: 400;
  color: var(--text-h);
  border-color: var(--control-border);
}

@media (max-width: 600px) {
  .banner {
    padding: 20px 16px 32px;
  }

  .banner img {
    width: 270px;
  }

  label {
    flex-basis: 100%;
  }
}
</style>
