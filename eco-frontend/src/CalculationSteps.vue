<script setup lang="ts">
// 文件说明：计算过程动画：每个活动依次显示"填的数量 → 查因子 → 相乘"，最后加总。
// 只展示 calculate.ts 的结果，不重新计算；动画全部用 CSS，内容始终在页面上。
import { computed, ref } from 'vue'
import { explainItem, formatEmission } from './engine/format'
import { toFactorQuantity } from './engine/units'
import type { CalculationResult, Factor } from './engine/types'

const props = defineProps<{ result: CalculationResult; factors: Factor[] }>()

// 每展开一次或点 Replay，playId 加 1，Vue 重建列表，动画从头播放
// 播完就停：之后修改数量时直接更新数字，不会再次隐藏
const playing = ref(false)
const playId = ref(0)
function play() {
  playId.value++
  playing.value = true
}
function onToggle(event: Event) {
  if ((event.target as HTMLDetailsElement).open) play()
  else playing.value = false
}

// 每个活动最多 2.4 秒；活动多时加快，总时长不超过约 10 秒
const secondsEach = computed(() => Math.min(2.4, 10 / props.result.items.length))

const steps = computed(() =>
  props.result.items.flatMap((item, index) => {
    const factor = props.factors.find(f => f.id === item.factorId)
    if (!factor) return []
    // 查因子时先滚过几个别的因子，最后停在用到的这一个
    const others = props.factors.filter(f => f.id !== factor.id).slice(0, 5)
    const quantity = Number(toFactorQuantity(item.quantity, item.unit, factor).toPrecision(6))
    return [{ item, factor, quantity, reel: [...others, factor], start: index * secondsEach.value }]
  })
)
const sum = computed(() => props.result.items.map(item => formatEmission(item.kgCO2e)).join(' + '))
</script>

<template>
  <details class="explain" @toggle="onToggle">
    <summary>How is this calculated?</summary>

    <div :key="playId" :class="{ playing }" :style="{ '--each': `${secondsEach}s` }">
      <ol>
        <li v-for="({ item, factor, quantity, reel, start }, index) in steps" :key="index" class="step" :style="{ '--start': `${start}s` }">
          <!-- 读屏软件只读这一行完整算式 -->
          <span class="sr-only">{{ explainItem(item, factor) }}</span>
          <div aria-hidden="true">
            <strong>{{ factor.activity }}</strong>
            <p class="step s1">
              <span>Your amount</span>
              <b>{{ item.quantity }} {{ item.unit }}<template v-if="item.unit !== factor.unit"> = {{ quantity }} {{ factor.unit }}</template></b>
            </p>
            <p class="step s2">
              <span>Look up the factor (kg CO₂e)</span>
              <span class="window">
                <span class="reel" :style="{ '--rows': reel.length - 1 }">
                  <b v-for="row in reel" :key="row.id">{{ row.kgCO2ePerUnit }} per {{ row.unit }}</b>
                </span>
              </span>
            </p>
            <p class="step s3">
              <span>Multiply</span>
              <b>{{ quantity }} × {{ factor.kgCO2ePerUnit }} = <em>{{ formatEmission(item.kgCO2e) }} kg CO₂e</em></b>
            </p>
          </div>
          <small class="step s3">
            Source: {{ factor.source }} ({{ factor.sourceYear }}) ·
            <a :href="factor.sourceUrl" target="_blank" rel="noopener noreferrer">view source</a>
          </small>
        </li>
      </ol>

      <p class="step sum" @animationend="playing = false" :style="{ '--start': `${steps.length * secondsEach}s` }">
        <span>Add everything up</span>
        <b><template v-if="steps.length > 1">{{ sum }} = </template><em>{{ formatEmission(result.totalKgCO2e) }} kg CO₂e</em></b>
      </p>
      <p><small>Factors come from version {{ result.factorVersion }}. Numbers are rounded only for display.</small></p>
    </div>

    <button type="button" class="replay" @click="play">Replay</button>
  </details>
</template>

<style scoped>
summary {
  cursor: pointer;
  font-weight: 600;
  color: var(--brand);
}

ol {
  margin: 12px 0;
  padding: 0;
  list-style: none;
}

li {
  margin: 0 0 12px;
  padding: 14px 16px;
  border: 1px solid var(--border);
  border-radius: 12px;
}

strong {
  display: block;
  color: var(--text-h);
}

p.step {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 16px;
  justify-content: space-between;
  padding: 6px 0;
}

b {
  color: var(--text-h);
  font-variant-numeric: tabular-nums;
}

em {
  font-style: normal;
  color: var(--brand);
}

p.sum {
  padding: 14px 16px;
  background: var(--bg);
  border-radius: 12px;
}

.sum em {
  font-size: 20px;
}

/* 查因子：窗口只露出一行，里面的列表向上滚，停在最后一行 */
.window {
  height: var(--row, 1.6em);
  overflow: hidden;
}

.reel {
  display: flex;
  flex-direction: column;
  transform: translateY(calc(var(--rows) * -1 * var(--row, 1.6em)));
}

.reel b {
  height: var(--row, 1.6em);
  line-height: 1.6;
  text-align: right;
  white-space: nowrap;
}

a {
  color: var(--brand);
}

.replay {
  margin-top: 12px;
}

/* 手机上标签和数值上下排，数值统一靠左 */
@media (max-width: 600px) {
  .reel b {
    text-align: left;
  }
}

/* 最窄的手机上 "0.10385 per passenger.km" 要占两行 */
@media (max-width: 370px) {
  .window {
    --row: 3.2em;
  }

  .reel b {
    white-space: normal;
  }
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}

.playing .step {
  animation: step-in 0.35s ease-out backwards;
  animation-delay: calc(var(--start) + var(--each) * var(--at, 0));
}

.s1 { --at: 0.1; }
.s2 { --at: 0.3; }
.s3 { --at: 0.75; }

.playing .reel {
  animation: roll calc(var(--each) * 0.35) cubic-bezier(0.2, 0.7, 0.2, 1) backwards;
  animation-delay: calc(var(--start) + var(--each) * 0.36);
}

@keyframes step-in {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
}

@keyframes roll {
  from {
    transform: none;
  }
}

/* 系统设置了减少动画时，直接显示全部步骤 */
@media (prefers-reduced-motion: reduce) {
  .playing .step,
  .playing .reel {
    animation: none;
  }

  .replay {
    display: none;
  }
}
</style>
