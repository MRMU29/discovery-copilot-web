/** Export-time redaction: fixed three patterns, URL → email → phone. */

export interface ReportRedactTokens {
  email: string
  phone: string
  url: string
}

export interface ReportRedactInput {
  title: string
  content: string
}

// URL ends at whitespace, ASCII closers, pipe, or common CJK punctuation.
const URL_RE = /https?:\/\/[^\s)）|>\]，。；：！？、）】》」』”’]+/g
// 句末 ASCII 标点不属于 URL；`?`/`:` 在查询串里合法，所以不能直接从 URL_RE 排除，
// 而是在匹配后剥掉尾部标点再原样留下（`https://a.com/x,` → `[URL],`）。
const TRAILING_URL_PUNCTUATION_RE = /[.,;:!?'"]+$/
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g
const PHONE_RE = /(?<!\d)1[3-9]\d{9}(?!\d)/g

/**
 * Replace URLs, email addresses and mainland China mobile numbers with the
 * supplied tokens. Order matters: URL first, then email, then phone. The
 * resulting text does not match any pattern again, so repeated calls are
 * idempotent for tokens that themselves contain no URLs/emails/phones.
 */
export function redactReportText(text: string, tokens: ReportRedactTokens): string {
  if (!text) return text
  return text
    .replace(URL_RE, (url) => {
      const stripped = url.replace(TRAILING_URL_PUNCTUATION_RE, '')
      return tokens.url + url.slice(stripped.length)
    })
    .replace(EMAIL_RE, tokens.email)
    .replace(PHONE_RE, tokens.phone)
}

export function redactReport(
  input: ReportRedactInput,
  tokens: ReportRedactTokens,
): ReportRedactInput {
  return {
    title: redactReportText(input.title, tokens),
    content: redactReportText(input.content, tokens),
  }
}
