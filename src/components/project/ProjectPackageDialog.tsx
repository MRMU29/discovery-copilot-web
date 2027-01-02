import { describeError } from '@/lib/errors'
import { useMemo, useRef, useState, type ChangeEvent } from 'react'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { textareaMonoClass } from '@/components/ui/field'
import { useAssumptions, useExperiments } from '@/app/hooks/useProjectWorkspace'
import { nowIso } from '@/lib/clock'
import { downloadFile } from '@/lib/download'
import { useT } from '@/lib/i18n'
import { truncate } from '@/lib/text'
import {
  buildFeedbackDecisions,
  extractReviewManifest,
  parseReviewFeedback,
  resolveReviewFeedback,
  type ResolvedFeedbackItem,
  type ReviewManifest,
} from '@/lib/review-feedback'
import { createDecision, listDecisionsByProject } from '@/services/decisions'
import { buildProjectPackage } from '@/services/project-package'

const TARGET_LABEL_MAX = 80

/** File.text() 在少量环境缺失；退回 FileReader（测试里也能读到真实文件内容）。 */
function readFileText(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text()
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '')
    reader.onerror = () => reject(reader.error ?? new Error('read failed'))
    reader.readAsText(file)
  })
}

function shortText(text: string, max = TARGET_LABEL_MAX): string {
  return truncate(text.replace(/\s+/g, ' ').trim(), max)
}

/**
 * Project-package entry (§v0.2.4). One button, one file: the dialog explains
 * what leaves the browser and refuses (rather than truncates) above 2 MB.
 *
 * 评审回填（feat/review-feedback）：同一对话框内导入评审包 HTML + 粘贴评审者
 * 回填文本，按 manifest 把编号映射回项目条目，预览后批量写入决策日志。
 */
export function ProjectPackageDialog({
  projectId,
  open,
  onClose,
}: {
  projectId: string
  open: boolean
  onClose: () => void
}) {
  const t = useT()
  const [building, setBuilding] = useState<'standard' | 'review' | null>(null)
  const [error, setError] = useState<string | null>(null)

  const assumptions = useAssumptions(projectId)
  const experiments = useExperiments(projectId)
  const targetsReady = assumptions !== undefined && experiments !== undefined

  const [manifest, setManifest] = useState<ReviewManifest | null>(null)
  const [manifestName, setManifestName] = useState('')
  const [manifestError, setManifestError] = useState<string | null>(null)
  const [feedbackText, setFeedbackText] = useState('')
  const [selectionOverride, setSelectionOverride] = useState<Record<number, boolean> | null>(null)
  const [applied, setApplied] = useState<Set<number>>(new Set())
  const [applying, setApplying] = useState(false)
  const [applyError, setApplyError] = useState<string | null>(null)
  const [applyNotice, setApplyNotice] = useState<string | null>(null)
  const fileRequest = useRef(0)

  const parsed = useMemo(() => parseReviewFeedback(feedbackText), [feedbackText])
  const resolved = useMemo(() => resolveReviewFeedback(parsed.items, manifest), [parsed.items, manifest])
  const assumptionById = useMemo(
    () => new Map((assumptions ?? []).map((row) => [row.id, row] as const)),
    [assumptions],
  )
  const experimentById = useMemo(
    () => new Map((experiments ?? []).map((row) => [row.id, row] as const)),
    [experiments],
  )

  async function handleBuild(mode: 'standard' | 'review') {
    setBuilding(mode)
    setError(null)
    try {
      const result = await buildProjectPackage(projectId, mode)
      if (!result.ok) {
        setError(
          result.reason === 'too-large'
            ? t('package.tooLarge', { mb: (result.bytes / 1024 / 1024).toFixed(2) })
            : t('package.failed', { message: result.reason }),
        )
        return
      }
      downloadFile(result.fileName, result.html, 'text/html;charset=utf-8')
      onClose()
    } catch (err) {
      setError(t('package.failed', { message: describeError(err, t) }))
    } finally {
      setBuilding(null)
    }
  }

  function resetFeedbackProgress() {
    setSelectionOverride(null)
    setApplied(new Set())
    setApplyError(null)
    setApplyNotice(null)
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    resetFeedbackProgress()
    const request = fileRequest.current + 1
    fileRequest.current = request
    if (!file) {
      setManifest(null)
      setManifestName('')
      setManifestError(null)
      return
    }
    setManifestName(file.name)
    try {
      const text = await readFileText(file)
      if (fileRequest.current !== request) return
      const next = extractReviewManifest(text)
      setManifest(next)
      setManifestError(next ? null : t('package.feedbackManifestFail'))
    } catch (err) {
      if (fileRequest.current !== request) return
      setManifest(null)
      setManifestError(
        t('package.feedbackFileReadFail', { message: describeError(err, t) }),
      )
    }
  }

  function handleTextChange(value: string) {
    setFeedbackText(value)
    resetFeedbackProgress()
  }

  /** 已匹配且目标仍在项目里，才允许勾选 / 写入。 */
  function isSelectable(item: ResolvedFeedbackItem): boolean {
    if (!item.matched || !item.targetId || !targetsReady) return false
    return item.kind === 'assumption'
      ? assumptionById.has(item.targetId)
      : experimentById.has(item.targetId)
  }

  function isChecked(index: number): boolean {
    if (applied.has(index)) return true
    const override = selectionOverride?.[index]
    if (override !== undefined) return override
    const item = resolved[index]
    if (!item || !isSelectable(item)) return false
    // 模板里原样没动的空行（判断与依据都为空）不算回填，默认不勾。
    return item.judgment.trim().length > 0 || item.basis.trim().length > 0
  }

  function toggleSelection(index: number, checked: boolean) {
    setSelectionOverride((prev) => ({ ...(prev ?? {}), [index]: checked }))
    setApplyError(null)
    setApplyNotice(null)
  }

  const pendingIndexes = resolved
    .map((_item, index) => index)
    .filter((index) => !applied.has(index) && isChecked(index) && resolved[index] && isSelectable(resolved[index]))

  async function handleApply() {
    if (applying || pendingIndexes.length === 0) return
    setApplying(true)
    setApplyError(null)
    setApplyNotice(null)
    const now = nowIso()
    const processed = new Set<number>()
    let written = 0
    let skipped = 0
    let failure: string | null = null

    // 同一 (targetId, statement) 已在决策日志里就跳过：日志只追加，不删改。
    const existingKeys = new Set<string>()
    try {
      const existingRows = await listDecisionsByProject(projectId)
      for (const row of existingRows) {
        for (const id of row.linkedAssumptionIds) existingKeys.add(`${id}\u0000${row.statement}`)
        for (const id of row.linkedExperimentIds) existingKeys.add(`${id}\u0000${row.statement}`)
      }
    } catch (err) {
      setApplyError(t('package.feedbackApplyFailed', { message: describeError(err, t) }))
      setApplying(false)
      return
    }

    for (const index of pendingIndexes) {
      const decision = buildFeedbackDecisions([resolved[index]], now)[0]
      if (!decision) continue
      const key = `${decision.targetId}\u0000${decision.statement}`
      if (existingKeys.has(key)) {
        skipped += 1
        processed.add(index)
        continue
      }
      try {
        await createDecision(projectId, {
          statement: decision.statement,
          rationale: decision.rationale,
          linkedAssumptionIds: decision.linkedAssumptionIds,
          linkedExperimentIds: decision.linkedExperimentIds,
        })
        written += 1
        processed.add(index)
        existingKeys.add(key)
      } catch (err) {
        failure = describeError(err, t)
        break
      }
    }
    if (processed.size > 0) setApplied((prev) => new Set([...prev, ...processed]))
    if (written > 0 && skipped > 0) {
      setApplyNotice(t('package.feedbackAppliedWithSkipped', { written, skipped }))
    } else if (written > 0) {
      setApplyNotice(t('package.feedbackApplied', { count: written }))
    } else if (skipped > 0) {
      setApplyNotice(t('package.feedbackSkippedAll', { skipped }))
    }
    if (failure !== null) setApplyError(t('package.feedbackApplyFailed', { message: failure }))
    setApplying(false)
  }

  function targetLabel(item: ResolvedFeedbackItem): { text: string; tone: string } {
    if (!item.matched) {
      return {
        text:
          item.reason === 'no-manifest'
            ? t('package.feedbackNoManifestReason')
            : t('package.feedbackUnmatched', { code: item.code }),
        tone: 'text-ink-muted',
      }
    }
    if (!targetsReady) return { text: t('package.feedbackTargetLoading'), tone: 'text-ink-muted' }
    if (item.kind === 'assumption') {
      const row = item.targetId ? assumptionById.get(item.targetId) : undefined
      if (!row) return { text: t('package.feedbackTargetGone'), tone: 'text-danger' }
      return {
        text: `${t('package.feedbackTargetAssumption')} · ${shortText(row.statement)}`,
        tone: 'text-ink-secondary',
      }
    }
    const row = item.targetId ? experimentById.get(item.targetId) : undefined
    if (!row) return { text: t('package.feedbackTargetGone'), tone: 'text-danger' }
    return {
      text: `${t('package.feedbackTargetExperiment')} · ${shortText(row.hypothesis)}`,
      tone: 'text-ink-secondary',
    }
  }

  const showPreview = feedbackText.trim().length > 0

  return (
    <Dialog open={open} title={t('package.dialogTitle')} onClose={onClose} size="lg">
      <div className="space-y-4">
        <p className="text-body-sm text-ink-secondary">{t('package.dialogDesc')}</p>
        <p className="text-caption text-ink-muted">{t('package.reviewDesc')}</p>
        {error && (
          <p role="alert" className="text-body-sm text-danger">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void handleBuild('standard')} disabled={building !== null}>
            {building === 'standard' ? t('package.building') : t('package.download')}
          </Button>
          <Button variant="secondary" onClick={() => void handleBuild('review')} disabled={building !== null}>
            {building === 'review' ? t('package.building') : t('package.downloadReview')}
          </Button>
          <Button variant="ghost" onClick={onClose} disabled={building !== null}>
            {t('common.cancel')}
          </Button>
        </div>

        <section className="space-y-3 border-t border-hairline pt-4" aria-labelledby="package-feedback-heading">
          <h2 id="package-feedback-heading" className="text-body font-semibold text-ink">
            {t('package.feedbackTitle')}
          </h2>
          <p className="text-body-sm text-ink-secondary">{t('package.feedbackDesc')}</p>

          <div>
            <label htmlFor="package-feedback-file" className="text-body-sm font-semibold text-ink-secondary">
              {t('package.feedbackFileLabel')}
            </label>
            <input
              id="package-feedback-file"
              type="file"
              accept=".html,text/html"
              onChange={(event) => void handleFileChange(event)}
              className="mt-1 block w-full text-body-sm text-ink-secondary file:mr-3 file:min-h-11 file:rounded-btn file:border file:border-hairline-strong file:bg-surface-2 file:px-3 file:py-1.5 file:text-body-sm file:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-focus"
            />
            {manifestError && (
              <p role="alert" className="mt-1 text-body-sm text-danger">
                {manifestError}
              </p>
            )}
            {manifest && (
              <p role="status" className="mt-1 text-body-sm text-ink-muted">
                {t('package.feedbackManifestOk', {
                  name: manifestName,
                  assumptions: manifest.assumptions.length,
                  experiments: manifest.experiments.length,
                })}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="package-feedback-text" className="text-body-sm font-semibold text-ink-secondary">
              {t('package.feedbackTextLabel')}
            </label>
            <textarea
              id="package-feedback-text"
              value={feedbackText}
              onChange={(event) => handleTextChange(event.target.value)}
              rows={5}
              aria-describedby="package-feedback-text-hint"
              placeholder={t('package.feedbackTextPlaceholder')}
              className={`${textareaMonoClass} mt-1`}
            />
            <p id="package-feedback-text-hint" className="mt-1 text-caption text-ink-faint">
              {t('package.feedbackTextHint')}
            </p>
          </div>

          {showPreview && (
            <div className="space-y-2">
              {parsed.items.length === 0 && (
                <p className="text-body-sm text-ink-muted">{t('package.feedbackNoItems')}</p>
              )}
              {parsed.ignoredLines.length > 0 && (
                <p className="text-caption text-ink-muted">
                  {t('package.feedbackIgnored', { count: parsed.ignoredLines.length })}
                </p>
              )}
              {parsed.items.length > 0 && (
                <ul className="space-y-2">
                  {resolved.map((item, index) => {
                    const target = targetLabel(item)
                    const selectable = isSelectable(item)
                    const done = applied.has(index)
                    return (
                      <li key={`${item.code}-${index}`} className="rounded-btn border border-hairline p-2">
                        <div className="flex items-start gap-2">
                          <input
                            type="checkbox"
                            className="mt-1 size-4 shrink-0 accent-accent"
                            checked={isChecked(index)}
                            disabled={!selectable || done || applying}
                            onChange={(event) => toggleSelection(index, event.target.checked)}
                            aria-label={t('package.feedbackSelectAria', { code: item.code })}
                          />
                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-body-sm font-semibold text-ink">{item.code}</span>
                              {done && (
                                <span className="text-caption font-semibold text-accent-ink">
                                  {t('package.feedbackAppliedBadge')}
                                </span>
                              )}
                            </p>
                            <p className={`text-body-sm ${target.tone}`}>{target.text}</p>
                            <div>
                              <span className="block text-caption text-ink-muted">
                                {t('package.feedbackJudgment')}
                              </span>
                              <span className="block whitespace-pre-wrap break-words text-body-sm text-ink">
                                {item.judgment || '—'}
                              </span>
                            </div>
                            <div>
                              <span className="block text-caption text-ink-muted">{t('package.feedbackBasis')}</span>
                              <span className="block whitespace-pre-wrap break-words text-body-sm text-ink">
                                {item.basis || '—'}
                              </span>
                            </div>
                          </div>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          )}

          {applyError && (
            <p role="alert" className="text-body-sm text-danger">
              {applyError}
            </p>
          )}
          {applyNotice && (
            <p role="status" className="text-body-sm text-ink-secondary">
              {applyNotice}
            </p>
          )}

          <div>
            <Button onClick={() => void handleApply()} disabled={applying || pendingIndexes.length === 0}>
              {applying ? t('package.feedbackApplying') : t('package.feedbackApply')}
            </Button>
          </div>
        </section>
      </div>
    </Dialog>
  )
}
