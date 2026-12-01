/**
 * 日夜开关（v0.2.6）。
 *
 * 两个形态，共用同一套动效：
 * - 胶囊（侧栏 / 设置页）：60×30 轨道 + 24px 滑块，滑块里放项目原有的 MoonIcon / SunIcon。
 * - 紧凑（窄屏顶栏）：没有轨道，只有一枚 44×44 的图标按钮 —— 但散开重组与光带照旧。
 *
 * 动效（只保留原规格里真正有辨识度的两处）：
 * - 切换瞬间图标碎成点、散开后重组成另一个图标，落定后再换回清晰的矢量图
 * - 一道光带绕滑块跑一圈（650ms，ease-out），跑完即停
 *
 * 刻意没做：WebGL 磨砂折射、14px 粒子的光晕场、音效、拖拽切换。
 * 前三项会把控件做成一个展示品，第四项与「点一下就换主题」的日常预期冲突。
 * 两套点集与弹簧参数在 `theme-switch-motion.ts`，绘制在 `theme-switch-engine.ts`。
 */
import { useEffect, useLayoutEffect, useRef } from 'react'
import { MoonIcon, SunIcon } from '@/components/ui/icons'
import { iconSize } from '@/components/layout/theme-switch-motion'
import {
  CAPSULE_METRICS,
  COMPACT_METRICS,
  canvasBox,
  createThemeSwitchEngine,
  type ThemeSwitchEngine,
} from '@/components/layout/theme-switch-engine'

function reducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

interface ThemeSwitchProps {
  /** true = 深色。跟随系统时传当前解析出的主题。 */
  checked: boolean
  onChange: (next: boolean) => void
  /** 无障碍名称（`shell.toggleToDark` / `shell.toggleToLight`）。 */
  label: string
  /** 可见文字；不传就只有开关本体。 */
  text?: string
  /**
   * 窄屏顶栏用：不画轨道，只留一枚 44×44 的图标按钮。
   * 60×30 的胶囊塞在 64px 顶栏里比两侧图标重，且那一排没有文字解释，看不出是开关。
   * 动效保留：滑块按 32px 算，点阵与光带跟着一起放大，不会出现「小图标弹一下」的突兀感。
   */
  compact?: boolean
  className?: string
}

export function ThemeSwitch({
  checked,
  onChange,
  label,
  text,
  compact = false,
  className = '',
}: ThemeSwitchProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const iconRef = useRef<HTMLSpanElement>(null)
  const engineRef = useRef<ThemeSwitchEngine | null>(null)
  const previous = useRef(checked)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || reducedMotion()) return
    const engine = createThemeSwitchEngine(canvas, previous.current, {
      metrics: compact ? COMPACT_METRICS : CAPSULE_METRICS,
      // 动画期间隐藏矢量图标：点阵在飞的时候不该同时看到清晰的图形。
      onActiveChange(active) {
        const icon = iconRef.current
        if (icon) icon.style.opacity = active ? '0' : '1'
      },
    })
    engineRef.current = engine
    return () => {
      engine.destroy()
      engineRef.current = null
    }
  }, [compact])

  // useLayoutEffect 而不是 useEffect：在浏览器绘制前把图标藏掉，
  // 否则会先闪一帧「新图标」，再被点阵覆盖。
  useLayoutEffect(() => {
    if (previous.current === checked) return
    previous.current = checked
    const icon = iconRef.current
    const engine = engineRef.current
    if (engine) {
      if (icon) icon.style.opacity = '0'
      engine.play(checked)
      return
    }
    // 没有引擎（减少动态 / 无 canvas）时立即恢复，避免图标停在被隐藏的状态。
    if (icon) icon.style.opacity = '1'
  }, [checked])

  // 静态图标尺寸只跟「形态 + 当前主题」有关；checked 为 true 即深色，正好对上月牙那档。
  const form = compact ? 'compact' : 'capsule'
  const size = iconSize(form, checked)
  const box = canvasBox(compact ? COMPACT_METRICS : CAPSULE_METRICS)

  if (compact) {
    return (
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        title={label}
        onClick={() => onChange(!checked)}
        className={`flex size-11 shrink-0 items-center justify-center rounded-btn text-ink-secondary transition-colors hover:bg-surface-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-focus focus-visible:ring-offset-2 focus-visible:ring-offset-canvas ${className}`}
      >
        {/* 32px 的图标框取代胶囊里的滑块：点阵按这个尺寸铺开，画布再向外留 12px 画光带。 */}
        <span
          aria-hidden="true"
          className="relative flex items-center justify-center"
          style={{ width: COMPACT_METRICS.knob, height: COMPACT_METRICS.knob }}
        >
          <span ref={iconRef} className="absolute inset-0 flex items-center justify-center">
            {checked ? <MoonIcon size={size} /> : <SunIcon size={size} />}
          </span>
          <canvas
            ref={canvasRef}
            aria-hidden="true"
            className="pointer-events-none absolute"
            style={{ left: box.inset, top: box.inset, width: box.size, height: box.size }}
          />
        </span>
      </button>
    )
  }

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={text ? undefined : label}
      onClick={() => onChange(!checked)}
      className={`group flex min-h-11 items-center gap-2.5 rounded-btn transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-focus focus-visible:ring-offset-2 focus-visible:ring-offset-surface-1 ${className}`}
    >
      <span
        aria-hidden="true"
        className="relative flex h-[30px] w-[60px] shrink-0 items-center rounded-full border border-hairline-strong bg-surface-2 transition-colors"
      >
        <span
          className={`absolute left-[3px] top-[2px] flex size-6 items-center justify-center rounded-full bg-surface-1 text-ink shadow-xs transition-transform duration-200 ease-out motion-reduce:transition-none ${
            checked ? 'translate-x-[30px]' : 'translate-x-0'
          }`}
        >
          <span ref={iconRef} className="absolute flex">
            {/* 两个图标的墨迹范围不同：太阳的射线铺满 19/24，月牙只有 18/24 且带大面积凹口，
                同尺寸下太阳看着更大。这里按墨迹对齐，不是随手调的大小。 */}
            {checked ? <MoonIcon size={size} /> : <SunIcon size={size} />}
          </span>
          <canvas
            ref={canvasRef}
            aria-hidden="true"
            className="pointer-events-none absolute"
            style={{ left: box.inset, top: box.inset, width: box.size, height: box.size }}
          />
        </span>
      </span>
      {text && <span className="min-w-0 flex-1 truncate text-left">{text}</span>}
    </button>
  )
}
