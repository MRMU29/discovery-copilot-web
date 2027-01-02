import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const CSS = readFileSync('src/styles/tokens.css', 'utf8')

/** 从 `@media (...) {` 的起始下标截出配平的大括号块。 */
function bracedBlock(text: string, from: number): string {
  const open = text.indexOf('{', from)
  if (open === -1) return ''
  let depth = 0
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1
    else if (text[i] === '}') {
      depth -= 1
      if (depth === 0) return text.slice(open, i + 1)
    }
  }
  return ''
}

function mediaBlock(query: string): string {
  const at = CSS.indexOf(query)
  return at === -1 ? '' : bracedBlock(CSS, at)
}

const SOURCES = {
  'src/components/layout/AppShell.tsx': readFileSync('src/components/layout/AppShell.tsx', 'utf8'),
  'src/components/ui/Dialog.tsx': readFileSync('src/components/ui/Dialog.tsx', 'utf8'),
  'src/pages/project/ost/OstCanvas.tsx': readFileSync('src/pages/project/ost/OstCanvas.tsx', 'utf8'),
}

describe('prefers-reduced-transparency 兜底', () => {
  it('tokens.css 有 prefers-reduced-transparency 媒体查询，且只用不透明等价', () => {
    const block = mediaBlock('@media (prefers-reduced-transparency: reduce)')
    expect(block).not.toBe('')
    // 三个半透明表面都改成现有语义令牌的实色
    expect(block).toContain('.dc-glass-chrome')
    expect(block).toContain('.dc-glass-surface')
    expect(block).toContain('.dc-glass-scrim')
    expect(block).toContain('background-color: var(--color-canvas)')
    expect(block).toContain('background-color: var(--color-surface-1)')
    expect(block).toContain('background-color: var(--color-scrim)')
    // 背景模糊一并关掉
    expect(block).toContain('backdrop-filter: none')
    expect(block).not.toContain('-webkit-backdrop-filter: blur')
    // 不透明等价里不允许再出现半透明混色
    expect(block).not.toContain('color-mix')
    expect(block).not.toContain('transparent')
  })

  it('默认外观仍是原来的半透明 + 背景模糊', () => {
    for (const cls of ['.dc-glass-chrome', '.dc-glass-surface', '.dc-glass-scrim']) {
      const at = CSS.indexOf(`${cls} {`)
      expect(at).toBeGreaterThan(-1)
      const rule = CSS.slice(at, CSS.indexOf('}', at) + 1)
      expect(rule).toContain('color-mix(in oklab,')
      expect(rule).toContain('backdrop-filter: blur(')
    }
    // 透明度量与改造前一致（85% / 95% / 55%）
    expect(CSS).toContain('var(--color-canvas) 85%, transparent')
    expect(CSS).toContain('var(--color-surface-1) 95%, transparent')
    expect(CSS).toContain('var(--color-scrim) 55%, transparent')
  })

  it('三处浮在内容上的应用表面都改用令牌化玻璃类，不再写裸的半透明工具类', () => {
    expect(SOURCES['src/components/layout/AppShell.tsx']).toContain('dc-glass-chrome')
    expect(SOURCES['src/components/layout/AppShell.tsx']).toContain('dc-glass-scrim')
    expect(SOURCES['src/components/ui/Dialog.tsx']).toContain('dc-glass-scrim')
    expect(SOURCES['src/pages/project/ost/OstCanvas.tsx']).toContain('dc-glass-surface')
    for (const [file, text] of Object.entries(SOURCES)) {
      expect(text, file).not.toContain('backdrop-blur')
      expect(text, file).not.toContain('bg-scrim/55')
      expect(text, file).not.toContain('bg-canvas/85')
      expect(text, file).not.toContain('bg-surface-1/95')
    }
  })

  it('既有的减弱动效兜底不受影响（仍在文件末尾压时长，不销毁 animation）', () => {
    const block = mediaBlock('@media (prefers-reduced-motion: reduce)')
    expect(CSS.lastIndexOf('@media (prefers-reduced-motion: reduce)')).toBeGreaterThan(
      CSS.indexOf('@media (prefers-reduced-transparency: reduce)'),
    )
    expect(CSS).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{\s*\*,\s*\*::before,\s*\*::after \{[^}]*animation-duration: 0\.01ms !important;[^}]*transition-duration: 0\.01ms !important;/,
    )
    expect(block).not.toBe('')
  })
})
