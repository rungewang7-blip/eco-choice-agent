<script setup lang="ts">
// 文件说明：F5 对比图：用 Chart.js 画堆叠柱和参考线，处理点按看数值、缩放和参考线开关。
import { ref, computed, onBeforeUnmount, watch } from 'vue'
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
import { prefersReducedMotion, vReveal } from './reveal'
import { CATEGORY_SERIES, axisMaximum, canFitToBars, chartLabel, toDatasets } from './engine/comparison'
import { formatEmission } from './engine/format'
import type { CalculationResult, ComparisonEntry } from './engine/types'

// 只注册用到的部分，减小打包体积
Chart.register(BarController, BarElement, CategoryScale, LinearScale, Legend, Tooltip)

const props = defineProps<{
  entries: ComparisonEntry[]
  baselineId: number | null
  reference: CalculationResult | null
  referenceLabel: string
}>()

const canvas = ref<HTMLCanvasElement | null>(null)

// 规格书要求有参考线，所以默认显示；关掉以后纵轴只按柱子的高度
const showLine = ref(true)
const line = computed(() => showLine.value ? props.reference : null)

// 参考线比柱子高很多时，可以放大到柱子的大小，再恢复
const fitted = ref(false)
const canFit = computed(() => canFitToBars(props.entries, line.value))
const isFitted = computed(() => fitted.value && canFit.value)
const axisTarget = computed(() => axisMaximum(props.entries, isFitted.value ? null : line.value))
// 图表实际显示的最大刻度
const axisEnd = ref(0)

// 图表第一次滚动到屏幕内时，柱子从 0 长起来
let revealed = false
function growBars() {
  revealed = true
  if (!chart) return
  chart.reset()
  chart.options.animation = GROW
  chart.update()
}

// 点过的柱子；场景被取消勾选后自动消失
const pickedId = ref<number | null>(null)
const picked = computed(() => props.entries.find(entry => entry.id === pickedId.value))

const isTouch = window.matchMedia?.('(pointer: coarse)').matches ?? false

let chart: Chart<'bar'> | undefined
const GROW = { duration: 700, easing: 'easeOutQuart' } as const

// 只改刻度、不重建图表，柱子会平滑变化；系统设置了减少动画时直接切换
function updateAxis() {
  if (!chart) return
  chart.options.animation = prefersReducedMotion() ? false : { duration: 450 }
  chart.options.scales!.y!.suggestedMax = axisTarget.value
  chart.update()
  axisEnd.value = chart.scales.y!.max
}

function toggleScale() {
  if (!canFit.value) return
  fitted.value = !fitted.value
  updateAxis()
}

function toggleLine() {
  showLine.value = !showLine.value
  fitted.value = false
  updateAxis()
}

// 单击显示这根柱子的数值；双击是缩放的快捷方式。
// 手机浏览器不一定触发 dblclick，所以自己判断两次点击的间隔。
let lastClick = -Infinity
function onChartClick(event: MouseEvent) {
  const isDouble = event.timeStamp - lastClick < 400
  lastClick = isDouble ? -Infinity : event.timeStamp
  if (isDouble) return toggleScale()

  const [hit] = chart?.getElementsAtEventForMode(event, 'index', { intersect: false }, true) ?? []
  if (!hit) return
  pickedId.value = props.entries[hit.index]?.id ?? null
  chart?.draw()
}

// Chart.js 没有自带的两样东西：点过的柱子后面的浅色底，和参考线
const overlay: Plugin<'bar'> = {
  id: 'overlay',
  beforeDatasetsDraw({ ctx, chartArea, scales }) {
    const index = props.entries.findIndex(entry => entry.id === pickedId.value)
    if (index < 0) return
    const width = chartArea.width / props.entries.length
    ctx.save()
    ctx.fillStyle = 'rgba(12, 123, 80, 0.08)'
    ctx.fillRect(scales.x!.getPixelForValue(index) - width / 2, chartArea.top, width, chartArea.height)
    ctx.restore()
  },
  afterDatasetsDraw({ ctx, chartArea, scales }) {
    if (!line.value) return
    const y = scales.y!.getPixelForValue(line.value.totalKgCO2e)
    // 放大后参考线在图的上方，不画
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

// 换了场景时柱子重新长起；只是修改数量时直接更新，不会每次按键都播放
let shownIds = ''

// 数据变化后重画；flush: 'post' 保证 canvas 已经在页面上
watch(() => [props.entries, props.reference, props.baselineId, canvas.value], () => {
  chart?.destroy()
  chart = undefined
  if (!canvas.value) return

  const ids = props.entries.map(entry => entry.id).join()
  const grow = revealed && ids !== shownIds && !prefersReducedMotion()
  shownIds = ids

  chart = new Chart(canvas.value, {
    type: 'bar',
    data: {
      labels: props.entries.map(entry =>
        chartLabel(entry.name, props.entries.length > 1 && entry.id === props.baselineId)
      ),
      datasets: toDatasets(props.entries).map(dataset => ({
        ...dataset,
        maxBarThickness: 48,
        borderColor: '#fff',
        borderWidth: { top: 2 }
      }))
    },
    options: {
      animation: grow ? GROW : false,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      scales: {
        x: { stacked: true, grid: { display: false }, ticks: { autoSkip: false, font: { size: 11 } } },
        y: {
          stacked: true,
          beginAtZero: true,
          suggestedMax: axisTarget.value
        }
      },
      plugins: {
        // 关掉点击图例隐藏类别，否则柱子总高会和总量不一致
        legend: { position: 'bottom', labels: { boxWidth: 12 }, onClick: () => {} },
        tooltip: {
          // 触屏上浮窗会被手指挡住，改为在图下方显示数值
          enabled: !isTouch,
          callbacks: {
            label: item => `${item.dataset.label}: ${formatEmission(item.parsed.y ?? 0)} kgCO₂e`
          }
        }
      }
    },
    plugins: [overlay]
  })
  axisEnd.value = chart.scales.y!.max
}, { flush: 'post', immediate: true })

onBeforeUnmount(() => chart?.destroy())
</script>

<template>
  <div>
    <div class="tools">
      <label v-if="reference">
        <input type="checkbox" :checked="showLine" @change="toggleLine" />
        Reference line
      </label>
      <span class="scale">
        <span aria-live="polite">0 – {{ axisEnd.toLocaleString('en-US') }} kg</span>
        <button v-if="canFit" type="button" @click="toggleScale">{{ isFitted ? 'Reset zoom' : 'Zoom in' }}</button>
      </span>
    </div>

    <div v-reveal="growBars" class="chart" @click="onChartClick">
      <canvas ref="canvas" role="img" aria-label="Stacked bar chart of the selected scenarios. The Table view has the same values."></canvas>
    </div>

    <div class="picked" aria-live="polite">
      <Transition name="fade" mode="out-in">
        <p v-if="picked" :key="picked.id">
          <b>{{ picked.name }}: {{ formatEmission(picked.result.totalKgCO2e) }} kg</b>
          <span v-for="{ key, label, color } in CATEGORY_SERIES" :key="key">
            <i :style="{ background: color }"></i>{{ label }} {{ formatEmission(picked.result.categoryTotals[key]) }}
          </span>
        </p>
        <p v-else class="hint">{{ isTouch ? 'Tap' : 'Click' }} a bar to see its values.</p>
      </Transition>
    </div>

    <p v-if="line" class="caption">
      {{ isFitted ? 'Reference (above this chart)' : 'Dashed line' }}:
      {{ formatEmission(line.totalKgCO2e) }} kgCO₂e.
      {{ referenceLabel }}.
    </p>
    <p v-else-if="!reference" class="caption">
      No reference line: the reference is unavailable or uses a different factor version.
    </p>
  </div>
</template>

<style scoped>
.tools {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 8px;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
  font-size: 14px;
}

label {
  display: flex;
  gap: 8px;
  align-items: center;
  min-height: 44px;
  cursor: pointer;
}

input {
  width: 20px;
  height: 20px;
  margin: 0;
}

.scale {
  display: flex;
  gap: 8px;
  align-items: center;
  min-height: 44px;
  margin-left: auto;
}

.scale button {
  padding: 8px 10px;
  font-size: 14px;
}

/* Chart.js 按这个容器的大小画图。manipulation：iPhone 双击图表时不会放大整个页面 */
.chart {
  position: relative;
  height: 320px;
  overflow: hidden;
  cursor: pointer;
  touch-action: manipulation;
  user-select: none;
  -webkit-user-select: none;
}

.picked {
  margin: 8px 0;
  font-size: 14px;
}

.picked p {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 16px;
  padding: 10px 14px;
  border: 1px solid var(--border);
  border-radius: 12px;
}

.picked .hint {
  border: 0;
  justify-content: center;
}

.picked b {
  flex-basis: 100%;
  color: var(--text-h);
}

.picked i {
  display: inline-block;
  width: 10px;
  height: 10px;
  margin-right: 6px;
  border-radius: 2px;
}

.caption {
  font-size: 14px;
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.15s;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .fade-enter-active,
  .fade-leave-active {
    transition: none;
  }
}
</style>
