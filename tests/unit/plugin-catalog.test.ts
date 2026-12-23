import { describe, expect, it, vi } from 'vitest'
import {
  fetchCatalog,
  fetchPluginPackage,
  verifyIntegrity,
} from '@/services/plugin-catalog'

async function sha256Base64(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text)
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  let binary = ''
  for (const byte of digest) binary += String.fromCharCode(byte)
  return `sha256-${btoa(binary)}`
}

function fakeResponse(body: string, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => JSON.parse(body),
    arrayBuffer: async () => new TextEncoder().encode(body).buffer,
  } as unknown as Response
}

describe('plugin-catalog 静态目录与完整性校验（P4）', () => {
  it('verifyIntegrity 接受 sha256-base64 / sha256:hex，拒绝篡改与非法格式', async () => {
    const text = '{"id":"demo"}'
    const sri = await sha256Base64(text)
    expect(await verifyIntegrity(new TextEncoder().encode(text), sri)).toBe(true)
    expect(await verifyIntegrity(new TextEncoder().encode('{"id":"evil"}'), sri)).toBe(false)
    const hex = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
    expect(await verifyIntegrity(new TextEncoder().encode(text), `sha256:${hex}`)).toBe(true)
    expect(await verifyIntegrity(new TextEncoder().encode(text), 'md5:abc')).toBe(false)
    expect(await verifyIntegrity(new TextEncoder().encode(text), 'sha256-notbase64!!')).toBe(false)
  })

  it('fetchCatalog：校验形状并处理 HTTP/JSON 失败', async () => {
    const catalog = {
      schemaVersion: 1,
      plugins: [
        {
          id: 'demo',
          name: 'Demo',
          version: '1.0.0',
          description: '',
          file: '/plugins/samples/demo.dcplugin',
          integrity: 'sha256-abc',
          size: 10,
        },
      ],
    }
    const ok = await fetchCatalog('/plugins/catalog.json', async () => fakeResponse(JSON.stringify(catalog)))
    expect(ok.plugins).toHaveLength(1)
    await expect(fetchCatalog('/x', async () => fakeResponse('', 404))).rejects.toThrow('HTTP 404')
    await expect(fetchCatalog('/x', async () => fakeResponse('not json'))).rejects.toThrow('不是合法 JSON')
    await expect(fetchCatalog('/x', async () => fakeResponse('{"schemaVersion":2,"plugins":[]}'))).rejects.toThrow(
      '格式无效',
    )
  })

  it('fetchPluginPackage：integrity 匹配才返回文本；不匹配/超限/HTTP 失败均拒绝', async () => {
    const pkg = '{"id":"demo","version":"1.0.0"}'
    const integrity = await sha256Base64(pkg)
    const fetcher = vi.fn(async () => fakeResponse(pkg))
    const text = await fetchPluginPackage({ file: '/plugins/samples/demo.dcplugin', integrity }, { fetcher })
    expect(text).toBe(pkg)

    await expect(
      fetchPluginPackage({ file: '/plugins/samples/demo.dcplugin', integrity: 'sha256-AAAA' }, { fetcher }),
    ).rejects.toThrow('完整性校验失败')
    await expect(
      fetchPluginPackage({ file: '/plugins/samples/demo.dcplugin', integrity }, { fetcher, maxBytes: 5 }),
    ).rejects.toThrow('256 KB')
    await expect(
      fetchPluginPackage({ file: 'https://evil.example/x.dcplugin', integrity }, { fetcher }),
    ).rejects.toThrow('站内绝对路径')
    await expect(
      fetchPluginPackage(
        { file: '/plugins/samples/demo.dcplugin', integrity },
        { fetcher: async () => fakeResponse('err', 500) },
      ),
    ).rejects.toThrow('HTTP 500')
  })
})
