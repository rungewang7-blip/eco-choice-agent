<script setup lang="ts">
// 文件说明：F5 对比图：选择最多 4 个场景，用 Chart.js 画堆叠柱和基准线；数值来自 engine/comparison.ts。
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import {
  Chart,
  BarController,
  BarElement,
  CategoryScale,
  LinearScale,
  Legend,
  Tooltip
} from 'chart.js'
import type { Plugin } from 'chart.js'
import { getFactors } from './api/factors'
import { getBenchmark } from './api/benchmark'
import { calculateReference } from './engine/benchmark'
import {
  MAX_COMPARED,
  CATEGORY_SERIES,
  axisMaximum,
  isReferenceOffScale,
  toComparisonEntry,
  toDatasets,
  toggleSelection
} from './engine/comparison'
import { DISCLAIMER, formatEmission } from './engine/format'
import type { BenchmarkResponse, ComparisonEntry, FactorsResponse, SavedScenario } from './engine/types'

// 只注册用到的部分，减小打包体积
Chart.register(BarController, BarElement, CategoryScale, LinearScale, Legend, Tooltip)

const props = defineProps<{ scenarios: SavedScenario[] }>()

const referenceData = ref<FactorsResponse | null>(null)
const benchmark = ref<BenchmarkResponse | null>(null)
const loading = ref(true)
const canvas = ref<HTMLCanvasElement | null>(null)

async function load() {
  loading.value = true
  // 基准加载失败时仍然显示柱子，只是没有基准线。
  const [factors, reference] = await Promise.allSettled([getFactors(), getBenchmark()])
  if (factors.status === 'fulfilled') referenceData.value = factors.value
  if (reference.status === 'fulfilled') benchmark.value = reference.value
  loading.value = false
}

onMounted(load)

// 全部可以比较的场景
const comparable = computed<ComparisonEntry[]>(() => {
  const data = referenceData.value
  return data
    ? props.scenarios.flatMap(scenario => toComparisonEntry(scenario, data) ?? [])
    : []
})

// 用户没有动过勾选框时，自动选前 4 个；动过之后完全按用户的选择。
const chosen = ref<number[] | null>(null)
const entries = computed(() => {
  const ids = chosen.value
  return ids
    ? comparable.value.filter(entry => ids.includes(entry.id))
    : comparable.value.slice(0, MAX_COMPARED)
})
const selectedIds = computed(() => entries.value.map(entry => entry.id))

function toggle(id: number) {
  chosen.value = toggleSelection(selectedIds.value, id)
}

function isDisabled(id: number) {
  const canCompare = comparable.value.some(entry => entry.id === id)
  const isFull = selectedIds.value.length >= MAX_COMPARED && !selectedIds.value.includes(id)
  return !canCompare || isFull
}

// 不能勾选的原因
function note(scenario: SavedScenario) {
  if (scenario.inputs.length === 0) return ' (no activities yet)'
  if (!comparable.value.some(entry => entry.id === scenario.id)) {
    return ' (cannot be calculated with the current factors)'
  }
  return ''
}

const reference = computed(() =>
  referenceData.value ? calculateReference(benchmark.value, referenceData.value) : null
)

// 场景远小于参考值时默认不画基准线，让柱子看得清；用户可以点按钮切换。
const offScale = computed(() => isReferenceOffScale(entries.value, reference.value))
const showFullScale = ref(false)
const drawnReference = computed(() =>
  offScale.value && !showFullScale.value ? null : reference.value
)

// 保存时用的因子版本和现在不同的场景
const recalculated = computed(() =>
  entries.value.filter(entry =>
    entry.savedFactorVersion && entry.savedFactorVersion !== referenceData.value?.factorVersion
  )
)

// 基准线：Chart.js 没有自带，用一个小插件在对应刻度画虚线
function referenceLine(totalKg: number): Plugin<'bar'> {
  return {
    id: 'referenceLine',
    afterDatasetsDraw(chart) {
      const { ctx, chartArea, scales } = chart
      const y = scales.y!.getPixelForValue(totalKg)
      ctx.save()
      ctx.strokeStyle = '#444'
      ctx.lineWidth = 1.5
      ctx.setLineDash([6, 4])
      ctx.beginPath()
      ctx.moveTo(chartArea.left, y)
      ctx.lineTo(chartArea.right, y)
      ctx.stroke()
      ctx.restore()
    }
  }
}

const shortName = (name: string) => name.length > 14 ? `${name.slice(0, 13)}…` : name

let chart: Chart<'bar'> | undefined

// 数据变化后重画；flush: 'post' 保证 canvas 已经在页面上
watch([entries, drawnReference, canvas], () => {
  chart?.destroy()
  chart = undefined
  if (!canvas.value) return

  chart = new Chart(canvas.value, {
    type: 'bar',
    data: {
      labels: entries.value.map(entry => shortName(entry.name)),
      datasets: toDatasets(entries.value).map(dataset => ({
        ...dataset,
        maxBarThickness: 48,
        borderColor: '#fff',
        borderWidth: { top: 2 }
      }))
    },
    options: {
      animation: false,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      scales: {
        x: { stacked: true, grid: { display: false } },
        y: {
          stacked: true,
          beginAtZero: true,
          suggestedMax: axisMaximum(entries.value, drawnReference.value),
          title: { display: true, text: 'kg CO₂e per year' }
        }
      },
      plugins: {
        // 关掉点击图例隐藏类别，否则柱子总高会和总量不一致
        legend: { position: 'bottom', labels: { boxWidth: 12 }, onClick: () => {} },
        tooltip: {
          callbacks: {
            label: item => `${item.dataset.label}: ${formatEmission(item.parsed.y ?? 0)} kgCO₂e`
          }
        }
      }
    },
    plugins: drawnReference.value ? [referenceLine(drawnReference.value.totalKgCO2e)] : []
  })
}, { flush: 'post' })

onBeforeUnmount(() => chart?.destroy())
</script>

<template>
  <section class="comparison card">
    <h2>Compare Scenarios</h2>

    <p v-if="loading">Loading comparison...</p>
    <template v-else-if="!referenceData">
      <p role="alert">Failed to load carbon factors</p>
      <button type="button" @click="load">Try again</button>
    </template>

    <template v-else>
      <fieldset>
        <legend>Choose up to {{ MAX_COMPARED }} scenarios</legend>
        <label v-for="scenario in scenarios" :key="scenario.id">
          <input
            type="checkbox"
            :checked="selectedIds.includes(scenario.id)"
            :disabled="isDisabled(scenario.id)"
            @change="toggle(scenario.id)"
          />
          <span>{{ scenario.name }}{{ note(scenario) }}</span>
        </label>
      </fieldset>

      <template v-if="entries.length">
        <h3>Annual Emissions per Person (kg CO₂e)</h3>
        <div class="chart">
          <canvas ref="canvas" role="img" aria-label="Stacked bar chart of the selected scenarios. The table below has the same values."></canvas>
        </div>

        <button v-if="offScale" type="button" @click="showFullScale = !showFullScale">
          {{ showFullScale ? 'Fit chart to my scenarios' : 'Show reference line' }}
        </button>

        <p v-if="reference">
          <small>
            {{ drawnReference ? 'Dashed line' : 'Reference (above this chart)' }}:
            {{ formatEmission(reference.totalKgCO2e) }} kgCO₂e.
            {{ benchmark?.label }} (status: {{ benchmark?.status }}).
          </small>
        </p>
        <p v-else>
          <small>No reference line: the reference is unavailable or uses a different factor version.</small>
        </p>

        <div class="table-wrap" tabindex="0" role="region" aria-label="Comparison values">
          <table>
            <thead>
              <tr>
                <th scope="col">Scenario</th>
                <th scope="col">Total</th>
                <th v-for="series in CATEGORY_SERIES" :key="series.key" scope="col">{{ series.label }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="entry in entries" :key="entry.id">
                <th scope="row">{{ entry.name }}</th>
                <td><strong>{{ formatEmission(entry.result.totalKgCO2e) }}</strong></td>
                <td v-for="series in CATEGORY_SERIES" :key="series.key">
                  {{ formatEmission(entry.result.categoryTotals[series.key]) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <p>
          <small>
            All values use factor version {{ referenceData.factorVersion }} and yearly amounts.
            <template v-for="entry in recalculated" :key="entry.id">
              {{ entry.name }} was saved with {{ entry.savedFactorVersion }} and has been recalculated.
            </template>
            {{ DISCLAIMER }}
          </small>
        </p>
      </template>

      <p v-else>Select a scenario with at least one activity.</p>
    </template>
  </section>
</template>

<style scoped>
fieldset {
  margin: 16px 0;
  padding: 8px 12px;
  border: 1px solid var(--border);
  border-radius: 14px;
}

label {
  display: flex;
  gap: 10px;
  align-items: center;
  min-height: 44px;
  cursor: pointer;
}

input {
  flex: none;
  width: 20px;
  height: 20px;
}

/* Chart.js 按这个容器的大小画图 */
.chart {
  position: relative;
  height: 320px;
  overflow: hidden;
}

.table-wrap {
  overflow-x: auto;
  margin: 16px 0;
}

table {
  width: 100%;
  border-collapse: collapse;
  font-size: 14px;
}

th,
td {
  padding: 8px;
  border-bottom: 1px solid var(--border);
  text-align: right;
  overflow-wrap: normal;
}

th:first-child {
  min-width: 90px;
  text-align: left;
}
</style>
