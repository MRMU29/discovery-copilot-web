import { forwardRef, type ButtonHTMLAttributes } from 'react'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'dangerQuiet'

const VARIANTS: Record<Variant, string> = {
  // 主操作是页面上唯一「浮起来」的控件，才给它投影；次级按钮靠边框定形，再叠阴影会脏。
  primary: 'bg-accent text-white shadow-xs hover:bg-accent-hover hover:shadow-sm',
  secondary: 'border border-hairline-strong/70 bg-surface-1 text-ink hover:border-hairline-strong hover:bg-surface-2',
  ghost: 'text-ink-muted hover:bg-surface-2 hover:text-ink',
  danger: 'border border-danger/30 bg-danger/5 text-danger hover:bg-danger/10',
  // 高频出现的删除（每张卡片都有）：静止时只是一枚灰按钮，悬停才变红。
  // 破坏性操作的「危险」不该在用户还没想点时喊出来。
  dangerQuiet: 'text-ink-faint hover:bg-danger/10 hover:text-danger',
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
}

/** 44px min touch target (安卓优先, plan §3). forwardRef：确认框需要把焦点放到「取消」。 */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', className = '', type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={`inline-flex min-h-11 max-w-full items-center justify-center break-words rounded-btn px-4 py-2.5 text-center text-button transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-focus focus-visible:ring-offset-2 focus-visible:ring-offset-canvas active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 ${VARIANTS[variant]} ${className}`}
      {...rest}
    />
  )
})
