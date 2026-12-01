import { usePointerGlow } from '@/lib/pointer-glow'
import { Button, type ButtonProps } from '@/components/ui/Button'

/**
 * 主按钮的指针跟随高光（v0.2.6）。
 *
 * 只用于空状态里的「开始」类主按钮：低频、可失败、不影响日常录入路径。
 * 视觉上是叠在 `bg-accent` 之上的一层径向白光 + 外边一道柔光晕，
 * 指针位置写进 `--dc-mx/--dc-my`，由 `.dc-liquid` 读取。
 *
 * 刻意没做原规格里的 SDF 液态变形、断滴与虹彩多色：那套要 WebGL，
 * 且四色混合与本项目「唯一强调色」的前提冲突。
 * 触屏（无 hover）、reduced-motion 下由 CSS 直接关掉，退回普通 Button。
 *
 * 指针换算与卡片柔光共用 `usePointerGlow`，两条路径不留两份实现。
 */
export function LiquidButton({ className = '', onPointerMove, onPointerLeave, ...rest }: ButtonProps) {
  const glow = usePointerGlow<HTMLButtonElement>()

  return (
    <Button
      {...rest}
      className={`dc-liquid ${className}`}
      onPointerMove={(event) => {
        onPointerMove?.(event)
        glow.onPointerMove(event)
      }}
      onPointerLeave={(event) => {
        onPointerLeave?.(event)
        glow.onPointerLeave(event)
      }}
    />
  )
}
