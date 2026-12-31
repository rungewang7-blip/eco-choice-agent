<script setup lang="ts">
// 文件说明：F5 对比图：选择场景和 Baseline，依次显示结论、图表、差异和数据说明；规则在 engine/comparison.ts。
import { ref, computed, onMounted, watch } from 'vue'
import ComparisonChart from './ComparisonChart.vue'
import { vReveal } from './reveal'
import WhatChanged from './WhatChanged.vue'
import { getFactors } from './api/factors'
import { getBenchmark } from './api/benchmark'
import { loadComparisonState, saveComparisonState } from './storage/comparisonState'
import { calculateReference } from './engine/benchmark'
import {
  MAX_COMPARED,
  CATEGORY_SERIES,
  compareWithBaseline,
  keyFinding,
  toComparisonEntry,
  toggleSelection
} from './engine/comparison'
import { DISCLAIMER, describeDifference, formatDifference, formatEmission } from './engine/format'
import type { BenchmarkResponse, ComparisonEntry, FactorsResponse, SavedScenario } from './engine/types'

const props = defineProps<{ scenarios: SavedScenario[] }>()
const emit = defineEmits<{ edit: [id: number] }>()

// 刷新页面后恢复上次的选择
const saved = loadComparisonState()

const referenceData = ref<FactorsResponse | null>(null)
const benchmark = ref<BenchmarkResponse | null>(null)
const loading = ref(true)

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
const chosen = ref(saved.chosen)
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

// 保存时用的因子版本和现在不同的场景
const recalculated = computed(() =>
  entries.value.filter(entry =>
    entry.savedFactorVersion && entry.savedFactorVersion !== referenceData.value?.factorVersion
  )
)

const view = ref<'chart' | 'table'>('chart')

// 用户选的 Baseline；没选过、或选的场景已不在对比里时，用第一个（最早建立的）场景
const chosenBaseline = ref(saved.baseline)
watch([chosen, chosenBaseline], () =>
  saveComparisonState({ chosen: chosen.value, baseline: chosenBaseline.value })
)
const rows = computed(() => compareWithBaseline(entries.value, chosenBaseline.value))
const finding = computed(() => keyFinding(rows.value))
const baseline = computed(() => rows.value.find(row => row.isBaseline))
const others = computed(() => rows.value.filter(row => !row.isBaseline))

// 列表上方已写明和谁比，所以去掉句尾的 than / as
const shortDifference = (percent: number) => describeDifference(percent).replace(/ (than|as)$/, '')
</script>

<template>
  <section id="comparison" v-reveal class="comparison card">
    <h2>Compare Scenarios</h2>

    <div v-if="loading" class="loading">
      <p role="status">Loading comparison...</p>
    </div>
    <template v-else-if="!referenceData">
      <p role="alert">Failed to load carbon factors</p>
      <button type="button" @click="load">Try again</button>
    </template>

    <template v-else>
      <fieldset>
        <legend>
          Choose up to {{ MAX_COMPARED }} scenarios
          <small aria-live="polite">({{ entries.length }} selected)</small>
        </legend>
        <label v-for="scenario in scenarios" :key="scenario.id" class="pill" :class="{ chosen: selectedIds.includes(scenario.id) }">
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
        <div v-if="finding" v-reveal class="finding" aria-live="polite">
          <!-- 结论换了内容时重新淡入，提示用户它变了 -->
          <div :key="`${finding.kind}-${finding.baseline.entry.id}-${finding.lowest?.entry.id}`" class="appear">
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
        </div>

        <div class="chart-head">
          <h3>Annual Emissions per Person <span class="unit">(kg CO₂e)</span></h3>
          <div class="views" role="group" aria-label="Show as">
            <button type="button" :aria-pressed="view === 'chart'" @click="view = 'chart'">Chart</button>
            <button type="button" :aria-pressed="view === 'table'" @click="view = 'table'">Table</button>
          </div>
        </div>
        <ComparisonChart
          v-show="view === 'chart'"
          :entries="entries"
          :baseline-id="baseline?.entry.id ?? null"
          :reference="reference"
          :reference-label="benchmark?.label ?? ''"
        />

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

        <section v-if="baseline && others.length" class="differences">
          <h3>What Changed</h3>
          <p>
            Compared with {{ baseline.entry.name }}, {{ formatEmission(baseline.entry.result.totalKgCO2e) }} kg CO₂e a year.
          </p>

          <details v-for="{ entry, isLowest, isComplete, differenceKg, percent, missing } in others" :key="entry.id" v-reveal class="scenario lift">
            <summary>
              <span class="name">{{ entry.name }} <span v-if="isLowest" class="tag">Lowest</span></span>
              <span class="difference" :class="{ lower: isComplete && differenceKg < 0 }">{{ differenceKg === 0 ? 'No difference' : formatDifference(differenceKg) }}</span>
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

            <WhatChanged class="appear" :baseline="baseline.entry.result" :scenario="entry.result" :factors="referenceData.factors" />
            <button type="button" class="edit" @click="emit('edit', entry.id)">Edit {{ entry.name }}</button>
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

      <div v-else class="empty">
        <template v-if="comparable.length">
          <h3>No scenario selected</h3>
          <p>Select a scenario above to see its footprint.</p>
        </template>
        <template v-else>
          <h3>Nothing to compare yet</h3>
          <p>Add at least one activity to a scenario and it will appear here.</p>
          <button type="button" @click="emit('edit', scenarios[0]!.id)">Add activities</button>
        </template>
      </div>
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

/* 切换按钮在凹槽里，悬停时不上浮 */
.views button:hover:not(:disabled) {
  box-shadow: none;
  transform: none;
}

.views button[aria-pressed='true'],
.views button[aria-pressed='true']:hover:not(:disabled) {
  color: var(--text-h);
  background: var(--card);
  box-shadow: 0 1px 4px rgba(13, 69, 52, 0.2);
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

/* 加载时先占好位置，内容出现时页面不会大幅跳动 */
.loading {
  min-height: 240px;
}

.empty {
  padding: 24px 16px;
  text-align: center;
  border: 1px dashed var(--control-border);
  border-radius: 14px;
}

.empty h3 {
  margin: 0 0 4px;
}

.empty button {
  margin-top: 14px;
}

.edit {
  margin: 0 16px 16px;
}

/* 每个场景一行，点开看 What changed */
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

.scenario > p {
  margin: 0 16px 10px;
}

.check {
  padding: 8px 12px;
  font-size: 14px;
  color: #7a4b00;
  background: #fff6e3;
  border-radius: 8px;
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
