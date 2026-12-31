<script setup lang="ts">
// 文件说明：What changed：显示一个场景相对 Baseline 的活动变化和分类差值；数值来自 engine/changes.ts。
import { computed } from 'vue'
import { activityChanges, categoryDifferences } from './engine/changes'
import type { ActivityChange } from './engine/changes'
import { CATEGORY_SERIES } from './engine/comparison'
import { formatDifference } from './engine/format'
import type { CalculationResult, Factor } from './engine/types'

const props = defineProps<{
  baseline: CalculationResult
  scenario: CalculationResult
  factors: Factor[]
}>()

const changes = computed(() => activityChanges(props.baseline, props.scenario, props.factors))
const categories = computed(() => categoryDifferences(props.baseline, props.scenario))
const largest = computed(() => Math.max(...Object.values(categories.value).map(Math.abs)))

const amount = (value: number) => Number(value.toPrecision(6)).toLocaleString('en-US', { maximumFractionDigits: 6 })

function describe({ factor, from, to }: ActivityChange) {
  if (from === null) return `Added: ${amount(to!)} ${factor.unit}`
  if (to === null) return `Not in this scenario (baseline: ${amount(from)} ${factor.unit})`
  return `${amount(from)} → ${amount(to)} ${factor.unit}`
}
</script>

<template>
  <div class="changes">
    <h4>Activities</h4>
    <p v-if="!changes.length">All activities are the same as the baseline.</p>
    <ul v-else>
      <li v-for="change in changes" :key="change.factor.id" class="activity">
        <b>{{ change.factor.activity }}</b>
        <b class="kg">{{ formatDifference(change.differenceKg) }}</b>
        <span>{{ describe(change) }}</span>
      </li>
    </ul>

    <template v-if="largest > 0">
      <h4>Categories</h4>
      <ul>
        <li v-for="{ key, label, color } in CATEGORY_SERIES" :key="key" class="category">
          <span>{{ label }}</span>
          <!-- 中线是 Baseline：向左是减少，向右是增加 -->
          <span class="axis" aria-hidden="true">
            <i
              v-if="categories[key] !== 0"
              :class="{ less: categories[key] < 0 }"
              :style="{ width: `${Math.abs(categories[key]) / largest * 50}%`, background: color }"
            ></i>
          </span>
          <b class="kg">{{ formatDifference(categories[key]) }}</b>
        </li>
      </ul>
    </template>
  </div>
</template>

<style scoped>
.changes {
  padding: 0 16px 14px;
  font-size: 14px;
}

h4 {
  margin: 10px 0 2px;
  font-size: 15px;
  color: var(--text-h);
}

ul {
  margin: 0;
  padding: 0;
  list-style: none;
}

b {
  color: var(--text-h);
}

.kg {
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.activity {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 0 12px;
  padding: 7px 0;
  border-bottom: 1px solid var(--border);
}

.category {
  display: grid;
  grid-template-columns: 76px minmax(0, 1fr) 100px;
  gap: 10px;
  align-items: center;
  padding: 4px 0;
}

.axis {
  position: relative;
  height: 12px;
  background: linear-gradient(var(--control-border), var(--control-border)) center / 1px 100% no-repeat;
}

.axis i {
  position: absolute;
  left: 50%;
  height: 100%;
  min-width: 2px;
  border-radius: 0 3px 3px 0;
}

@media (prefers-reduced-motion: no-preference) {
  .axis i {
    transform-origin: left;
    animation: grow 0.5s ease-out;
  }

  .axis i.less {
    transform-origin: right;
  }
}

/* 从中线向两边长出 */
@keyframes grow {
  from {
    transform: scaleX(0);
  }
}

.axis i.less {
  right: 50%;
  left: auto;
  border-radius: 3px 0 0 3px;
}
</style>
