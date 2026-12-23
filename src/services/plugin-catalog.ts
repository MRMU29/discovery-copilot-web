import { PLUGIN_MAX_BYTES } from '@/schemas/plugin'

/**
 * 静态插件目录（feature flag 默认关闭，v1 无任何可见 UI 入口）。
 * 目录文件由 `scripts/build-plugin-catalog.mjs` 静态扫描生成，不执行插件代码；
 * 下载的包在安装前必须通过 sha256 integrity 校验，校验失败直接拒绝。
 */

export const PLUGIN_CATALOG_FEATURE_FLAG = false

export const DEFAULT_CATALOG_URL = '/plugins/catalog.json'

export interface PluginCatalogEntry {
  id: string
  name: string
  version: string
  description: string
  /** 相对于站点根的包 URL（如 `/plugins/samples/ux-research-pack.dcplugin`）。 */
  file: string
  /** `sha256-<base64>` 或 `sha256:<hex>`。 */
  integrity: string
  size: number
}

export interface PluginCatalog {
  schemaVersion: 1
  plugins: PluginCatalogEntry[]
}

export function isPluginCatalogEnabled(): boolean {
  return PLUGIN_CATALOG_FEATURE_FLAG
}

function base64ToBytes(text: string): Uint8Array | null {
  try {
    const binary = atob(text)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
    return bytes
  } catch {
    return null
  }
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i += 1) diff |= a[i]! ^ b[i]!
  return diff === 0
}

/**
 * 校验字节内容的 SHA-256 是否匹配 `integrity`。
 * 支持 `sha256-<base64>`（SRI 风格）与 `sha256:<hex>`；算法不可用或格式非法返回 false。
 */
export async function verifyIntegrity(
  data: Uint8Array | ArrayBuffer,
  integrity: string,
): Promise<boolean> {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) return false
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
  const digest = new Uint8Array(await subtle.digest('SHA-256', bytes as unknown as BufferSource))
  const base64 = /^sha256-([A-Za-z0-9+/=]+)$/.exec(integrity)
  if (base64) {
    const expected = base64ToBytes(base64[1]!)
    return expected !== null && constantTimeEqual(digest, expected)
  }
  const hex = /^sha256:([0-9a-fA-F]{64})$/.exec(integrity)
  if (hex) {
    const actualHex = Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')
    return actualHex === hex[1]!.toLowerCase()
  }
  return false
}

/** 按 UTF-8 字节长度截断判断（不依赖 Blob）。 */
export function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length
}

function isCatalog(value: unknown): value is PluginCatalog {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  if (record.schemaVersion !== 1 || !Array.isArray(record.plugins)) return false
  return record.plugins.every((item) => {
    if (!item || typeof item !== 'object') return false
    const entry = item as Record<string, unknown>
    return (
      typeof entry.id === 'string' &&
      typeof entry.name === 'string' &&
      typeof entry.version === 'string' &&
      typeof entry.description === 'string' &&
      typeof entry.file === 'string' &&
      typeof entry.integrity === 'string' &&
      typeof entry.size === 'number'
    )
  })
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

/** 拉取静态目录；网络错误 / 非 2xx / 形状非法都抛出可读错误。 */
export async function fetchCatalog(
  url: string = DEFAULT_CATALOG_URL,
  fetcher: FetchLike = fetch,
): Promise<PluginCatalog> {
  const response = await fetcher(url, { cache: 'no-store' })
  if (!response.ok) throw new Error(`目录请求失败：HTTP ${response.status}`)
  let body: unknown
  try {
    body = await response.json()
  } catch {
    throw new Error('目录文件不是合法 JSON')
  }
  if (!isCatalog(body)) throw new Error('目录文件格式无效')
  return body
}

/**
 * 下载目录中的插件包并校验 integrity；包超过 256 KB、非 2xx、校验失败均拒绝。
 * 返回值是包文本（尚未做清单校验，调用方仍应走 preview/install 服务）。
 */
export async function fetchPluginPackage(
  entry: Pick<PluginCatalogEntry, 'file' | 'integrity'>,
  options: { fetcher?: FetchLike; maxBytes?: number } = {},
): Promise<string> {
  const fetcher = options.fetcher ?? fetch
  const maxBytes = options.maxBytes ?? PLUGIN_MAX_BYTES
  let url = entry.file
  if (!url.startsWith('/') || url.startsWith('//')) {
    throw new Error('插件包地址必须是站内绝对路径')
  }
  if (typeof location !== 'undefined' && location.origin && location.origin !== 'null') {
    url = new URL(url, location.origin).toString()
  }
  const response = await fetcher(url, { cache: 'no-store' })
  if (!response.ok) throw new Error(`插件包请求失败：HTTP ${response.status}`)
  const buffer = await response.arrayBuffer()
  if (buffer.byteLength > maxBytes) throw new Error('插件包超过 256 KB 上限')
  if (!(await verifyIntegrity(buffer, entry.integrity))) {
    throw new Error('插件包完整性校验失败（integrity 不匹配）')
  }
  return new TextDecoder().decode(buffer)
}