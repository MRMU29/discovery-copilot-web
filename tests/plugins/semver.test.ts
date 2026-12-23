import { describe, expect, it } from 'vitest'
import { compareSemver, parseSemver, satisfiesMinApp } from '@/plugins/semver'

describe('compareSemver', () => {
  it('orders x.y.z numerically', () => {
    expect(compareSemver('1.0.0', '1.0.1')).toBe(-1)
    expect(compareSemver('1.2.0', '1.10.0')).toBe(-1)
    expect(compareSemver('2.0.0', '1.99.99')).toBe(1)
    expect(compareSemver('1.0.0', '1.0.0')).toBe(0)
  })

  it('treats prerelease as lower than the same release', () => {
    expect(compareSemver('1.0.0-beta.1', '1.0.0')).toBe(-1)
    expect(compareSemver('1.0.0', '1.0.0-rc.1')).toBe(1)
    expect(compareSemver('1.0.0-alpha', '1.0.0-beta')).toBe(-1)
    expect(compareSemver('1.0.0-beta.2', '1.0.0-beta.10')).toBe(-1)
  })

  it('parses and rejects malformed versions without throwing', () => {
    expect(parseSemver('1.2.3')).toEqual({ major: 1, minor: 2, patch: 3, prerelease: [] })
    expect(parseSemver('1.2')).toBeNull()
    expect(parseSemver('v1.2.3')).toBeNull()
    expect(parseSemver('1.2.3.4')).toBeNull()
  })
})

describe('satisfiesMinApp', () => {
  it('accepts equal or newer app versions', () => {
    expect(satisfiesMinApp('0.2.8', '0.2.8')).toBe(true)
    expect(satisfiesMinApp('0.2.8', '0.3.0')).toBe(true)
    expect(satisfiesMinApp('0.2.8', '1.0.0')).toBe(true)
  })

  it('rejects older app versions and unparseable inputs', () => {
    expect(satisfiesMinApp('0.3.0', '0.2.8')).toBe(false)
    expect(satisfiesMinApp('0.2.8', '0.2.8-beta.1')).toBe(false)
    expect(satisfiesMinApp('not-a-version', '0.2.8')).toBe(false)
  })
})
