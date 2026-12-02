import { describe, expect, it } from 'vitest'
import { safeExternalUrl } from '@/lib/url'

/**
 * 这组用例的来历：参考资料里的出处完全受输入方控制（包括从别人的 .dcopilot 导入），
 * 它直接进 <a href> 时 `javascript:` 会在应用自身 origin 里执行。
 * React 18 只打 DEV 警告、不拦截，所以这层必须是白的名单，不是黑名单。
 */
describe('safeExternalUrl', () => {
  it('放行 http / https 并规范化', () => {
    expect(safeExternalUrl('https://example.com/a?b=1')).toBe('https://example.com/a?b=1')
    expect(safeExternalUrl('http://example.com')).toBe('http://example.com/')
    expect(safeExternalUrl('  https://example.com/x  ')).toBe('https://example.com/x')
  })

  it('没写协议时补 https', () => {
    expect(safeExternalUrl('example.com/a')).toBe('https://example.com/a')
    expect(safeExternalUrl('example.com:8080/a')).toBe('https://example.com:8080/a')
  })

  it('拦掉会执行脚本或读本地的协议', () => {
    for (const bad of [
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      '  javascript:alert(1)  ',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)',
      'file:///C:/Windows/win.ini',
      'blob:https://example.com/x',
    ]) {
      expect(safeExternalUrl(bad), bad).toBeNull()
    }
  })

  it('地址里夹控制字符也拦得住', () => {
    expect(safeExternalUrl('java\nscript:alert(1)')).toBeNull()
    expect(safeExternalUrl('java\tscript:alert(1)')).toBeNull()
  })

  it('空值与解析失败返回 null，不抛异常', () => {
    expect(safeExternalUrl('')).toBeNull()
    expect(safeExternalUrl('   ')).toBeNull()
    expect(safeExternalUrl('https://')).toBeNull()
  })
})
