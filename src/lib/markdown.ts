import DOMPurify from 'dompurify'
import { marked } from 'marked'

/**
 * Report / AI output rendering. Both sources are untrusted (the model can
 * emit HTML), so every render goes marked → DOMPurify before it may touch
 * innerHTML — in-app AND in the shared .html export file.
 *
 * 链接只允许 http/https/mailto/锚点/站内绝对路径——`javascript:` 与 `data:` 会被丢掉。
 */
const ALLOWED_URI_REGEXP = /^(?:https?:|mailto:|#|\/)/i

/**
 * v0.2.8 收紧了两类「不执行脚本也能办坏事」的标签：
 *
 * - `style` 属性：报告内容可能来自别人发来的 `.dcopilot`。一条
 *   `position:fixed;inset:0` 的 div 就能盖住整个界面，做出「请重新输入 API Key」
 *   之类的假表单（`style-src 'unsafe-inline'` 允许内联样式，CSP 拦不住）。
 * - `form` / `input` / `button` 等：假表单要能提交才有意义，报告里不需要它们。
 *
 * 正常报告只用标题、列表、表格、代码块与链接，这几条都不受影响。
 */
const SANITIZE_OPTIONS = {
  ALLOWED_URI_REGEXP,
  FORBID_TAGS: ['form', 'input', 'button', 'select', 'textarea', 'style'],
  FORBID_ATTR: ['style'],
}

export function renderMarkdown(markdown: string): string {
  const html = marked.parse(markdown, { async: false })
  return DOMPurify.sanitize(html, SANITIZE_OPTIONS)
}
