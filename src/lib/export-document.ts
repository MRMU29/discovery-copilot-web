import { LOCALE_TAGS, getLocale } from './i18n'

/**
 * 自包含导出文档的统一外壳（报告 / 项目包 / 阶段复盘三份导出共用）。
 *
 * 安全相关字符串只在这里出现一次：锁定 CSP（`EXPORT_CSP`）、品牌 logo 的
 * data URL 白名单（`sanitizeLogoDataUrl`）与 HTML 转义（`escapeHtml`）。
 * 纯函数，无 React / 无 DB。
 */

/** 导出文档 CSP：无脚本、无外链，只允许内联样式与 data:/blob: 图片。 */
export const EXPORT_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'"

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * 只接受 `data:image/` 前缀的 logo data URL；外链（https: / javascript: / 相对路径）
 * 与空值一律返回空串。三份导出共用同一口径，避免一边白名单一边只判 truthy。
 */
export function sanitizeLogoDataUrl(value: string | null | undefined): string {
  return typeof value === 'string' && value.startsWith('data:image/') ? value : ''
}

/** 品牌 logo 内联 HTML：先过白名单，再转义属性值（含 `"` 也不破属性）；无合法 logo 返回空串。 */
export function brandLogoHtml(logoDataUrl?: string | null): string {
  const safe = sanitizeLogoDataUrl(logoDataUrl)
  return safe ? `<img src="${escapeHtml(safe)}" alt="Discovery Copilot" />` : ''
}

export const DOCUMENT_CSS = `
:root { color-scheme: light; }
* { box-sizing: border-box; }
body {
  margin: 0;
  background: #f6fbfd;
  color: #222435;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB',
    'Microsoft YaHei', 'Noto Sans SC', sans-serif;
  font-size: 16px;
  line-height: 1.65;
  -webkit-font-smoothing: antialiased;
}
.page { max-width: 780px; margin: 0 auto; padding: 48px 20px 32px; }
.doc {
  background: #ffffff;
  border: 1px solid #d3dee4;
  border-radius: 14px;
  box-shadow: 0 4px 6px -1px rgba(17, 18, 31, 0.07), 0 1px 2px rgba(17, 18, 31, 0.04);
  padding: 44px 52px 36px;
}
.brand { display: flex; align-items: center; gap: 10px; margin-bottom: 26px; }
.brand img { width: 28px; height: 28px; }
.brand span { font-size: 12px; font-weight: 600; letter-spacing: 0.08em; color: #5c6479; }
h1 { font-size: 30px; font-weight: 700; letter-spacing: -0.6px; line-height: 1.25; margin: 0 0 8px; color: #222435; }
.meta { font-size: 13px; color: #494e62; margin: 0 0 6px; }
.rule { border: none; border-top: 1px solid #d3dee4; margin: 24px 0 8px; }
.doc-body h2 {
  font-size: 20px; line-height: 1.4; margin: 30px 0 10px;
  padding-bottom: 6px; border-bottom: 1px solid #d3dee4; color: #222435;
}
.doc-body h3 { font-size: 17px; margin: 22px 0 8px; color: #222435; }
.doc-body p { margin: 10px 0; }
.doc-body ul, .doc-body ol { padding-left: 24px; margin: 10px 0; }
.doc-body li { margin: 4px 0; }
.doc-body table { border-collapse: collapse; width: 100%; margin: 14px 0; font-size: 14px; }
.doc-body th, .doc-body td { border: 1px solid #d3dee4; padding: 8px 10px; text-align: left; }
.doc-body th { background: #f6fbfd; }
.doc-body blockquote {
  border-left: 3px solid #d3dee4; margin: 12px 0; padding: 2px 14px; color: #494e62;
}
.doc-body code { background: #f6fbfd; border-radius: 6px; padding: 2px 5px; font-size: 0.9em; }
.doc-body pre { background: #f6fbfd; border-radius: 8px; padding: 14px; overflow: auto; }
.doc-body pre code { background: none; padding: 0; }
.doc-body hr { border: none; border-top: 1px solid #d3dee4; margin: 24px 0; }
.footer { font-size: 12px; color: #5c6479; text-align: center; padding: 20px 0 8px; }
`

/**
 * 外壳入参。**转义契约**：`title` / `brandLabel` / `brand` / `metaLines` / `heading` /
 * `beforeRule` / `body` / `footer` / `extraFooter` / `trailingHtml` 都是已拼好的 HTML 片段，
 * 调用方负责转义其中的用户输入（`title` 同时用于 `<title>` 与默认 `<h1>`，必须是已转义文本）。
 * 本函数只做拼接，不做二次转义——否则 `&lt;` 会被转义成 `&amp;lt;`。
 */
export interface ExportDocumentParts {
  /** 已转义的文档标题：用于 `<title>`，也是默认 `<h1>` 的内容。 */
  title: string
  /** `<html lang>`：BCP-47；默认当前 UI locale。 */
  lang?: string
  /** 品牌行 `<span>` 文案（已转义）。 */
  brandLabel: string
  /** 品牌行 logo HTML（`brandLogoHtml(...)`，可空）。 */
  brand?: string
  /** 品牌行之后、分隔线之前的 `<p class="meta">` 行（已转义，按顺序）。 */
  metaLines?: string[]
  /** 追加在 `DOCUMENT_CSS` 之后的本文档版式。 */
  extraCss?: string
  /** `<hr class="rule" />` 之后的正文 HTML。 */
  body: string
  /** 页脚 `<p class="footer">` 文案（已转义）。 */
  footer: string
  /** 品牌行与元信息之间的标题 HTML；默认 `<h1>${title}</h1>`。 */
  heading?: string
  /** 元信息之后、`<hr class="rule" />` 之前的附加 HTML（如项目包的统计胶囊）。 */
  beforeRule?: string
  /** 紧跟页脚 `<p>` 之后的附加页脚 HTML（如报告审阅水印行）。 */
  extraFooter?: string
  /** `.page` 之后、`</body>` 之前的原始 HTML（如评审包 manifest）。 */
  trailingHtml?: string
}

/**
 * 拼出自包含 HTML 导出文档。三份导出（报告 / 项目包 / 阶段复盘）输出结构、
 * 类名与 CSP 完全一致；差异（标题包裹、元信息、本文档 CSS、正文与页脚后置内容）
 * 全部由入参决定。
 */
export function wrapExportDocument(parts: ExportDocumentParts): string {
  const lang = parts.lang ?? LOCALE_TAGS[getLocale()]
  const heading = parts.heading ?? `<h1>${parts.title}</h1>`
  const meta = (parts.metaLines ?? []).map((line) => `<p class="meta">${line}</p>\n`).join('')
  const beforeRule = parts.beforeRule ? `${parts.beforeRule}\n` : ''
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta http-equiv="Content-Security-Policy" content="${EXPORT_CSP}" />
<title>${parts.title}</title>
<style>${DOCUMENT_CSS}${parts.extraCss ?? ''}</style>
</head>
<body>
<div class="page">
<article class="doc">
<div class="brand">${parts.brand ?? ''}<span>${parts.brandLabel}</span></div>
${heading}
${meta}${beforeRule}<hr class="rule" />
${parts.body}
</article>
<p class="footer">${parts.footer}</p>${parts.extraFooter ?? ''}
</div>
${parts.trailingHtml ?? ''}</body>
</html>
`
}
