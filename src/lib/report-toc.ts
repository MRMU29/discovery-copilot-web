/**
 * Export-time table of contents. Scans ATX `##` / `###` headings outside
 * fenced code blocks. No anchors/links are emitted (the Markdown renderer has
 * no heading ids), so the TOC can never contain dead links.
 */
export function buildReportToc(content: string, heading: string): string {
  const entries: { level: 1 | 2; text: string }[] = []
  let fence: string | null = null

  for (const line of content.split(/\r?\n/)) {
    const fenceMatch = /^\s{0,3}(`{3,}|~{3,})/.exec(line)
    if (fenceMatch) {
      const marker = fenceMatch[1] ?? ''
      const markerChar = marker[0] ?? '`'
      if (fence === null) fence = markerChar
      else if (fence === markerChar) fence = null
      continue
    }
    if (fence !== null) continue

    const headingMatch = /^(#{2,3})[ \t]+(.*)$/.exec(line)
    if (!headingMatch) continue
    const marks = headingMatch[1] ?? ''
    const rawText = (headingMatch[2] ?? '').replace(/[ \t]+#+[ \t]*$/, '').trim()
    if (!rawText || /^#+$/.test(rawText)) continue
    const text = rawText
    entries.push({ level: marks.length === 2 ? 1 : 2, text })
  }

  if (entries.length === 0) return content
  const list = entries.map((entry) => (entry.level === 1 ? `- ${entry.text}` : `  - ${entry.text}`)).join('\n')
  return `## ${heading}\n\n${list}\n\n${content}`
}