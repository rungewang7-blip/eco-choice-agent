
<script setup lang="ts">
// 文件说明：单场景编辑器：获取因子，接收用户输入并调用计算和格式化函数。
import { ref, computed, onMounted, watch } from 'vue'
import { getFactors } from './api/factors'
import { getBenchmark } from './api/benchmark'
import { calculateReference, compareWithReference } from './engine/benchmark'
import { suggestReductions } from './engine/suggestions'
import { calculateScenario } from './engine/calculate'
import { DISCLAIMER, describeDifference, formatEmission, explainItem } from './engine/format'
import { conversionOf, convertQuantity, unitsFor } from './engine/units'
import type {
  FactorsResponse,
  BenchmarkResponse,
  Factor,
  ScenarioItem,
  ScenarioResult,
  InputUnit
} from './engine/types'

// F4：由 ScenarioManager 传入已保存的活动；输入有效时把改动通知外层保存。
const props = defineProps<{ initialItems?: ScenarioItem[] }>()
const emit = defineEmits<{ change: [items: ScenarioItem[], result: ScenarioResult] }>()

// F1 reference data
const referenceData = ref<FactorsResponse | null>(null)
const loading = ref(true)
const error = ref('')

// User scenario stays in the browser
// 编辑的是副本；保存由外层的 ScenarioManager 负责。
const scenario = ref<ScenarioItem[]>((props.initialItems ?? []).map(item => ({ ...item })))

// Iteration 2 增量 C：公开的参考场景；加载失败只隐藏对比区，不影响计算器。
const benchmark = ref<BenchmarkResponse | null>(null)

// Load public factors from F1
// 组件挂载后异步请求因子；失败时用户可以点 Try again 重新加载，不用刷新页面。
async function load() {
  loading.value = true
  error.value = ''

  try {
    referenceData.value = await getFactors()
  } catch {
    error.value = 'Failed to load carbon factors'
  } finally {
    loading.value = false
  }

  // 因子加载完（界面已可用）再请求参考场景；失败时对比区保持隐藏。
  try {
    benchmark.value = await getBenchmark()
  } catch {
    benchmark.value = null
  }
}

onMounted(load)

// Available activities
const factors = computed<Factor[]>(
  () => referenceData.value?.factors ?? []
)

// Add a new activity
function addActivity() {
  const factor = factors.value[0]
  if (!factor) return

  scenario.value.push({
    factorId: factor.id,
    quantity: 1,
    unit: unitsFor(factor)[0]!
  })
}

// Remove an activity
function removeActivity(index: number) {
  scenario.value.splice(index, 1)
}

// Update selected factor and its unit
// 换物品时：牛奶、鸡蛋改用 ml、个数；其他物品支持原单位就保留，否则用默认单位。原数量不变。
function updateFactor(index: number, factorId: string) {
  const factor = factors.value.find(f => f.id === factorId)
  const item = scenario.value[index]

  if (!factor || !item) return

  item.factorId = factor.id
  const units = unitsFor(factor)
  if (conversionOf(factor) || !units.includes(item.unit)) item.unit = units[0]!
}

// F6：切换单位时换算数量，实际用量不变（0.2 kg → 200 g）
function updateUnit(index: number, unit: InputUnit) {
  const item = scenario.value[index]
  const factor = item && factorOf(item.factorId)
  if (!item || !factor) return

  item.quantity = convertQuantity(item.quantity, item.unit, unit, factor)
  item.unit = unit
}

// Update quantity
function updateQuantity(index: number, value: string) {
  const item = scenario.value[index]
  if (!item) return

  // 空字符串单独标为 NaN，避免 Number(空字符串) 被当成 0。
  item.quantity = value.trim() === '' ? NaN : Number(value)
}

// Validate scenario before calculation
// computed 随依赖变化更新；界面校验之外，计算函数也会检查输入。
const validationError = computed(() => {
  for (const item of scenario.value) {
    if (!Number.isFinite(item.quantity) || item.quantity < 0) {
      return 'Quantity must be a non-negative number'
    }
  }
  return ''
})

// Calculate locally using F2
// 输入或因子变化时重新计算；computed 本身不能证明性能达标。
const result = computed(() => {
  if (!referenceData.value || validationError.value) return null

  try {
    return calculateScenario(scenario.value, referenceData.value)
  } catch {
    return null
  }
})

// F4：活动改动后通知外层；输入无效时 result 为 null，不通知，保留上一次有效内容。
watch(scenario, () => {
  if (!result.value) return
  emit('change', scenario.value.map(item => ({ ...item })), {
    totalKg: result.value.totalKgCO2e,
    byCategory: result.value.categoryTotals,
    factorVersion: result.value.factorVersion
  })
}, { deep: true })

// Display categories
const categories = [
  { key: 'food', label: 'Food' },
  { key: 'transport', label: 'Transport' },
  { key: 'home', label: 'Home' },
  { key: 'items', label: 'Items' }
] as const

// Iteration 2 增量 B：每个活动的计算过程和数据来源（借鉴 Nos Gestes Climat 的“这个数字怎么算的”）。
const explanations = computed(() =>
  (result.value?.items ?? []).flatMap(item => {
    const factor = factors.value.find(f => f.id === item.factorId)
    return factor ? [{ text: explainItem(item, factor), factor }] : []
  })
)

// Iteration 2 增量 C：用同一个计算引擎算出参考居民的结果。
// 只有参考场景和当前因子是同一版本时才计算，避免拿不同版本的因子做比较。
const referenceResult = computed(() =>
  referenceData.value ? calculateReference(benchmark.value, referenceData.value) : null
)

const comparison = computed(() =>
  result.value && referenceResult.value
    ? compareWithReference(result.value, referenceResult.value)
    : null
)

// Iteration 2 增量 D（F9 简化版）：结果有效时给出最多 3 条减排建议。
const suggestions = computed(() => {
  if (!result.value || !referenceData.value) return []

  try {
    return suggestReductions(scenario.value, referenceData.value)
  } catch {
    return []
  }
})

function factorOf(factorId: string): Factor | undefined {
  return factors.value.find(f => f.id === factorId)
}

// F6：每个活动行要显示的单位选项、来源和换算说明
const rows = computed(() =>
  scenario.value.map(item => {
    const factor = factorOf(item.factorId)
    const conversion = factor && conversionOf(factor)
    return {
      item,
      factor,
      units: factor ? unitsFor(factor) : [],
      // 只有用到换算时才显示说明
      conversion: conversion?.unit === item.unit ? conversion : undefined
    }
  })
)
</script>

<template>
  <main class="scenario-editor card">
    <p>Add activities to calculate this scenario's carbon footprint.</p>

    <p v-if="loading">Loading carbon factors...</p>

    <template v-else-if="error">
      <p role="alert">{{ error }}</p>
      <button type="button" @click="load">Try again</button>
    </template>

    <template v-else>
      <p>
        Factor version:
        {{ referenceData?.factorVersion }}
      </p>

      <h2>Activities</h2>
      <p><small>Enter yearly amounts for one person (for home energy, your share of the household).</small></p>

      <div
        v-for="({ item, factor, units, conversion }, index) in rows"
        :key="index"
        class="activity-row"
      >
        <label>
          Activity
          <select
            :value="item.factorId"
            @change="updateFactor(index, ($event.target as HTMLSelectElement).value)"
          >
            <optgroup v-for="category in categories" :key="category.key" :label="category.label">
              <option
                v-for="option in factors.filter(f => f.category === category.key)"
                :key="option.id"
                :value="option.id"
              >
                {{ option.activity }}
              </option>
            </optgroup>
          </select>
        </label>

        <label>
          Quantity per year ({{ item.unit }})
          <input
            type="number"
            min="0"
            step="any"
            :value="Number.isNaN(item.quantity) ? '' : item.quantity"
            @input="updateQuantity(index, ($event.target as HTMLInputElement).value)"
          />
        </label>

        <label v-if="units.length > 1" class="unit">
          Unit
          <select
            :value="item.unit"
            @change="updateUnit(index, ($event.target as HTMLSelectElement).value as InputUnit)"
          >
            <option v-for="unit in units" :key="unit" :value="unit">{{ unit }}</option>
          </select>
        </label>

        <button type="button" @click="removeActivity(index)">
          Remove
        </button>

        <small v-if="factor" class="source">
          Source: {{ factor.source }} ({{ factor.sourceYear }}) ·
          <a :href="factor.sourceUrl" target="_blank" rel="noopener noreferrer">view source</a>
          <template v-if="conversion">
            <br />
            {{ conversion.note }} ·
            <a :href="conversion.sourceUrl" target="_blank" rel="noopener noreferrer">view source</a>
          </template>
        </small>
      </div>

      <button
        type="button"
        class="primary add"
        :disabled="factors.length === 0"
        @click="addActivity"
      >
        Add activity
      </button>

      <p v-if="validationError" role="alert">
        {{ validationError }}
      </p>

      <section v-if="result && !validationError">
        <h2>Calculation Results</h2>

        <p class="total">
          <strong>Total:</strong> <span>{{ formatEmission(result.totalKgCO2e) }}</span> kgCO₂e
        </p>

        <p><small>{{ DISCLAIMER }}</small></p>

        <h3>Category Breakdown</h3>

        <ul>
          <li v-for="category in categories" :key="category.key">
            {{ category.label }}:
            {{ formatEmission(result.categoryTotals[category.key]) }}
            kgCO₂e
          </li>
        </ul>

        <div v-if="referenceResult && comparison" class="reference">
          <h3>Compared with a reference resident</h3>
          <p>
            Your total is
            <strong>{{ describeDifference(comparison.percent) }}</strong>
            the reference resident
            ({{ formatEmission(referenceResult.totalKgCO2e) }} kgCO₂e per person per year).
          </p>
          <ul>
            <li v-for="category in categories" :key="category.key">
              {{ category.label }}:
              you {{ formatEmission(result.categoryTotals[category.key]) }} ·
              reference {{ formatEmission(referenceResult.categoryTotals[category.key]) }}
              kgCO₂e
            </li>
          </ul>
          <p>
            <small>
              Reference: {{ benchmark?.label }} (status: {{ benchmark?.status }}).
              Enter yearly quantities for a fair comparison.
            </small>
          </p>
        </div>

        <div v-if="suggestions.length" class="suggestions">
          <h3>Top ways to reduce</h3>
          <ol>
            <li v-for="suggestion in suggestions" :key="suggestion.index">
              {{ suggestion.rule.text }}
              ({{ suggestion.quantity }} {{ suggestion.unit }}):
              save <strong>{{ formatEmission(suggestion.savingKg) }} kgCO₂e</strong>
            </li>
          </ol>
          <p>
            <small>Each suggestion changes one activity and keeps the same quantity. Savings use the same factors as above.</small>
          </p>
        </div>

        <details v-if="explanations.length" class="explain">
          <summary>How is this calculated?</summary>
          <ul>
            <li v-for="(line, index) in explanations" :key="index">
              {{ line.text }}
              <br />
              <small>
                Source: {{ line.factor.source }} ({{ line.factor.sourceYear }}) ·
                <a :href="line.factor.sourceUrl" target="_blank" rel="noopener noreferrer">view source</a>
              </small>
            </li>
          </ul>
        </details>
      </section>
    </template>
  </main>
</template>

<style scoped>
.activity-row {
  display: flex;
  gap: 12px;
  align-items: end;
  flex-wrap: wrap;
  margin: 16px 0;
  padding: 16px;
  border: 1px solid var(--border);
  border-radius: 14px;
}

h2 {
  margin-top: 20px;
}

label {
  display: flex;
  flex: 1 1 220px;
  flex-direction: column;
  gap: 6px;
}

.unit {
  flex: 0 1 100px;
}

/* 来源说明单独占一行 */
.source {
  flex-basis: 100%;
}

/* 长选项不会把整行撑宽 */
input,
select {
  width: 100%;
}

.add {
  width: 100%;
}

section {
  margin-top: 24px;
  padding: 20px;
  background: var(--bg);
  border-radius: 16px;
}

section h2 {
  margin-top: 0;
}

.total span {
  font-size: 44px;
  font-weight: 800;
  line-height: 1.2;
  color: var(--brand);
}

.reference,
.suggestions,
.explain {
  margin-top: 16px;
  padding: 16px;
  background: var(--card);
  border-radius: 14px;
}

h3 {
  margin: 16px 0 8px;
}

.reference h3,
.suggestions h3 {
  margin-top: 0;
}

.suggestions ol {
  padding-left: 20px;
}

summary {
  cursor: pointer;
  font-weight: 600;
  color: var(--brand);
}

a {
  color: var(--brand);
}

ul {
  list-style: none;
  padding: 0;
}

li {
  margin: 8px 0;
}

/* 600px 以下改为纵向排列 */
@media (max-width: 600px) {
  .activity-row {
    flex-direction: column;
    align-items: stretch;
  }

  label,
  .unit {
    flex: none;
  }

  section {
    padding: 16px;
  }
}
</style>
