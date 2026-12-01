/**
 * 指针位置 → CSS 变量（v0.2.6）。
 *
 * 只做一件事：把指针在元素内的相对位置写成 `--dc-mx` / `--dc-my`（百分比），
 * 光长什么样由 CSS 决定（`.dc-liquid` 的按钮高光、`.dc-spot` 的卡片柔光）。
 *
 * 三条约束：
 * - 每帧最多写一次（rAF 合帧），mousemove 的高频不再逐次触发样式重算；
 * - 离开时回到中心，下次进入时高光不会从上次的旧位置滑过来；
 * - 卸载时取消挂起的帧，避免对已移除的节点写样式。
 *
 * 触屏（`hover: none`）与 reduced-motion 由 CSS 那侧关掉，这里不判断——
 * 判断只该有一处，否则两条分支会漂移。
 */
import { useEffect, useRef, type PointerEvent } from 'react'

export interface PointerGlowHandlers<T extends HTMLElement> {
  onPointerMove: (event: PointerEvent<T>) => void
  onPointerLeave: (event: PointerEvent<T>) => void
}

export function usePointerGlow<T extends HTMLElement>(): PointerGlowHandlers<T> {
  const frame = useRef(0)

  useEffect(
    () => () => {
      if (frame.current && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(frame.current)
      }
      frame.current = 0
    },
    [],
  )

  function onPointerMove(event: PointerEvent<T>) {
    if (frame.current) return
    const el = event.currentTarget
    const rect = el.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return
    const mx = ((event.clientX - rect.left) / rect.width) * 100
    const my = ((event.clientY - rect.top) / rect.height) * 100
    frame.current = window.requestAnimationFrame(() => {
      frame.current = 0
      el.style.setProperty('--dc-mx', `${mx}%`)
      el.style.setProperty('--dc-my', `${my}%`)
    })
  }

  function onPointerLeave(event: PointerEvent<T>) {
    if (frame.current && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(frame.current)
      frame.current = 0
    }
    event.currentTarget.style.setProperty('--dc-mx', '50%')
    event.currentTarget.style.setProperty('--dc-my', '50%')
  }

  return { onPointerMove, onPointerLeave }
}
