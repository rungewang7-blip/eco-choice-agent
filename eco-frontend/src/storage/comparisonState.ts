// 文件说明：记住对比页选了哪些场景和 Baseline。只存场景编号，只在当前标签页有效，不发送到服务器。
export interface ComparisonState {
  // null 表示用户没有选过，由界面自动选择
  chosen: number[] | null
  baseline: number | null
}

const KEY = 'ecochoice-comparison'
const EMPTY: ComparisonState = { chosen: null, baseline: null }

const isId = (value: unknown): value is number => Number.isInteger(value)

// 没有保存过、内容损坏、或浏览器不允许使用存储时，当作没有选过。
export function loadComparisonState(): ComparisonState {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) ?? 'null')
    return {
      chosen: Array.isArray(saved?.chosen) ? saved.chosen.filter(isId) : null,
      baseline: isId(saved?.baseline) ? saved.baseline : null
    }
  } catch {
    return { ...EMPTY }
  }
}

export function saveComparisonState(state: ComparisonState): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(state))
  } catch {
    // 存不了只是刷新后要重新选择，不影响使用
  }
}

// 规格书 PR4：Delete all 要清掉全部本地数据
export function clearComparisonState(): void {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // 同上
  }
}
