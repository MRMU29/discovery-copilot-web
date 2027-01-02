import { describe, expect, it } from 'vitest'
import {
  DCOPILT_MAX_BYTES,
  assertDcopilotExportFits,
  exportPayloadBytes,
  serializeDcopilotFile,
  type DcopilotFile,
} from '@/services/backup'
import { DomainError } from '@/lib/errors'

/**
 * 手动导出守卫（v0.3.1）：`.dcopilot` 导入端 20 MB 上限同样约束导出，
 * 否则用户拿到一个永远导不回来的备份。这里只测纯函数——挂载点在
 * DataBackup 与命令面板的手动导出入口，buildDcopilotFile / createSnapshot
 * 刻意不拦（自动快照不能阻断恢复流程）。
 */
function payloadOfBytes(bytes: number): DcopilotFile {
  const overhead = new TextEncoder().encode(JSON.stringify({ pad: '' }, null, 2)).byteLength
  return { pad: 'a'.repeat(bytes - overhead) } as unknown as DcopilotFile
}

describe('导出体量守卫（assertDcopilotExportFits）', () => {
  it('按下载实际文本（缩进 JSON）的 UTF-8 字节数计量，而不是 UTF-16 字符数', () => {
    const file = { pad: '中文备份' } as unknown as DcopilotFile
    expect(serializeDcopilotFile(file)).toBe(JSON.stringify(file, null, 2))
    expect(exportPayloadBytes(file)).toBe(
      new TextEncoder().encode(JSON.stringify(file, null, 2)).byteLength,
    )
  })

  it('计量的是 pretty 文本（手动导出/导入端读的同一段），不是快照的 compact JSON (M7)', () => {
    const file = {
      format: 'discovery-copilot',
      formatVersion: 2,
      projects: [{ id: 'p1', name: '示例' }],
      assumptions: [],
    } as unknown as DcopilotFile
    const pretty = serializeDcopilotFile(file)
    const compact = JSON.stringify(file)
    expect(exportPayloadBytes(file)).toBe(new TextEncoder().encode(pretty).byteLength)
    expect(new TextEncoder().encode(compact).byteLength).toBeLessThan(exportPayloadBytes(file))

    // 守卫按 pretty 字节判：一份 compact 口径不到 20 MB 的文件，pretty 口径超 1 字节就被拒。
    const over = payloadOfBytes(DCOPILT_MAX_BYTES + 1)
    expect(new TextEncoder().encode(JSON.stringify(over)).byteLength).toBeLessThan(DCOPILT_MAX_BYTES)
    expect(() => assertDcopilotExportFits(over)).toThrow()
  })

  it('恰好等于 20 MB 临界值时放行', () => {
    const exact = payloadOfBytes(DCOPILT_MAX_BYTES)
    expect(exportPayloadBytes(exact)).toBe(DCOPILT_MAX_BYTES)
    expect(() => assertDcopilotExportFits(exact)).not.toThrow()
  })

  it('超出 1 字节就抛 CAPACITY_LIMIT，并说明是 20 MB 导入上限与参考资料原文', () => {
    const over = payloadOfBytes(DCOPILT_MAX_BYTES + 1)
    let caught: unknown
    try {
      assertDcopilotExportFits(over)
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(DomainError)
    expect((caught as DomainError).code).toBe('CAPACITY_LIMIT')
    expect((caught as Error).message).toContain('20 MB')
    expect((caught as Error).message).toContain('参考资料')
  })
})
