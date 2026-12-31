
<script setup lang="ts">
// 文件说明：单场景编辑器：获取因子，接收用户输入并调用计算和格式化函数。
import { ref, computed, onMounted, watch } from 'vue'
import { getFactors } from './api/factors'
import { getBenchmark } from './api/benchmark'
import { benchmarkToScenario, compareWithReference } from './engine/benchmark'
import { suggestReductions } from './engine/suggestions'
import { calculateScenario } from './engine/calculate'
import { formatEmission, explainItem } from './engine/format'
import type {
  FactorsResponse,
  BenchmarkResponse,
  Factor,
  ScenarioItem,
  ScenarioResult,
  FactorUnit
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
// 组件挂载后异步请求因子；finally 保证加载状态结束。
onMounted(async () => {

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
})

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
    unit: factor.unit
  })
}

// Remove an activity
function removeActivity(index: number) {
  scenario.value.splice(index, 1)
}

// Update selected factor and its unit
// 切换因子时同步单位；原数量不会自动换算。
function updateFactor(index: number, factorId: string) {
  const factor = factors.value.find(f => f.id === factorId)
  const item = scenario.value[index]

  if (!factor || !item) return

  item.factorId = factor.id
  item.unit = factor.unit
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
const referenceResult = computed(() => {
  const data = referenceData.value
  const inputs = benchmark.value?.scenario?.inputs
  if (!data || !inputs || benchmark.value?.factorVersion !== data.factorVersion) return null

  try {
    return calculateScenario(benchmarkToScenario(inputs, data), data)
  } catch {
    return null
  }
})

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

function unitOf(factorId: string): FactorUnit | '' {
  return factors.value.find(f => f.id === factorId)?.unit ?? ''
}
</script>

<template>
  <main class="scenario-editor">
    <p>Add activities to calculate this scenario's carbon footprint.</p>

    <p v-if="loading">Loading carbon factors...</p>

    <p v-else-if="error" role="alert">{{ error }}</p>

    <template v-else>
      <p>
        Factor version:
        {{ referenceData?.factorVersion }}
      </p>

      <h2>Activities</h2>

      <div
        v-for="(item, index) in scenario"
        :key="index"
        class="activity-row"
      >
        <label>
          Activity
          <select
            :value="item.factorId"
            @change="updateFactor(index, ($event.target as HTMLSelectElement).value)"
          >
            <option
              v-for="factor in factors"
              :key="factor.id"
              :value="factor.id"
            >
              {{ factor.activity }} ({{ factor.category }})
            </option>
          </select>
        </label>

        <label>
          Quantity ({{ unitOf(item.factorId) }})
          <input
            type="number"
            min="0"
            step="any"
            :value="Number.isNaN(item.quantity) ? '' : item.quantity"
            @input="updateQuantity(index, ($event.target as HTMLInputElement).value)"
          />
        </label>

        <button type="button" @click="removeActivity(index)">
          Remove
        </button>
      </div>

      <button
        type="button"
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

        <p>
          <strong>Total:</strong>
          {{ formatEmission(result.totalKgCO2e) }} kgCO₂e
        </p>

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
            <strong v-if="Math.round(comparison.percent) === 0">about the same as</strong>
            <strong v-else>
              {{ Math.abs(Math.round(comparison.percent)) }}%
              {{ comparison.percent > 0 ? 'higher than' : 'lower than' }}
            </strong>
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
.scenario-editor {
  max-width: 850px;
  margin: 40px auto;
  padding: 24px;
  font-family: Arial, sans-serif;
}

.activity-row {
  display: flex;
  gap: 12px;
  align-items: end;
  flex-wrap: wrap;
  margin: 16px 0;
  padding: 16px;
  border: 1px solid #ddd;
  border-radius: 8px;
}

label {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

input,
select,
button {
  padding: 9px;
  font-size: 14px;
}

button {
  cursor: pointer;
}

section {
  margin-top: 24px;
  padding: 20px;
  background: #f5f7f8;
  border-radius: 8px;
}
/* 增量 C：对比区与上方结果分开，长说明在窄屏上自动换行 */
.reference {
  margin-top: 16px;
  padding-top: 8px;
  border-top: 1px solid #ddd;
  overflow-wrap: anywhere;
}
/* 增量 D：建议列表保留序号，与上方结果分开 */
.suggestions {
  margin-top: 16px;
  padding-top: 8px;
  border-top: 1px solid #ddd;
  overflow-wrap: anywhere;
}
.suggestions ol {
  padding-left: 20px;
}
/* 增量 B：长链接和长来源说明在窄屏上自动换行 */
.explain {
  margin-top: 16px;
  overflow-wrap: anywhere;
}
summary {
  cursor: pointer;
}
/* Remove category list bullet points */
ul {
  list-style: none;
  padding: 0;
}

li {
  margin: 8px 0;
}
/* Iteration 2 移动端适配（阶段 1）：600px 以下改为纵向排列 */
@media (max-width: 600px) {
  .scenario-editor {
    margin: 0 auto;
    padding: 16px;
  }

  .activity-row {
    flex-direction: column;
    align-items: stretch;
  }

  /* 控件占满整行；16px 字号避免 iOS 聚焦时自动放大；44px 便于手指点击 */
  /* border-box 让 width: 100% 包含内边距和边框，不会超出卡片 */
  input,
  select,
  button {
    width: 100%;
    min-height: 44px;
    font-size: 16px;
    box-sizing: border-box;
  }

  section {
    padding: 16px;
  }
}
</style>
