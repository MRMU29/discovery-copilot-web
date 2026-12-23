/**
 * 零依赖 semver 比较（dc-plugin 只接受普通 `x.y.z`；预发布只参与排序，
 * 本项目自身版本号与插件版本号都不允许预发布 —— 比较时预发布低于同版本正式版）。
 */

export interface ParsedSemver {
  major: number
  minor: number
  patch: number
  prerelease: string[]
}

const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/

export function parseSemver(value: string): ParsedSemver | null {
  const match = SEMVER_RE.exec(value)
  if (!match) return null
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.') : [],
  }
}

function compareIdentifier(a: string, b: string): number {
  const aNumeric = /^\d+$/.test(a)
  const bNumeric = /^\d+$/.test(b)
  if (aNumeric && bNumeric) return Number(a) - Number(b)
  if (aNumeric) return -1
  if (bNumeric) return 1
  return a < b ? -1 : a > b ? 1 : 0
}

/**
 * 标准 semver 优先级：主/次/修订 → 预发布低于同版本正式版 → 预发布标识逐段比较。
 * 无法解析时按「更小」处理（返回 -1 或由调用方判无效），不会抛错。
 */
export function compareSemver(a: string, b: string): number {
  const left = parseSemver(a)
  const right = parseSemver(b)
  if (!left || !right) {
    if (!left && !right) return 0
    return left ? 1 : -1
  }
  if (left.major !== right.major) return left.major < right.major ? -1 : 1
  if (left.minor !== right.minor) return left.minor < right.minor ? -1 : 1
  if (left.patch !== right.patch) return left.patch < right.patch ? -1 : 1
  if (left.prerelease.length === 0 && right.prerelease.length === 0) return 0
  if (left.prerelease.length === 0) return 1
  if (right.prerelease.length === 0) return -1
  const length = Math.max(left.prerelease.length, right.prerelease.length)
  for (let i = 0; i < length; i += 1) {
    const aPart = left.prerelease[i]
    const bPart = right.prerelease[i]
    if (aPart === undefined) return -1
    if (bPart === undefined) return 1
    const result = compareIdentifier(aPart, bPart)
    if (result !== 0) return result < 0 ? -1 : 1
  }
  return 0
}

/** 当前应用版本是否满足插件声明的 `minAppVersion`（相等即可；无法解析 → 不满足）。 */
export function satisfiesMinApp(minAppVersion: string, appVersion: string): boolean {
  if (!parseSemver(minAppVersion) || !parseSemver(appVersion)) return false
  return compareSemver(appVersion, minAppVersion) >= 0
}
