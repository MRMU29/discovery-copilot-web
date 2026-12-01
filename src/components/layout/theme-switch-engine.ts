/**
 * 日夜开关的绘制与动画循环（v0.2.6）。
 *
 * 只有两件事：切换时像素点在月/日两套点集之间散开重组，以及一道光带绕滑块跑一圈。
 * 静态时不占 RAF；`prefers-reduced-motion` 由调用方判断，直接不创建引擎。
 *
 * 缓动与粒子参数见 `theme-switch-motion.ts`（那边是纯函数，可单测）。
 */
import {
  bandAngle,
  burstParticles,
  createParticles,
  formations,
  retarget,
  settled,
  stepParticles,
  type Particle,
  type Pt,
  BOX,
} from './theme-switch-motion'

/**
 * 滑块尺寸与画布留白。
 *
 * 胶囊开关的滑块固定 24px；窄屏顶栏那枚没有轨道，图标本身要跟两侧 20px 的图标站在一起，
 * 所以滑块给到 32px（点阵按同一比例放大，墨迹才跟静态图标对齐）。
 * 画布比滑块四周各大 `padding`，光带与外晕才有地方画。
 */
export interface ThemeSwitchMetrics {
  /** 滑块（或紧凑模式下的图标框）边长，px。点阵按 `knob / BOX` 等比缩放。 */
  knob: number
  /** 画布在滑块四周多留的边，px。 */
  padding: number
}

export const CAPSULE_METRICS: ThemeSwitchMetrics = { knob: 24, padding: 18 }
export const COMPACT_METRICS: ThemeSwitchMetrics = { knob: 32, padding: 12 }

/** 画布 CSS 尺寸与相对滑块左上角的偏移，调用方用它定位 canvas。 */
export function canvasBox({ knob, padding }: ThemeSwitchMetrics): { size: number; inset: number } {
  return { size: knob + padding * 2, inset: -padding }
}

const PARTICLE_COUNT = 44
const BAND_MS = 650

const COLORS = {
  light: { ink: '#22262f', band: '#4b86cd' },
  dark: { ink: '#e8ecf7', band: '#78bce6' },
}

export interface ThemeSwitchEngine {
  /** 切换时调用：重设目标点集并起动画。 */
  play(dark: boolean): void
  destroy(): void
}

interface EngineOptions {
  /** 动画开始/结束时通知调用方（用来临时隐藏矢量图标）。 */
  onActiveChange?: (active: boolean) => void
  /** 滑块尺寸；不传按胶囊开关的 24px。 */
  metrics?: ThemeSwitchMetrics
}

export function createThemeSwitchEngine(
  canvas: HTMLCanvasElement,
  dark: boolean,
  options: EngineOptions = {},
): ThemeSwitchEngine {
  const context = canvas.getContext('2d')
  const ratio = Math.min(2, window.devicePixelRatio || 1)
  const metrics = options.metrics ?? CAPSULE_METRICS
  const knob = metrics.knob
  const { size } = canvasBox(metrics)
  const center = size / 2
  const knobRadius = knob / 2
  canvas.width = Math.round(size * ratio)
  canvas.height = Math.round(size * ratio)
  // 没有 2D 上下文时不装动画；play 立刻把图标交还，避免调用方把图标藏了却收不回来。
  if (!context) return { play: () => options.onActiveChange?.(false), destroy: () => undefined }
  context.setTransform(ratio, 0, 0, ratio, 0, 0)

  const scale = knob / BOX
  const offset = center - (BOX / 2) * scale

  const sets = formations(PARTICLE_COUNT)
  const particles: Particle[] = createParticles(dark ? sets.moon : sets.sun, 0)
  let currentDark = dark
  let frame = 0
  let lastTime = 0
  let bandStart = -1
  /** 第二阶段：散开锁住 130ms 后，才把这些点交给新形，弹簧把它们收回去。 */
  let converge: { at: number; target: Pt[] } | null = null

  function toPixels(point: Pt): Pt {
    return { x: point.x * scale + offset, y: point.y * scale + offset }
  }

  function drawParticles() {
    const color = COLORS[currentDark ? 'dark' : 'light'].ink
    context!.fillStyle = color
    for (const particle of particles) {
      const point = toPixels(particle)
      context!.globalAlpha = 0.85
      context!.beginPath()
      context!.arc(point.x, point.y, 0.8, 0, Math.PI * 2)
      context!.fill()
    }
    context!.globalAlpha = 1
  }

  function drawBand(elapsed: number) {
    const progress = Math.min(1, elapsed / BAND_MS)
    const sweep = -Math.PI / 2 + bandAngle(progress)
    const half = 0.92
    const fade = progress < 0.82 ? 1 : 1 - (progress - 0.82) / 0.18
    const color = COLORS[currentDark ? 'dark' : 'light'].band
    const radius = knobRadius + 3.2
    context!.lineCap = 'round'
    context!.save()
    context!.globalAlpha = 0.2 * fade
    context!.strokeStyle = color
    context!.lineWidth = 6
    context!.shadowColor = color
    context!.shadowBlur = 6
    context!.beginPath()
    context!.arc(center, center, radius, sweep - half, sweep + half)
    context!.stroke()
    context!.restore()

    context!.save()
    context!.globalAlpha = 0.9 * fade
    context!.strokeStyle = color
    context!.lineWidth = 1.4
    context!.beginPath()
    context!.arc(center, center, radius, sweep - half, sweep + half)
    context!.stroke()
    context!.restore()
  }

  function frameBody(now: number) {
    frame = 0
    const dt = lastTime ? Math.min(0.033, Math.max(0.001, (now - lastTime) / 1000)) : 1 / 60
    lastTime = now
    stepParticles(particles, dt)

    context!.clearRect(0, 0, size, size)
    drawParticles()
    const bandElapsed = bandStart < 0 ? BAND_MS : now - bandStart
    if (bandElapsed < BAND_MS) drawBand(bandElapsed)

    if (converge && now >= converge.at) {
      retarget(particles, converge.target)
      converge = null
    }
    const done = bandElapsed >= BAND_MS && converge === null && settled(particles)
    if (done) {
      snap()
      return
    }
    frame = window.requestAnimationFrame(frameBody)
  }

  function snap() {
    if (frame) window.cancelAnimationFrame(frame)
    frame = 0
    lastTime = 0
    bandStart = -1
    converge = null
    for (const particle of particles) {
      particle.x = particle.tx
      particle.y = particle.ty
      particle.vx = 0
      particle.vy = 0
    }
    context!.clearRect(0, 0, size, size)
    options.onActiveChange?.(false)
  }

  // 挂载时如果已经是深色，直接吸附到月亮点集，不要播一段动画。
  retarget(particles, currentDark ? sets.moon : sets.sun)
  for (const particle of particles) {
    particle.x = particle.tx
    particle.y = particle.ty
  }

  return {
    play(nextDark: boolean) {
      currentDark = nextDark
      const now = window.performance.now()
      // 阶段 A：目标锁在当前位置外侧一点，弹簧不把它们拽回来，先散开。
      for (const particle of particles) {
        particle.tx = particle.x + particle.ax * 16
        particle.ty = particle.y + particle.ay * 16
      }
      burstParticles(particles, 1.3)
      converge = { at: now + 130, target: nextDark ? sets.moon : sets.sun }
      bandStart = now
      lastTime = 0
      options.onActiveChange?.(true)
      if (!frame) frame = window.requestAnimationFrame(frameBody)
    },
    destroy() {
      if (frame) window.cancelAnimationFrame(frame)
      frame = 0
      context.clearRect(0, 0, size, size)
    },
  }
}
