// 文件说明：v-reveal 指令：元素第一次滚动到屏幕内时，淡入并上移一次。
// v-reveal="函数"：出现时顺便调用一次，例如让图表的柱子长起来。
import type { Directive } from 'vue'

export const prefersReducedMotion = () =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

const observers = new WeakMap<HTMLElement, IntersectionObserver>()

export const vReveal: Directive<HTMLElement, (() => void) | undefined> = {
  mounted(element, { value: onReveal }) {
    // 用户要求减少动画、或浏览器不支持时，内容直接显示
    if (prefersReducedMotion() || !('IntersectionObserver' in window)) return

    element.style.opacity = '0'
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return
      observer.disconnect()
      element.style.opacity = ''
      element.animate(
        [{ opacity: 0, transform: 'translateY(20px)' }, { opacity: 1, transform: 'none' }],
        { duration: 450, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' }
      )
      onReveal?.()
    }, { rootMargin: '0px 0px -6% 0px' })
    observer.observe(element)
    observers.set(element, observer)
  },
  unmounted(element) {
    observers.get(element)?.disconnect()
  }
}
