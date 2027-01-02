/**
 * 文本截断的唯一实现（纯函数，无 React / 无 DB）。
 *
 * 口径统一为「`max` 是含省略号的总长上限」：`truncate(text, 20)` 的返回值
 * `length <= 20`。截断点落在 UTF-16 高代理（0xd800–0xdbff）上时退一位，
 * 不留下半个 emoji。
 */

/**
 * 不应劈开代理对的安全切点：`cut` 落在高代理之后（即 `cut` 处是低代理）
 * 时退一位，其余原样返回。`cut <= 0` 返回 0。
 */
export function safeCutIndex(text: string, cut: number): number {
  if (cut <= 0) return 0
  const last = text.charCodeAt(cut - 1)
  return last >= 0xd800 && last <= 0xdbff ? cut - 1 : cut
}

/**
 * 截断到不超过 `max` 个 UTF-16 单元（含省略号 `…`）。
 * 未超长时原样返回（不做 trim）；`max <= 0` 一律返回空串。
 */
export function truncate(text: string, max: number): string {
  if (max <= 0) return ''
  if (text.length <= max) return text
  const cut = safeCutIndex(text, max - 1)
  return `${text.slice(0, cut)}…`
}
