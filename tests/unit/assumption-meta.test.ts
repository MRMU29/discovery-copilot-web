import { describe, expect, it } from 'vitest'
import { ASSUMPTION_TYPE_META, QUADRANT_META, STATUS_META } from '@/lib/assumption-meta'
import { ASSUMPTION_TYPES } from '@/schemas/entities'

describe('assumption display metadata', () => {
  it('covers all 8 risk categories with a label and tint badge', () => {
    expect(Object.keys(ASSUMPTION_TYPE_META)).toHaveLength(8)
    for (const type of ASSUMPTION_TYPES) {
      expect(ASSUMPTION_TYPE_META[type].labelKey.length).toBeGreaterThan(0)
      expect(ASSUMPTION_TYPE_META[type].badgeClass).toContain('bg-tint-')
    }
  })

  it('covers all 5 statuses', () => {
    expect(Object.keys(STATUS_META)).toHaveLength(5)
  })

  it('labels all four quadrants', () => {
    expect(Object.keys(QUADRANT_META)).toHaveLength(4)
  })
})
