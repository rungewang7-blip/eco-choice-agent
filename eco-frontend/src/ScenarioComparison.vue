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
  compareWithBaseline,
  keyFinding,
  toComparisonEntry,
  toDatasets,
  toggleSelection
} from './engine/comparison'
import { DISCLAIMER, describeDifference, formatEmission } from './engine/format'
import type { BenchmarkResponse, Category, ComparisonEntry, FactorsResponse, SavedScenario } from './engine/types'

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

// 用户选的 Baseline；没选过、或选的场景已不在对比里时，用第一个（最早建立的）场景
const chosenBaseline = ref<number | null>(null)
const rows = computed(() => compareWithBaseline(entries.value, chosenBaseline.value))
const finding = computed(() => keyFinding(rows.value))
const baseline = computed(() => rows.value.find(row => row.isBaseline))
const others = computed(() => rows.value.filter(row => !row.isBaseline))

// 列表上方已写明和谁比，所以去掉句尾的 than / as
const shortDifference = (percent: number) => describeDifference(percent).replace(/ (than|as)$/, '')

const share = (entry: ComparisonEntry, key: Category) =>
  entry.result.totalKgCO2e > 0 ? entry.result.categoryTotals[key] / entry.result.totalKgCO2e * 100 : 0

const signed = (kg: number) =>
  kg === 0 ? 'No difference' : `${kg < 0 ? '−' : '+'}${formatEmission(Math.abs(kg))} kg`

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

      <label v-if="entries.length > 1" class="baseline-choice">
        <b>Baseline</b>
        <select :value="baseline?.entry.id" @change="chosenBaseline = Number(($event.target as HTMLSelectElement).value)">
          <option v-for="entry in entries" :key="entry.id" :value="entry.id">{{ entry.name }}</option>
        </select>
        <small>All differences are measured against it.</small>
      </label>

      <template v-if="entries.length">
        <div v-if="finding" class="finding" aria-live="polite">
          <template v-if="finding.kind === 'reduction'">
            <p>Potential reduction</p>
            <p class="saving">
              <strong>{{ formatEmission(-finding.lowest.differenceKg) }}</strong> kg CO₂e a year
            </p>
            <p>
              <b>{{ finding.lowest.entry.name }}</b> would be
              {{ describeDifference(finding.lowest.percent ?? 0) }} your baseline,
              <b>{{ finding.baseline.entry.name }}</b>.
            </p>
          </template>
          <template v-else-if="finding.kind === 'single'">
            <h3>{{ finding.baseline.entry.name }}: {{ formatEmission(finding.baseline.entry.result.totalKgCO2e) }} kg CO₂e a year</h3>
            <p>Add a second scenario to see what would change.</p>
          </template>
          <template v-else-if="finding.kind === 'baselineLowest'">
            <h3>{{ finding.baseline.entry.name }} is already the lowest</h3>
            <p>None of the other complete scenarios has a lower footprint.</p>
          </template>
          <template v-else-if="finding.kind === 'same'">
            <h3>No difference</h3>
            <p>These scenarios have the same footprint.</p>
          </template>
          <template v-else-if="finding.kind === 'zeroBaseline'">
            <h3>Your baseline has no emissions</h3>
            <p>Every amount in {{ finding.baseline.entry.name }} is 0. Choose another baseline to compare.</p>
          </template>
          <template v-else>
            <h3>No fair comparison yet</h3>
            <p>The other scenarios have missing or zero activities. Check them below.</p>
          </template>
        </div>

        <div class="chart-head">
          <h3>Annual Emissions per Person <span class="unit">(kg CO₂e)</span></h3>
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
            {{ benchmark?.label }}.
          </small>
        </p>
        <p v-else>
          <small>No reference line: the reference is unavailable or uses a different factor version.</small>
        </p>

        <section v-if="baseline && others.length" class="differences">
          <h3>Differences</h3>
          <p>
            Compared with {{ baseline.entry.name }}, {{ formatEmission(baseline.entry.result.totalKgCO2e) }} kg CO₂e a year.
          </p>

          <details v-for="{ entry, isLowest, isComplete, differenceKg, percent, missing } in others" :key="entry.id" class="scenario">
            <summary>
              <span class="name">{{ entry.name }} <span v-if="isLowest" class="tag">Lowest</span></span>
              <span class="difference" :class="{ lower: isComplete && differenceKg < 0 }">{{ signed(differenceKg) }}</span>
              <span class="detail">{{ formatEmission(entry.result.totalKgCO2e) }} kg CO₂e a year</span>
              <span class="detail">
                <template v-if="!isComplete">Check inputs</template>
                <template v-else-if="percent !== null && differenceKg !== 0">{{ shortDifference(percent) }}</template>
              </span>
            </summary>

            <p v-if="entry.result.totalKgCO2e === 0" class="check">Every amount is 0, so this is not counted as the lowest scenario.</p>
            <p v-else-if="missing.length" class="check">
              No activities in: {{ missing.join(', ') }}. The difference may be missing data, not a reduction.
            </p>

            <ul class="categories">
              <li v-for="series in CATEGORY_SERIES" :key="series.key">
                <span>{{ series.label }}</span>
                <!-- 颜色与图表相同，长度是占本场景总量的比例 -->
                <span class="share" aria-hidden="true">
                  <i :style="{ width: `${share(entry, series.key)}%`, background: series.color }"></i>
                </span>
                <b>{{ formatEmission(entry.result.categoryTotals[series.key]) }} kg</b>
              </li>
            </ul>
          </details>
        </section>

        <details class="about">
          <summary>About this data</summary>
          <p><b>Baseline</b>: the scenario you choose. All differences and percentages use it.</p>
          <p><b>Reference resident</b>: the dashed line in the chart, an illustrative resident. It is not used for the differences (status: {{ benchmark?.status ?? 'unavailable' }}).</p>
          <p><b>Lowest</b>: the smallest total among complete scenarios. Scenarios with only zeros or missing categories are left out.</p>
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
  margin: 12px 0 16px;
  padding: 0;
  border: 0;
}

legend {
  margin-bottom: 8px;
  padding: 0;
}

fieldset label {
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

fieldset label.chosen {
  color: var(--text-h);
  background: var(--bg);
  border-color: var(--brand);
}

fieldset label:has(input:disabled) {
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

.baseline-choice {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 12px;
  align-items: center;
}

.baseline-choice select {
  max-width: 100%;
}

b {
  color: var(--text-h);
}

/* 核心结论 */
.finding {
  margin: 20px 0 28px;
  padding: 16px 20px;
  background: var(--bg);
  border-radius: 14px;
}

.finding h3 {
  margin: 0 0 4px;
}

.saving {
  font-weight: 700;
  color: var(--brand);
}

.saving strong {
  font-size: 36px;
  font-weight: 800;
  line-height: 1.2;
}

/* 每个场景一行，点开看分类数值 */
.differences {
  margin: 28px 0 20px;
}

.differences h3 {
  margin: 0;
}

.differences > p,
.detail {
  font-size: 14px;
}

.scenario {
  margin-top: 10px;
  border: 1px solid var(--border);
  border-radius: 14px;
}

.scenario summary {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 2px 12px;
  padding: 12px 40px 12px 16px;
  font-weight: 400;
  color: var(--text);
  list-style: none;
  border-radius: 14px;
}

.scenario summary::-webkit-details-marker {
  display: none;
}

/* 右边的箭头 */
.scenario summary::after {
  position: absolute;
  top: calc(50% - 7px);
  right: 18px;
  width: 8px;
  height: 8px;
  border: solid var(--brand);
  border-width: 0 2px 2px 0;
  transform: rotate(45deg);
  content: '';
}

.scenario[open] summary::after {
  top: calc(50% - 2px);
  transform: rotate(-135deg);
}

.name,
.difference {
  font-weight: 700;
  color: var(--text-h);
}

.difference,
.difference ~ .detail:last-child {
  text-align: right;
}

.difference.lower {
  color: var(--brand);
}

.tag {
  display: inline-block;
  padding: 0 10px;
  font-size: 13px;
  font-weight: 600;
  color: var(--brand);
  border: 1px solid var(--brand);
  border-radius: 999px;
}

.scenario > p,
.categories {
  margin: 0 16px 14px;
}

.check {
  padding: 8px 12px;
  font-size: 14px;
  color: #7a4b00;
  background: #fff6e3;
  border-radius: 8px;
}

.categories {
  padding: 0;
  font-size: 14px;
  list-style: none;
}

.categories li {
  display: grid;
  grid-template-columns: 76px minmax(0, 1fr) 84px;
  gap: 12px;
  align-items: center;
  padding: 4px 0;
}

.categories b {
  text-align: right;
}

.share {
  height: 8px;
  background: var(--bg);
  border-radius: 4px;
}

.share i {
  display: block;
  height: 100%;
  border-radius: 4px;
}

.about {
  margin: 16px 0;
}

.about p {
  margin-top: 8px;
  font-size: 14px;
}

.unit {
  white-space: nowrap;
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
