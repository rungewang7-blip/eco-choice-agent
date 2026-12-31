// 文件说明：对比页选择状态的存取测试。

/* @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearComparisonState, loadComparisonState, saveComparisonState } from '../src/storage/comparisonState'

const nothing = { chosen: null, baseline: null }

beforeEach(() => sessionStorage.clear())
afterEach(() => vi.restoreAllMocks())

describe('comparison state', () => {
  it('saves, loads and clears the selection', () => {
    expect(loadComparisonState()).toEqual(nothing)
    saveComparisonState({ chosen: [3, 1], baseline: 1 })
    expect(loadComparisonState()).toEqual({ chosen: [3, 1], baseline: 1 })
    clearComparisonState()
    expect(loadComparisonState()).toEqual(nothing)
  })

  it('ignores damaged data', () => {
    for (const text of ['{', '5', '{"chosen":"x","baseline":"y"}']) {
      sessionStorage.setItem('ecochoice-comparison', text)
      expect(loadComparisonState()).toEqual(nothing)
    }
  })

  it('keeps working when the browser blocks storage', () => {
    for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => { throw new Error('blocked') })
    }
    expect(loadComparisonState()).toEqual(nothing)
    expect(() => saveComparisonState({ chosen: [1], baseline: 1 })).not.toThrow()
    expect(() => clearComparisonState()).not.toThrow()
  })
})
