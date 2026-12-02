/**
 * Deep-link restore helper (see main.tsx). Some static hosts stash the original
 * path in sessionStorage before serving index.html. That value is attacker-
 * controllable in a shared-link scenario, so the target must be a same-origin
 * absolute path — otherwise the restore becomes an open redirect.
 *
 * v0.2.8 加固：原来只排除 `//` 和 `/\` 两个前缀，但**控制字符**能绕过它们：
 * 浏览器解析 URL 时会把制表符 / 换行从任意位置删掉，所以 `"/\t/evil.example"`
 * 先通过前缀检查，再被解析成 `https://evil.example/`。`replaceState` 遇到跨域
 * URL 会抛 SecurityError（已被调用处的 try/catch 吃掉），因此当时并未真的跳走，
 * 但这层校验的意图是「只接受同源路径」，靠「下游会抛错」兜底不算校验。
 *
 * 现在直接用 URL 解析器的结果做判定：先拒控制字符与反斜杠，再把候选值按
 * **同一个 origin** 解析，仍然要求 `url.origin` 等于基线 origin 才放行。
 */

/** 控制字符（含 \t \n \r）与 DEL：URL 解析器会把它们静默删掉。 */
function hasControlChar(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

/**
 * @param raw sessionStorage 里取出的候选路径
 * @param origin 当前 origin，默认取 `location.origin`；测试里可显式传入
 */
export function safeStashTarget(raw: string | null | undefined, origin?: string): string | null {
  if (!raw) return null
  if (hasControlChar(raw)) return null
  // 反斜杠会被部分浏览器规范化成 "/"（"/\evil.example" → "//evil.example"）
  if (raw.includes('\\')) return null
  if (!raw.startsWith('/')) return null
  if (raw.startsWith('//')) return null

  const base = origin ?? (typeof location === 'undefined' ? null : location.origin)
  // 没有基线（如测试环境无 location）时，前缀检查已经足够挡住协议相对地址。
  if (!base) return raw

  try {
    const resolved = new URL(raw, base)
    if (resolved.origin !== base) return null
  } catch {
    return null
  }
  return raw
}
