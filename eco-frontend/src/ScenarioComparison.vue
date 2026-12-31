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
  canFitToBars,
  extremes,
  summarize,
  toComparisonEntry,
  toDatasets,
  toggleSelection
} from './engine/comparison'
import { DISCLAIMER, describeDifference, formatEmission } from './engine/format'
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

// 默认纵轴包含基准线；双击图表后放大到柱子的大小，再双击恢复。
const fitted = ref(false)
const canFit = computed(() => canFitToBars(entries.value, reference.value))
const isFitted = computed(() => fitted.value && canFit.value)
const axisTarget = computed(() =>
  axisMaximum(entries.value, isFitted.value ? null : reference.value)
)
// 图表实际显示的最大刻度，写在图旁边的提示里
const axisEnd = ref(0)

const media = (query: string) => window.matchMedia?.(query).matches ?? false
const gesture = media('(pointer: coarse)') ? 'Double-tap' : 'Double-click'

function toggleScale() {
  if (!canFit.value) return
  fitted.value = !fitted.value
  if (!chart) return

  // 只改刻度、不重建图表，柱子会平滑变化；系统设置了减少动画时直接切换
  chart.options.animation = media('(prefers-reduced-motion: reduce)') ? false : { duration: 450 }
  chart.options.scales!.y!.suggestedMax = axisTarget.value
  chart.update()
  axisEnd.value = chart.scales.y!.max
}

// 手机浏览器不一定触发 dblclick，所以自己判断两次点击的间隔
let lastClick = -Infinity
function onChartClick(event: MouseEvent) {
  const isDouble = event.timeStamp - lastClick < 400
  lastClick = isDouble ? -Infinity : event.timeStamp
  if (isDouble) toggleScale()
}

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
      // 放大后基准线在图的上方，不画
      if (y < chartArea.top) return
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

const view = ref<'chart' | 'table'>('chart')
const verdict = computed(() => extremes(entries.value))
const summary = computed(() => summarize(entries.value))

const shortName = (name: string) => name.length > 14 ? `${name.slice(0, 13)}…` : name

let chart: Chart<'bar'> | undefined

// 数据变化后重画；flush: 'post' 保证 canvas 已经在页面上
watch([entries, reference, canvas], () => {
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
          suggestedMax: axisTarget.value,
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
    plugins: reference.value ? [referenceLine(reference.value.totalKgCO2e)] : []
  })
  axisEnd.value = chart.scales.y!.max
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
        <label v-for="scenario in scenarios" :key="scenario.id" :class="{ chosen: selectedIds.includes(scenario.id) }">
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
        <div class="chart-head">
          <h3>Annual Emissions per Person (kg CO₂e)</h3>
          <div class="views" role="group" aria-label="Show as">
            <button type="button" :aria-pressed="view === 'chart'" @click="view = 'chart'">Chart</button>
            <button type="button" :aria-pressed="view === 'table'" @click="view = 'table'">Table</button>
          </div>
        </div>
        <div v-if="canFit" v-show="view === 'chart'" class="scale-row">
          <!-- 也是按钮：键盘用户不能双击，可以按 Enter 切换 -->
          <button type="button" class="scale" aria-live="polite" @click="toggleScale">
            <Transition name="pop" mode="out-in">
              <span :key="String(isFitted)">
                <strong>0 – {{ axisEnd.toLocaleString('en-US') }} kg</strong>
                {{ gesture }} chart to {{ isFitted ? 'reset' : 'zoom in' }}
              </span>
            </Transition>
          </button>
        </div>
        <div v-show="view === 'chart'" class="chart" :class="{ zoomable: canFit }" @click="onChartClick">
          <canvas ref="canvas" role="img" aria-label="Stacked bar chart of the selected scenarios. The Table view has the same values."></canvas>
        </div>

        <div v-show="view === 'table'" class="table-wrap" tabindex="0" role="region" aria-label="Comparison values">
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

        <p v-if="reference" v-show="view === 'chart'">
          <small>
            {{ isFitted ? 'Reference (above this chart)' : 'Dashed line' }}:
            {{ formatEmission(reference.totalKgCO2e) }} kgCO₂e.
            {{ benchmark?.label }} (status: {{ benchmark?.status }}).
          </small>
        </p>
        <p v-else>
          <small>No reference line: the reference is unavailable or uses a different factor version.</small>
        </p>


        <p v-if="verdict" class="verdict">
          <strong>{{ verdict.lowest.name }}</strong> is
          {{ describeDifference(verdict.percent) }}
          <strong>{{ verdict.highest.name }}</strong>, a difference of
          {{ formatEmission(verdict.differenceKg) }} kg CO₂e a year.
        </p>
        <p v-else-if="entries.length > 1" class="verdict">These scenarios have the same footprint.</p>

        <ul class="summary">
          <li v-for="{ entry, extraKg, top } in summary" :key="entry.id" :class="{ best: verdict && extraKg === 0 }">
            <span class="name">{{ entry.name }}</span>
            <span class="amount"><strong>{{ formatEmission(entry.result.totalKgCO2e) }}</strong> kg CO₂e</span>
            <!-- 颜色与图表相同；准确数值在 Table 里，所以对读屏软件隐藏 -->
            <span class="share" aria-hidden="true">
              <template v-for="series in CATEGORY_SERIES" :key="series.key">
                <i
                  v-if="entry.result.categoryTotals[series.key] > 0"
                  :style="{ flexGrow: entry.result.categoryTotals[series.key] / entry.result.totalKgCO2e, background: series.color }"
                ></i>
              </template>
            </span>
            <span class="detail">
              <span v-if="top">{{ top.percent >= 99.5 && top.percent < 100 ? 'Over 99' : Math.round(top.percent) }}% {{ top.label }}</span>
              <span v-else>No emissions</span>
              <span v-if="verdict" class="badge">{{ extraKg === 0 ? 'Lowest' : `+${formatEmission(extraKg)} kg` }}</span>
            </span>
          </li>
        </ul>

        <details>
          <summary>About this data</summary>
          <p>All values use factor version {{ referenceData.factorVersion }} and yearly amounts for one person.</p>
          <p v-for="entry in recalculated" :key="entry.id">
            {{ entry.name }} was saved with {{ entry.savedFactorVersion }} and has been recalculated.
          </p>
          <p>The source of each activity is shown next to it in the scenario above.</p>
        </details>

        <p><small>{{ DISCLAIMER }}</small></p>
      </template>

      <p v-else>Select a scenario with at least one activity.</p>
    </template>
  </section>
</template>

<style scoped>
/* 场景选择：一排可以点的小标签 */
fieldset {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 16px 0 24px;
  padding: 0;
  border: 0;
}

legend {
  margin-bottom: 8px;
  padding: 0;
}

label {
  display: flex;
  gap: 8px;
  align-items: center;
  min-height: 44px;
  padding: 4px 16px 4px 12px;
  box-sizing: border-box;
  border: 1px solid var(--control-border);
  border-radius: 999px;
  cursor: pointer;
}

label.chosen {
  color: var(--text-h);
  background: var(--bg);
  border-color: var(--brand);
}

label:has(input:disabled) {
  opacity: 0.6;
  cursor: not-allowed;
}

input {
  flex: none;
  width: 20px;
  height: 20px;
}

/* Chart / Table 切换 */
.views {
  display: flex;
  padding: 4px;
  background: var(--bg);
  border-radius: 12px;
}

.views button {
  padding: 6px 18px;
  color: var(--text);
  background: none;
  border-color: transparent;
}

.views button[aria-pressed='true'] {
  color: var(--text-h);
  background: var(--card);
  box-shadow: 0 1px 4px rgba(13, 69, 52, 0.2);
}

.scale-row {
  margin-bottom: 8px;
}

/* 一句话结论 */
.verdict {
  margin: 24px 0 16px;
  font-size: 20px;
  line-height: 1.4;
}

.verdict strong {
  color: var(--text-h);
}

/* 每个场景一张小卡片 */
ul.summary {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: 12px;
  margin: 16px 0;
  padding: 0;
  list-style: none;
}

ul.summary li {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px;
  border: 1px solid var(--border);
  border-radius: 14px;
}

ul.summary li.best {
  background: var(--bg);
  border-color: var(--brand);
}

.name {
  font-weight: 600;
  color: var(--text-h);
}

.amount strong {
  font-size: 28px;
  font-weight: 800;
  color: var(--text-h);
}

.share {
  display: flex;
  gap: 2px;
  height: 8px;
  margin-top: auto;
}

/* 很小的类别也至少看得见一点颜色 */
.share i {
  flex: 1 0 4px;
  border-radius: 2px;
}

.detail {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 8px;
  justify-content: space-between;
  font-size: 14px;
}

.badge {
  font-weight: 600;
  color: var(--text-h);
}

.best .badge {
  color: var(--brand);
}

details {
  margin: 16px 0;
}

details p {
  margin-top: 8px;
  font-size: 14px;
}

details summary {
  padding: 8px 0;
  font-weight: 600;
  color: var(--brand);
  cursor: pointer;
}

/* Chart.js 按这个容器的大小画图 */
.chart {
  position: relative;
  height: 320px;
  overflow: hidden;
}

/* manipulation：iPhone 双击图表时不会放大整个页面 */
.zoomable {
  cursor: zoom-in;
  touch-action: manipulation;
  user-select: none;
  -webkit-user-select: none;
}

.chart-head {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  align-items: center;
  justify-content: space-between;
  margin: 16px 0 8px;
}

.chart-head h3 {
  margin: 0;
}

/* 当前坐标范围的小标签 */
.scale {
  padding: 6px 14px;
  font-size: 14px;
  font-weight: 400;
  color: var(--text-h);
  background: var(--bg);
  border-color: var(--border);
  border-radius: 999px;
}

.scale span {
  display: inline-block;
}

.scale strong {
  margin-right: 6px;
  color: var(--brand);
}

.pop-enter-active,
.pop-leave-active {
  transition: opacity 0.15s, transform 0.15s;
}

.pop-enter-from,
.pop-leave-to {
  opacity: 0;
  transform: scale(0.9);
}

@media (prefers-reduced-motion: reduce) {
  .pop-enter-active,
  .pop-leave-active {
    transition: none;
  }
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
