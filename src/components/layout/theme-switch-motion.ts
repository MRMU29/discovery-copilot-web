/**
 * 日夜开关的动效数学（v0.2.6）。
 *
 * 只放纯函数，方便在 jsdom 里直接测；绘制与 RAF 在 `theme-switch-engine.ts`。
 * 两套形变点集都定义在 24×24 的逻辑框里，与 `icons.tsx` 的图标同坐标系。
 *
 * 独立实现：交互概念参考公开的 pixel day/night toggle 演示，
 * 但代码、着色器、字体与图形素材一律没有引入——这里只有本项目自己的数学与图标。
 */

export interface Pt {
  x: number
  y: number
}

/** 形变框边长，与 MoonIcon / SunIcon 的 viewBox 一致。 */
export const BOX = 24

const CX = BOX / 2
const CY = BOX / 2

/**
 * 只取形状的轮廓格，再等距抽样。
 * 填满整个实心区域时，24px 滑块里点会互相压住，看起来是一团噪点；
 * 描边式的点阵才能认出「这是个月牙」。
 */
function sampleGrid(predicate: (x: number, y: number) => boolean, count: number): Pt[] {
  const hits: Pt[] = []
  for (let y = 0.5; y < BOX; y += 1) {
    for (let x = 0.5; x < BOX; x += 1) {
      if (!predicate(x, y)) continue
      const edge =
        !predicate(x - 1, y) || !predicate(x + 1, y) || !predicate(x, y - 1) || !predicate(x, y + 1)
      if (edge) hits.push({ x, y })
    }
  }
  if (hits.length === 0) return []
  return pickEvenly(hits, count)
}

function pickEvenly(points: Pt[], count: number): Pt[] {
  if (points.length <= count) return points
  const step = points.length / count
  return Array.from({ length: count }, (_, index) => points[Math.floor(index * step)])
}

/**
 * 月牙：外圆 r=9 减去偏右上的 r=7.2 圆。
 * 与 MoonIcon 的 `M21 12.8A9 9…a7 7…` 是同一构造，只是这里要的是点集。
 */
export function moonFormation(count: number): Pt[] {
  return sampleGrid((x, y) => {
    const outer = (x - CX) ** 2 + (y - CY) ** 2 <= 9 ** 2
    const bite = (x - (CX + 4.2)) ** 2 + (y - (CY - 4.2)) ** 2 <= 7.2 ** 2
    return outer && !bite
  }, count)
}

/** 太阳：实心圆 r=4 加 8 条射线，与 SunIcon 的 circle + 8 段线段同构。 */
export function sunFormation(count: number): Pt[] {
  const disc = (x: number, y: number) => (x - CX) ** 2 + (y - CY) ** 2 <= 4 ** 2
  const rays: Pt[] = []
  for (let index = 0; index < 8; index += 1) {
    const angle = (index * Math.PI) / 4
    const steps = index % 2 === 0 ? [7.4, 8.6, 9.8] : [7.6, 9.0]
    for (const radius of steps) {
      rays.push({
        x: CX + Math.cos(angle) * radius,
        y: CY + Math.sin(angle) * radius,
      })
    }
  }
  const core = sampleGrid(disc, Math.max(0, count - rays.length))
  return [...core, ...rays].slice(0, count)
}

/** 粒子静止时点阵的横向跨度（单位与 BOX 相同，1 单位 ≈ 1px）。
 *  矢量图标的墨迹宽度约 10.4px（月牙 14、太阳 13 按 viewBox 折算），
 *  点阵中心跨度取 8.9，加上两端半径 0.8 的点，外沿正好 ≈ 10.5px。 */
export const FORMATION_SPAN = 8.9

/**
 * 两种形态的静态图标尺寸。
 *
 * 静态图标的墨迹必须和点阵静止时的外沿一样宽，否则动画收尾会「缩一下」——
 * 这个坑踩过两次，所以放在这里当可测的常量，而不是散在组件的 JSX 里。
 * 外沿 = FORMATION_SPAN × (knob / 24) + 2 × 0.8；图标墨迹 = size × (太阳 19/24、月牙 18/24)。
 */
export const ICON_SIZES = {
  /** 胶囊：24px 滑块。 */
  capsule: { sun: 13, moon: 14 },
  /** 紧凑：32px 图标框，跟着放大到 ≈13.5px 墨迹。 */
  compact: { sun: 17, moon: 18 },
} as const

export function iconSize(form: keyof typeof ICON_SIZES, dark: boolean): number {
  return ICON_SIZES[form][dark ? 'moon' : 'sun']
}

/** 点阵静止时的墨迹外沿，px。knob 为滑块（图标框）边长。 */
export function particleInk(knob: number): number {
  return FORMATION_SPAN * (knob / BOX) + 2 * 0.8
}

/**
 * 把点集等比缩放到给定跨度并居中。
 * 不做这一步，点阵会按 24×24 全框铺开（约 17px），比静态图标明显大一圈，
 * 切换结束时会有「缩一下」的跳变。
 */
export function normalizeFormation(points: Pt[], span = FORMATION_SPAN, center = BOX / 2): Pt[] {
  if (points.length === 0) return []
  const xs = points.map((point) => point.x)
  const ys = points.map((point) => point.y)
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys)
  const widest = Math.max(maxX - minX, maxY - minY) || 1
  const scale = span / widest
  const cx = (minX + maxX) / 2
  const cy = (minY + maxY) / 2
  return points.map((point) => ({
    x: center + (point.x - cx) * scale,
    y: center + (point.y - cy) * scale,
  }))
}

/** 两套点集按索引一一配对，粒子在切换时只需换 target。都归一化到同一墨迹跨度。 */
export function formations(count: number): { moon: Pt[]; sun: Pt[] } {
  const moon = normalizeFormation(moonFormation(count))
  const sun = normalizeFormation(sunFormation(count))
  const size = Math.min(moon.length, sun.length)
  return { moon: moon.slice(0, size), sun: sun.slice(0, size) }
}

export interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  tx: number
  ty: number
  /** 一圈散开的初始推力方向，避免所有粒子沿同一条直线冲出去。 */
  ax: number
  ay: number
}

export function createParticles(from: Pt[], scatter: number): Particle[] {
  return from.map((point) => {
    const angle = Math.random() * Math.PI * 2
    return {
      x: point.x,
      y: point.y,
      vx: Math.cos(angle) * scatter,
      vy: Math.sin(angle) * scatter,
      tx: point.x,
      ty: point.y,
      ax: Math.cos(angle),
      ay: Math.sin(angle),
    }
  })
}

export const STIFFNESS = 260
export const DAMPING = 24

/**
 * 半隐式欧拉一步。刚度 260 / 阻尼 24 略低于临界阻尼（32.2），
 * 收尾时有轻微回弹；比原规格的 340/27 慢一点，24px 的滑块里才看得清重组过程。
 */
export function stepParticles(particles: Particle[], dt: number): void {
  for (const particle of particles) {
    particle.vx += ((particle.tx - particle.x) * STIFFNESS - particle.vx * DAMPING) * dt
    particle.vy += ((particle.ty - particle.y) * STIFFNESS - particle.vy * DAMPING) * dt
    particle.x += particle.vx * dt
    particle.y += particle.vy * dt
  }
}

/** 切换瞬间的爆散：每颗给它一个沿自身方位向外的冲量。 */
export function burstParticles(particles: Particle[], strength: number): void {
  for (const particle of particles) {
    particle.vx += particle.ax * (60 + Math.random() * 200) * strength
    particle.vy += particle.ay * (60 + Math.random() * 200) * strength
  }
}

/** 是否已经安静下来：速度与距目标都足够小。 */
export function settled(particles: Particle[]): boolean {
  return particles.every(
    (particle) =>
      Math.abs(particle.vx) + Math.abs(particle.vy) < 0.8 &&
      Math.abs(particle.tx - particle.x) + Math.abs(particle.ty - particle.y) < 0.6,
  )
}

export function retarget(particles: Particle[], target: Pt[]): void {
  particles.forEach((particle, index) => {
    const point = target[index]
    if (!point) return
    particle.tx = point.x
    particle.ty = point.y
  })
}

export function easeOutCubic(progress: number): number {
  return 1 - (1 - progress) ** 3
}

/**
 * 光带角度：从 12 点方向起逆时针扫一圈。
 * 返回弧度，绘制时用 `-Math.PI / 2 + angle`。
 */
export function bandAngle(progress: number): number {
  return easeOutCubic(Math.min(1, Math.max(0, progress))) * Math.PI * 2
}
