// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { escapeLayerDepth, pushEscapeLayer } from '@/lib/escape-layer'

function pressEscape() {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
}

afterEach(() => {
  // 每个用例结束都应回到空栈；这里兜底失败用例的残留，避免互相污染。
  expect(escapeLayerDepth()).toBe(0)
})

describe('浮层 Esc 栈', () => {
  it('多层同开时 Esc 只关最后打开的那层', () => {
    const drawer = vi.fn()
    const palette = vi.fn()
    const releaseDrawer = pushEscapeLayer(drawer)
    const releasePalette = pushEscapeLayer(palette)

    pressEscape()
    expect(palette).toHaveBeenCalledTimes(1)
    expect(drawer).not.toHaveBeenCalled()
    expect(escapeLayerDepth()).toBe(2)

    // 上层出栈后，下一次 Esc 才轮到抽屉。
    releasePalette()
    pressEscape()
    expect(drawer).toHaveBeenCalledTimes(1)
    expect(palette).toHaveBeenCalledTimes(1)

    releaseDrawer()
    expect(escapeLayerDepth()).toBe(0)
    // 栈空后 Esc 什么也不做，不再留着全局监听。
    pressEscape()
    expect(drawer).toHaveBeenCalledTimes(1)
  })

  it('出栈函数幂等：重复调用（StrictMode / 重复 cleanup）不会误删别的层', () => {
    const outer = vi.fn()
    const inner = vi.fn()
    const releaseOuter = pushEscapeLayer(outer)
    const releaseInner = pushEscapeLayer(inner)
    releaseInner()
    releaseInner()
    expect(escapeLayerDepth()).toBe(1)
    pressEscape()
    expect(outer).toHaveBeenCalledTimes(1)
    expect(inner).not.toHaveBeenCalled()
    releaseOuter()
  })

  it('非 Esc 按键不触发，且不干扰 Tab 之类的按键', () => {
    const close = vi.fn()
    const release = pushEscapeLayer(close)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    expect(close).not.toHaveBeenCalled()
    release()
  })

  it('空栈时按键不报错；重新入栈后监听恢复', () => {
    expect(() => pressEscape()).not.toThrow()
    const close = vi.fn()
    const release = pushEscapeLayer(close)
    pressEscape()
    expect(close).toHaveBeenCalledTimes(1)
    release()
  })

  it('Esc 被栈顶独占：同一 window 上后注册的 keydown 监听收不到事件', () => {
    const top = vi.fn()
    const release = pushEscapeLayer(top)
    // 模拟另一层也在 window 上注册了 keydown 监听（例如未来新增的 Esc 消费者）。
    const siblingA = vi.fn()
    const siblingB = vi.fn()
    window.addEventListener('keydown', siblingA)
    window.addEventListener('keydown', siblingB)
    try {
      pressEscape()
      expect(top).toHaveBeenCalledTimes(1)
      expect(siblingA).not.toHaveBeenCalled()
      expect(siblingB).not.toHaveBeenCalled()
    } finally {
      window.removeEventListener('keydown', siblingA)
      window.removeEventListener('keydown', siblingB)
      release()
    }
  })

  it('最后一个层出栈时摘掉 window 监听（不是留着空跑）', () => {
    const addSpy = vi.spyOn(window, 'addEventListener')
    const removeSpy = vi.spyOn(window, 'removeEventListener')
    try {
      const release = pushEscapeLayer(vi.fn())
      const added = addSpy.mock.calls.find(([type]) => type === 'keydown')?.[1]
      expect(added).toBeTypeOf('function')
      expect(removeSpy).not.toHaveBeenCalledWith('keydown', added)
      release()
      expect(removeSpy).toHaveBeenCalledWith('keydown', added)
    } finally {
      addSpy.mockRestore()
      removeSpy.mockRestore()
    }
  })

  it('两层共享同一个关闭函数引用时仍按各自入栈顺序出栈', () => {
    const close = vi.fn()
    const releaseOuter = pushEscapeLayer(close)
    const releaseInner = pushEscapeLayer(close)
    expect(escapeLayerDepth()).toBe(2)

    // 外层先于内层出栈（例如抽屉先关）：不能顺手把内层登记也删掉。
    releaseOuter()
    expect(escapeLayerDepth()).toBe(1)
    pressEscape()
    expect(close).toHaveBeenCalledTimes(1)
    expect(escapeLayerDepth()).toBe(1)

    releaseOuter()
    releaseInner()
    expect(escapeLayerDepth()).toBe(0)
    pressEscape()
    expect(close).toHaveBeenCalledTimes(1)
  })
})
