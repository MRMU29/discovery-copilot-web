import { describe, expect, it } from 'vitest'
import { todayLocalIso } from '@/lib/clock'

describe('todayLocalIso', () => {
  it('returns the local calendar day as YYYY-MM-DD with zero padding', () => {
    expect(todayLocalIso(new Date(2026, 0, 5, 12, 0, 0))).toBe('2026-01-05')
  })

  it('keeps the local day just after local midnight (not the UTC day)', () => {
    // 00:30 local in UTC+8 is the previous day in UTC; the brief must show the local date.
    expect(todayLocalIso(new Date(2026, 11, 22, 0, 30, 0))).toBe('2026-12-22')
  })
})
