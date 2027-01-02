import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { createInertCounter } from '@/lib/focus'
import { pushEscapeLayer } from '@/lib/escape-layer'
import { useT } from '@/lib/i18n'

interface DialogProps {
  open: boolean
  title: string
  onClose: () => void
  /** 'lg' widens the panel for long-form content (Relay prompt reading). */
  size?: 'md' | 'lg'
  /** Optional first target (command palette search box); falls back to the first focusable. */
  initialFocus?: RefObject<HTMLElement | null>
  children: ReactNode
}

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** 与 `.dc-dialog-exit` 的动画时长保持一致。 */
const EXIT_MS = 170

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

/** Shared across every Dialog instance so nested modals keep the app inert. */
const inertCounter = createInertCounter((active) => {
  const appRoot = document.getElementById('root')
  if (active) appRoot?.setAttribute('inert', '')
  else appRoot?.removeAttribute('inert')
})

/**
 * Minimal modal (no Radix by decision): Esc + backdrop click to close,
 * bottom sheet on mobile / centered card from sm up.
 *
 * Rendered through a portal into <body> so `position: fixed` is always
 * viewport-relative — an animated ancestor with a transform would otherwise
 * become the containing block and push the sheet to the end of the document.
 * While open the app root is `inert` and Tab cycles inside the panel; on close
 * focus returns to whatever opened the dialog (§audit P2-7 / WCAG 2.4.3).
 * On narrow screens the panel is bounded to the viewport, the close button is
 * a 44px target, and the body scrolls internally with Home-Indicator room.
 *
 * v0.2.6 exit: `open` 变 false 时不立即卸载，而是挂 170ms 的退出动画再移除。
 * 退出期间 inert 计数不释放（否则背景会在面板还没消失时可点），
 * 焦点归还也推迟到真正卸载时。
 */
export function Dialog({ open, title, onClose, size = 'md', initialFocus, children }: DialogProps) {
  const t = useT()
  const panelRef = useRef<HTMLDivElement>(null)
  // Keep the latest callback without re-running the focus effect on every render.
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  // 渲染期派生（与 AppShell 的路由收起同一写法）：不在 effect 里同步 setState。
  const [mounted, setMounted] = useState(open)
  const [exiting, setExiting] = useState(false)
  if (open && !mounted) {
    setMounted(true)
    setExiting(false)
  } else if (open && exiting) {
    // 退出动画期间被重新打开：撤销退出，别让定时器把它卸掉。
    setExiting(false)
  } else if (!open && mounted && !exiting) {
    setExiting(true)
  }

  useEffect(() => {
    if (!mounted || !exiting) return
    const id = window.setTimeout(
      () => {
        setMounted(false)
        setExiting(false)
      },
      prefersReducedMotion() ? 0 : EXIT_MS,
    )
    return () => window.clearTimeout(id)
  }, [mounted, exiting])

  useEffect(() => {
    if (!mounted) return
    const panel = panelRef.current
    const previouslyFocused = document.activeElement as HTMLElement | null
    // Counted: closing an inner dialog must not un-inert the app behind an outer one.
    inertCounter.acquire()

    const items = () =>
      Array.from(panel?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter(
        (el) => el.offsetParent !== null,
      )

    ;(initialFocus?.current ?? items()[0])?.focus()

    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return
      const list = items()
      if (list.length === 0) {
        event.preventDefault()
        return
      }
      const first = list[0]
      const last = list[list.length - 1]
      const active = document.activeElement
      if (!panel?.contains(active)) {
        event.preventDefault()
        first.focus()
      } else if (event.shiftKey && active === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && active === last) {
        event.preventDefault()
        first.focus()
      }
    }

    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      inertCounter.release()
      // 归还焦点但不滚动：对话框是固定层，打开时页面没动，关闭时也不该跳。
      // 归还到 <main>（路由聚焦的产物）时，浏览器默认会把容器顶端滚到视口上沿，
      // 窄屏上正好被 64px 吸顶栏盖住，表现为「关掉引导后页面整体上跳一截」。
      previouslyFocused?.focus?.({ preventScroll: true })
    }
    // Callers must pass a stable ref (useRef), so this only re-runs with mounting.
  }, [mounted, initialFocus])

  // Esc 交给浮层栈调度：只有最后打开的那层响应（移动抽屉与命令面板/
  // 确认框同开时不再一次全关）。退场一开始就出栈，连按两次 Esc 时
  // 第二下关的是下一层，而不是被正在淡出的面板吞掉。
  const escapeActive = mounted && !exiting
  useEffect(() => {
    if (!escapeActive) return
    return pushEscapeLayer(() => onCloseRef.current())
  }, [escapeActive])

  if (!mounted) return null
  return createPortal(
    <div
      className={`dc-glass-scrim fixed inset-0 z-[var(--z-modal)] flex items-end justify-center sm:items-center sm:p-6 ${
        exiting ? 'dc-scrim-exit' : 'dc-scrim-enter'
      }`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`dc-safe-bottom flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-lg border border-hairline bg-surface-1 shadow-modal sm:rounded-lg ${
          size === 'lg' ? 'sm:max-w-2xl' : 'sm:max-w-lg'
        } ${exiting ? 'dc-dialog-exit' : 'dc-dialog-enter'}`}
      >
        <header className="flex items-center gap-3 border-b border-hairline px-4 py-3 sm:px-5 sm:py-4">
          <h2 className="min-w-0 flex-1 text-subhead text-ink">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="flex size-11 shrink-0 items-center justify-center rounded-btn text-xl leading-none text-ink-muted transition-colors hover:bg-surface-2 hover:text-ink"
          >
            ×
          </button>
        </header>
        <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5 sm:py-5">{children}</div>
      </div>
    </div>,
    document.body,
  )
}
