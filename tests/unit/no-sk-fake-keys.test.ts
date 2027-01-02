import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * 假 Key 不得使用 sk- 前缀（M3）：security-check 的 20+ 字符正则抓不到短假 Key，
 * 这里用更严格的 4+ 字符门禁覆盖 src、tests 与 cli 的 TS/TSX 源码。
 * scripts/ 不扫（security-check 的正则在那边，属于真实密钥形状检测）。
 */
const SCAN_DIRS = ['src', 'tests', 'cli']
const FAKE_KEY_RE = /(?<![A-Za-z0-9_-])sk-[A-Za-z0-9_-]{4,}/
const ALLOWLIST: ReadonlyArray<{ file: string; reason: string }> = []

function collectFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...collectFiles(full))
    else if (/\.tsx?$/.test(entry.name)) out.push(full)
  }
  return out
}

describe('fake keys never use the sk- prefix', () => {
  it('src/**、tests/**、cli/** 的 .ts/.tsx 不含 sk- 形状的假 Key', () => {
    const root = process.cwd()
    const allowed = new Set(ALLOWLIST.map((entry) => entry.file))
    const files = SCAN_DIRS.flatMap((dir) => collectFiles(resolve(root, dir)))
      .map((full) => relative(root, full).split('\\').join('/'))
      .sort()
      .filter((file) => !allowed.has(file))

    expect(files.length).toBeGreaterThan(50)
    const hits: string[] = []
    for (const file of files) {
      const lines = readFileSync(resolve(root, file), 'utf8').split(/\r?\n/)
      lines.forEach((line, index) => {
        const match = FAKE_KEY_RE.exec(line)
        if (match) hits.push(`${file}:${index + 1}: ${match[0]}`)
      })
    }
    expect(hits).toEqual([])
  })
})
