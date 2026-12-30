import { describe, expect, it } from 'vitest'
import {
  deriveSections,
  diffLines,
  initialReportReviewState,
  mergeSections,
  regenerateIntent,
  reportReviewReducer,
  snapshotForRegeneration,
  splitSections,
  type ReportReviewDraft,
  type ReportReviewState,
} from '@/lib/report-review'

function draft(content: string, title = '报告', sections = deriveSections(content)): ReportReviewDraft {
  return { title, sections, content }
}

const OLD = draft('intro old\n## 背景\nold A\n## 结论\nold B', '旧报告')
const NEW = draft('intro new\n## 背景\nnew A\n## 新节\nnew C', '新报告')

function withFirstDraft(value: ReportReviewDraft = OLD): ReportReviewState {
  return reportReviewReducer(initialReportReviewState(), {
    type: 'generationSucceeded',
    lockedPrevious: null,
    incoming: value,
  })
}

function withComparison(): ReportReviewState {
  const compared = reportReviewReducer(withFirstDraft(), {
    type: 'generationSucceeded',
    lockedPrevious: OLD,
    incoming: NEW,
  })
  const merging = reportReviewReducer(compared, { type: 'startMerge' })
  return reportReviewReducer(merging, { type: 'togglePick', index: 1, checked: false })
}

describe('diffLines', () => {
  it('marks identical text as unchanged with aligned line numbers', () => {
    const { lines, truncated } = diffLines('a\nb', 'a\nb')
    expect(truncated).toBe(false)
    expect(lines.every((line) => line.type === 'same')).toBe(true)
    expect(lines.map((line) => [line.leftNo, line.rightNo])).toEqual([
      [1, 1],
      [2, 2],
    ])
  })

  it('detects insertions, deletions and replacements', () => {
    const { lines } = diffLines('keep\nold\nkeep2', 'keep\nnew\nkeep2\nextra')
    expect(lines.filter((line) => line.type === 'same').map((line) => line.text)).toEqual([
      'keep',
      'keep2',
    ])
    expect(lines.some((line) => line.type === 'removed' && line.text === 'old')).toBe(true)
    expect(lines.some((line) => line.type === 'added' && line.text === 'new')).toBe(true)
    expect(lines.at(-1)).toMatchObject({ type: 'added', text: 'extra', leftNo: null, rightNo: 4 })
  })

  it('keeps empty lines instead of swallowing them', () => {
    const { lines } = diffLines('a\n\nb', 'a\nb')
    expect(lines.filter((line) => line.type === 'removed')).toHaveLength(1)
    expect(lines.find((line) => line.type === 'removed')?.text).toBe('')
  })

  it('degrades to a block replace beyond the cell budget', () => {
    const before = Array.from({ length: 600 }, (_, i) => `old ${i}`).join('\n')
    const after = Array.from({ length: 600 }, (_, i) => `new ${i}`).join('\n')
    const { lines, truncated } = diffLines(before, after)
    expect(truncated).toBe(true)
    expect(lines.filter((line) => line.type === 'removed')).toHaveLength(600)
    expect(lines.filter((line) => line.type === 'added')).toHaveLength(600)
  })
})

describe('splitSections', () => {
  it('returns a single preamble when there is no h2', () => {
    const sections = splitSections('just text\nmore')
    expect(sections).toHaveLength(1)
    expect(sections[0].heading).toBeNull()
    expect(sections[0].body).toBe('just text\nmore')
  })

  it('splits on h2 headings and keeps the marker in the body', () => {
    const sections = splitSections('intro\n## 背景\nbody A\n## 结论\nbody B')
    expect(sections.map((section) => section.heading)).toEqual([null, '背景', '结论'])
    expect(sections[1].body).toBe('## 背景\nbody A')
    expect(sections[2].body).toBe('## 结论\nbody B')
  })

  it('keeps an empty preamble at index 0 when the content starts with h2 and trims headings', () => {
    const sections = splitSections('##   背景  \nbody A')
    expect(sections.map((section) => section.heading)).toEqual([null, '背景'])
    expect(sections[0].body).toBe('')
    expect(sections[1].body).toBe('##   背景  \nbody A')
  })
})

describe('mergeSections', () => {
  const before = ['intro old', '## A', 'old A', '## B', 'old B'].join('\n')
  const after = ['intro new', '## A', 'new A', '## C', 'new C'].join('\n')

  it('takes the picked version of each section and appends old-only sections', () => {
    const merged = mergeSections(before, after, [true, true, false])
    expect(merged).toContain('intro new')
    expect(merged).toContain('new A')
    expect(merged).toContain('new C') // no old "C" to fall back to
    expect(merged).toContain('old B') // dropped by the new draft, kept
    expect(merged.endsWith('\n')).toBe(true)
  })

  it('falls back to the old section with the same heading', () => {
    const merged = mergeSections(before, after, [true, false, true])
    expect(merged).toContain('old A')
    expect(merged).not.toContain('new A')
  })

  it('still preserves old-only sections when every new section is picked', () => {
    // "Merge" is not "replace": sections the new draft dropped come back at the
    // end. The explicit "keep new" action is the way to discard them.
    const merged = mergeSections(before, after, [true, true, true])
    expect(merged).toBe(`${after}\n## B\nold B\n`)
  })

  it('uses the old preamble only when picks[0] is explicitly false', () => {
    const oldPreamble = mergeSections(before, after, [false, true, true])
    expect(oldPreamble).toContain('intro old')
    expect(oldPreamble).not.toContain('intro new')
    const defaultPreamble = mergeSections(before, after, [])
    expect(defaultPreamble).toContain('intro new')
  })
})

describe('deriveSections', () => {
  it('extracts unique ## headings in order and ignores deeper levels', () => {
    const content = '## 背景\ntext\n## 假设优先级\nmore\n## 结论与下一步\nend'
    expect(deriveSections(content)).toEqual(['背景', '假设优先级', '结论与下一步'])
    expect(deriveSections('## A\n## A\n### B\n## ')).toEqual(['A'])
  })
})

describe('reportReviewReducer', () => {
  it('starts in config stage and handles the first generation without comparison state', () => {
    const initial = initialReportReviewState()
    expect(initial).toEqual({
      stage: 'config',
      draft: null,
      previousDraft: null,
      pendingDraft: null,
      origin: 'byok',
      renderView: 'render',
      mergeMode: false,
      mergePicks: [],
    })

    const next = reportReviewReducer(initial, {
      type: 'generationSucceeded',
      lockedPrevious: null,
      incoming: OLD,
    })
    expect(next.draft).toEqual(OLD)
    expect(next.previousDraft).toBeNull()
    expect(next.pendingDraft).toBeNull()
    expect(next.stage).toBe('preview')
    expect(next.renderView).toBe('render')
    expect(next.mergeMode).toBe(false)
    expect(next.mergePicks).toEqual([])
    expect(next.origin).toBe('byok')
  })

  it('locks previous at generation start and never reads the latest draft in success', () => {
    const started = withFirstDraft(OLD)
    const locked = snapshotForRegeneration(started)
    expect(locked).toEqual(OLD)

    const running = reportReviewReducer(started, { type: 'generationStarted' })
    expect(running.origin).toBe('byok')
    const editedDuringRun = reportReviewReducer(running, {
      type: 'draftEdited',
      patch: { title: '运行中修改' },
    })
    const succeeded = reportReviewReducer(editedDuringRun, {
      type: 'generationSucceeded',
      lockedPrevious: locked,
      incoming: NEW,
    })
    expect(succeeded.previousDraft).toEqual(OLD)
    expect(succeeded.previousDraft?.title).toBe('旧报告')
    expect(succeeded.pendingDraft).toEqual(NEW)
    expect(succeeded.draft?.title).toBe('运行中修改')
    expect(succeeded.stage).toBe('preview')
    expect(succeeded.renderView).toBe('render')
    expect(succeeded.mergeMode).toBe(false)
    expect(succeeded.mergePicks).toEqual([])
  })

  it('onError returns to config, drops comparison and merge state atomically, and keeps the draft', () => {
    const merging = withComparison()
    expect(merging.mergeMode).toBe(true)
    expect(merging.mergePicks).toEqual([true, false, true])
    const failed = reportReviewReducer(
      reportReviewReducer(merging, { type: 'renderViewChanged', view: 'source' }),
      { type: 'generationFailed' },
    )
    expect(failed.stage).toBe('config')
    expect(failed.draft).toEqual(OLD)
    expect(failed.previousDraft).toBeNull()
    expect(failed.pendingDraft).toBeNull()
    expect(failed.mergeMode).toBe(false)
    expect(failed.mergePicks).toEqual([])
  })

  it('gates regeneration by origin and clears comparison state when Relay applies', () => {
    expect(regenerateIntent(withFirstDraft(OLD))).toBe('generate')

    const relayed = reportReviewReducer(withComparison(), { type: 'relayApplied', draft: NEW })
    expect(relayed).toMatchObject({
      stage: 'preview',
      origin: 'relay',
      renderView: 'render',
      previousDraft: null,
      pendingDraft: null,
      mergeMode: false,
      mergePicks: [],
    })
    expect(relayed.draft).toEqual(NEW)
    expect(regenerateIntent(relayed)).toBe('relay-prompt')

    const promptStage = reportReviewReducer(relayed, { type: 'relayPromptOpened' })
    expect(promptStage.stage).toBe('relay')
    expect(reportReviewReducer(promptStage, { type: 'backToConfig' }).stage).toBe('config')
  })

  it('acceptPending adopts the pending draft and clears all review state', () => {
    const accepted = reportReviewReducer(withComparison(), { type: 'acceptPending' })
    expect(accepted.draft).toEqual(NEW)
    expect(accepted.previousDraft).toBeNull()
    expect(accepted.pendingDraft).toBeNull()
    expect(accepted.mergeMode).toBe(false)
    expect(accepted.mergePicks).toEqual([])
  })

  it('keepPrevious keeps the old draft and clears all review state', () => {
    const kept = reportReviewReducer(withComparison(), { type: 'keepPrevious' })
    expect(kept.draft).toEqual(OLD)
    expect(kept.previousDraft).toBeNull()
    expect(kept.pendingDraft).toBeNull()
    expect(kept.mergeMode).toBe(false)
    expect(kept.mergePicks).toEqual([])
  })

  it('startMerge binds mergePicks to pending sections and togglePick emits a same-length array', () => {
    const compared = reportReviewReducer(withFirstDraft(), {
      type: 'generationSucceeded',
      lockedPrevious: OLD,
      incoming: NEW,
    })
    const merging = reportReviewReducer(compared, { type: 'startMerge' })
    const pendingCount = splitSections(NEW.content).length
    expect(merging.mergeMode).toBe(true)
    expect(merging.mergePicks).toHaveLength(pendingCount)
    expect(merging.mergePicks).toEqual([true, true, true])

    const toggled = reportReviewReducer(merging, { type: 'togglePick', index: 2, checked: false })
    expect(toggled.mergePicks).toEqual([true, true, false])
    expect(toggled.mergePicks).toHaveLength(pendingCount)
    expect(reportReviewReducer(toggled, { type: 'togglePick', index: 99, checked: true })).toBe(toggled)
    expect(reportReviewReducer(toggled, { type: 'togglePick', index: -1, checked: true })).toBe(toggled)

    const stale = { ...toggled, mergePicks: [false] }
    const normalized = reportReviewReducer(stale, { type: 'togglePick', index: 1, checked: false })
    expect(normalized.mergePicks).toEqual([false, false, true])
    expect(normalized.mergePicks).toHaveLength(pendingCount)

    const cancelled = reportReviewReducer(toggled, { type: 'cancelMerge' })
    expect(cancelled.mergeMode).toBe(false)
    expect(cancelled.mergePicks).toEqual([])
    expect(cancelled.previousDraft).toEqual(OLD)
    expect(cancelled.pendingDraft).toEqual(NEW)
  })

  it('applyMerge merges picked sections, preserves pending fields, and clears review state', () => {
    const applied = reportReviewReducer(withComparison(), { type: 'applyMerge' })
    const merged = 'intro new\n## 背景\nold A\n## 新节\nnew C\n## 结论\nold B\n'
    expect(applied.draft).toEqual({
      ...NEW,
      content: merged,
      sections: ['背景', '新节', '结论'],
    })
    expect(applied.draft?.title).toBe('新报告')
    expect(applied.previousDraft).toBeNull()
    expect(applied.pendingDraft).toBeNull()
    expect(applied.mergeMode).toBe(false)
    expect(applied.mergePicks).toEqual([])
  })

  it('applyMerge guards missing drafts and falls back to pendingDraft.sections when heads are absent', () => {
    const alone = withFirstDraft(OLD)
    expect(reportReviewReducer(alone, { type: 'applyMerge' })).toBe(alone)

    const oldFlat: ReportReviewDraft = { title: '旧', sections: ['旧章节'], content: '旧正文' }
    const newFlat: ReportReviewDraft = { title: '新标题', sections: ['模型章节'], content: '新正文' }
    const compared = reportReviewReducer(withFirstDraft(oldFlat), {
      type: 'generationSucceeded',
      lockedPrevious: oldFlat,
      incoming: newFlat,
    })
    const merging = reportReviewReducer(compared, { type: 'startMerge' })
    const applied = reportReviewReducer(merging, { type: 'applyMerge' })
    expect(applied.draft).toEqual({
      title: '新标题',
      sections: ['模型章节'],
      content: '新正文\n',
    })
  })

  it('edits the draft only when present and switches render view independently', () => {
    const empty = initialReportReviewState()
    expect(reportReviewReducer(empty, { type: 'draftEdited', patch: { title: 'x' } })).toBe(empty)

    const edited = reportReviewReducer(withFirstDraft(OLD), {
      type: 'draftEdited',
      patch: { title: '手改标题' },
    })
    expect(edited.draft).toEqual({ ...OLD, title: '手改标题' })
    const source = reportReviewReducer(edited, { type: 'renderViewChanged', view: 'source' })
    expect(source.renderView).toBe('source')
    expect(source.stage).toBe('preview')
  })
})
