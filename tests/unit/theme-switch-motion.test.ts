import { describe, expect, it } from 'vitest'
import {
  BOX,
  ICON_SIZES,
  bandAngle,
  burstParticles,
  createParticles,
  formations,
  moonFormation,
  normalizeFormation,
  particleInk,
  retarget,
  settled,
  stepParticles,
  sunFormation,
} from '@/components/layout/theme-switch-motion'
import { CAPSULE_METRICS, COMPACT_METRICS, canvasBox } from '@/components/layout/theme-switch-engine'

const inside = (points: { x: number; y: number }[]) =>
  points.every((p) => p.x >= 0 && p.x <= BOX && p.y >= 0 && p.y <= BOX)

describe('theme-switch-motion', () => {
  it('两套点集都在 24×24 框内，且数量足够拼出图形', () => {
    const moon = moonFormation(56)
    const sun = sunFormation(56)
    expect(moon.length).toBeGreaterThan(20)
    expect(sun.length).toBeGreaterThan(20)
    expect(inside(moon)).toBe(true)
    expect(inside(sun)).toBe(true)
  })

  it('月与日的重心分别偏左下与居中，说明两套形不同', () => {
    const moon = moonFormation(56)
    const sun = sunFormation(56)
    const mean = (points: { x: number; y: number }[]) =>
      points.reduce((acc, p) => acc + p.x, 0) / points.length
    // 月牙被右上咬掉一块，重心明显偏左
    expect(mean(moon)).toBeLessThan(mean(sun))
    expect(mean(moon)).toBeLessThan(BOX / 2)
  })

  it('formations 按索引配对，数量取两者较小值', () => {
    const { moon, sun } = formations(40)
    expect(moon.length).toBe(sun.length)
    expect(moon.length).toBeLessThanOrEqual(40)
  })

  it('粒子在弹簧作用下收敛到目标', () => {
    const { moon, sun } = formations(30)
    const particles = createParticles(moon, 0)
    retarget(particles, sun)
    burstParticles(particles, 1)
    expect(settled(particles)).toBe(false)
    for (let i = 0; i < 400; i += 1) stepParticles(particles, 1 / 60)
    expect(settled(particles)).toBe(true)
    particles.forEach((particle, index) => {
      expect(Math.abs(particle.x - sun[index].x)).toBeLessThan(1)
      expect(Math.abs(particle.y - sun[index].y)).toBeLessThan(1)
    })
  })

  it('光带从 0 起、跑满一圈、ease-out 且不越过 2π', () => {
    expect(bandAngle(0)).toBe(0)
    expect(bandAngle(1)).toBeCloseTo(Math.PI * 2, 5)
    expect(bandAngle(2)).toBeCloseTo(Math.PI * 2, 5)
    // ease-out：前半程应跑过一半角度
    expect(bandAngle(0.5)).toBeGreaterThan(Math.PI)
  })
})

describe('normalizeFormation', () => {
  it('等比缩放到目标跨度并居中', () => {
    const raw = moonFormation(40)
    const norm = normalizeFormation(raw, 8.9)
    const xs = norm.map((p) => p.x)
    const ys = norm.map((p) => p.y)
    const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))
    expect(span).toBeCloseTo(8.9, 5)
    // 居中到 12,12
    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(12, 5)
    expect((Math.min(...ys) + Math.max(...ys)) / 2).toBeCloseTo(12, 5)
  })

  it('两套点集归一化后跨度一致，切换落点不会一大一小', () => {
    const { moon, sun } = formations(40)
    const span = (points: { x: number; y: number }[]) => {
      const xs = points.map((p) => p.x)
      const ys = points.map((p) => p.y)
      return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))
    }
    expect(span(moon)).toBeCloseTo(span(sun), 5)
  })
})

describe('静态图标与点阵的墨迹对齐', () => {
  // 太阳射线铺满 19/24，月牙只有 18/24（还带凹口），同尺寸下太阳看着更大。
  const inkOf = (size: number, sun: boolean) => (size * (sun ? 19 : 18)) / 24

  it('胶囊（24px 滑块）', () => {
    const ink = particleInk(CAPSULE_METRICS.knob)
    expect(inkOf(ICON_SIZES.capsule.sun, true)).toBeCloseTo(ink, 0)
    expect(inkOf(ICON_SIZES.capsule.moon, false)).toBeCloseTo(ink, 0)
  })

  it('紧凑（32px 图标框）：图标跟着放大，不是缩回去', () => {
    const ink = particleInk(COMPACT_METRICS.knob)
    expect(ink).toBeGreaterThan(particleInk(CAPSULE_METRICS.knob))
    expect(inkOf(ICON_SIZES.compact.sun, true)).toBeCloseTo(ink, 0)
    expect(inkOf(ICON_SIZES.compact.moon, false)).toBeCloseTo(ink, 0)
  })
})

describe('canvasBox', () => {
  it('胶囊画布 60×60、四周各外扩 18px（与原来的写死尺寸一致）', () => {
    expect(canvasBox(CAPSULE_METRICS)).toEqual({ size: 60, inset: -18 })
  })

  it('紧凑画布 56×56：滑块 32 + 12×2，塞在 44px 按钮里只溢出 6px', () => {
    expect(canvasBox(COMPACT_METRICS)).toEqual({ size: 56, inset: -12 })
    expect((56 - 44) / 2).toBe(6)
  })
})
