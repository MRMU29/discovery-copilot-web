/**
 * 外链地址的白名单校验（v0.2.8）。
 *
 * 为什么需要：参考资料里的出处是**用户输入**，也可能是从别人发来的 `.dcopilot`
 * 里导入的——后者完全不受本机控制。它直接进 `<a href>` 时，`javascript:` 会在
 * 应用自身的 origin 里执行，等于把整库数据（IndexedDB 里的全部项目）交出去。
 *
 * React 不兜这一层：`sanitizeURL` 在 v18 里只在 DEV 打一条警告，仍然照常渲染。
 * 所以这里只放行 http/https，其余一律当作「不是链接」——调用方退化成纯文本。
 */

/** 明确的协议前缀（`scheme:` 后面不是端口号）。 */
const SCHEME = /^[a-zA-Z][a-zA-Z0-9+.-]*:/

/** 形如 `example.com:8080/x`：冒号后面是端口，不是协议。 */
const HOST_WITH_PORT = /^[^:/]+:\d/

/**
 * 把用户填的地址转成可安全放进 `href` 的 URL。
 *
 * - `https://…` / `http://…` → 原样规范化后返回
 * - `example.com/a`（没写协议）→ 补 `https://`
 * - 其它协议（`javascript:` `data:` `vbscript:` `file:` …）→ `null`
 * - 解析失败 → `null`
 *
 * 返回 `null` 不代表数据有问题，只是「不能当链接用」，原文仍要显示出来。
 */
export function safeExternalUrl(raw: string): string | null {
  const value = raw.trim()
  if (!value) return null

  let candidate: string
  if (/^https?:\/\//i.test(value)) {
    candidate = value
  } else if (HOST_WITH_PORT.test(value)) {
    // example.com:8080 → 补协议，别把 example.com 当成 scheme
    candidate = `https://${value}`
  } else if (SCHEME.test(value)) {
    // 有协议但不是 http/https（含大小写混写的 JaVaScRiPt:）
    return null
  } else {
    candidate = `https://${value}`
  }

  try {
    const url = new URL(candidate)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    // 没有主机名的 http(s)（如 http:///x）不算可用外链
    if (!url.hostname) return null
    return url.toString()
  } catch {
    return null
  }
}
