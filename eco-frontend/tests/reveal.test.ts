// 文件说明：v-reveal 测试：内容最终一定可见，动画只播放一次。

/* @vitest-environment jsdom */

import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { vReveal } from '../src/reveal'

const onReveal = vi.fn()
const show = () => mount(
  { template: '<p v-reveal="onReveal">Text</p>', setup: () => ({ onReveal }) },
  { global: { directives: { reveal: vReveal } } }
)

function stubObserver() {
  let notify: (visible: boolean) => void = () => {}
  const disconnect = vi.fn()
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
      notify = visible => callback([{ isIntersecting: visible }])
    }
    observe() {}
    disconnect = disconnect
  })
  return { notify: (visible: boolean) => notify(visible), disconnect }
}

afterEach(() => {
  vi.unstubAllGlobals()
  onReveal.mockClear()
})

describe('v-reveal', () => {
  it('shows the content directly when the browser has no IntersectionObserver', () => {
    expect(show().element.style.opacity).toBe('')
  })

  it('shows the content directly when the user prefers reduced motion', () => {
    stubObserver()
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    expect(show().element.style.opacity).toBe('')
  })

  it('hides the content until it is on screen, then animates once', () => {
    const { notify, disconnect } = stubObserver()
    const element = show().element as HTMLElement
    element.animate = vi.fn()
    expect(element.style.opacity).toBe('0')

    notify(false)
    expect(element.style.opacity).toBe('0')

    notify(true)
    expect(element.style.opacity).toBe('')
    expect(element.animate).toHaveBeenCalledTimes(1)
    expect(onReveal).toHaveBeenCalledTimes(1)
    expect(disconnect).toHaveBeenCalled()
  })
})
