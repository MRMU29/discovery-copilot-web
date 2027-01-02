import { describeError } from '@/lib/errors'
import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { ASSUMPTION_TYPE_META, STATUS_META, type AssumptionStatus } from '@/lib/assumption-meta'
import { isConfidenceEvidenceMismatch, type EvidenceStrength } from '@/lib/evidence-signal'
import type { Assumption } from '@/schemas/entities'
import { confirmAction } from '@/components/ui/confirm'
import { useT } from '@/lib/i18n'
import { deleteAssumption, updateAssumption } from '@/services/assumptions'
import { assumptionOwner } from '@/services/research'
import { ResearchPane } from '@/pages/project/experiments/ResearchPane'
import { AssumptionAudit } from './AssumptionAudit'
import { AssumptionForm } from './AssumptionForm'

type Pane = 'none' | 'edit' | 'audit' | 'sources'

const STATUS_OPTIONS = Object.entries(STATUS_META)

export function AssumptionCard({
  assumption,
  highlighted,
  experimentSummary,
  strongestEvidence,
  onInvalidated,
}: {
  assumption: Assumption
  highlighted: boolean
  /** Derived from the project's experiments; undefined = no experiments linked. */
  experimentSummary?: { supported: number; refuted: number; inconclusive: number }
  /** 该假设名下最强的一条证据强度；undefined = 没有带结论的实验。 */
  strongestEvidence?: EvidenceStrength | null
  /**
   * 状态改成「已证伪」后通知父级。这条会立刻从列表里消失（墓地在页面底部且默认闭合），
   * 不提示的话用户第一反应是「我误删了」，所以定位动作交给父级。
   */
  onInvalidated?: () => void
}) {
  const t = useT()
  const [pane, setPane] = useState<Pane>('none')
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const typeMeta = ASSUMPTION_TYPE_META[assumption.type]
  const statusMeta = STATUS_META[assumption.status]

  async function handleStatus(status: AssumptionStatus) {
    setError(null)
    try {
      await updateAssumption(assumption.id, { status }, { changedBy: 'user' })
      if (status === 'invalidated') onInvalidated?.()
    } catch (err) {
      setError(describeError(err, t))
    }
  }

  async function handleDelete() {
    if (!(await confirmAction({ title: t('confirm.deleteTitle'), body: t('assumption.deleteConfirm'), tone: 'danger' }))) return
    setDeleting(true)
    setError(null)
    try {
      await deleteAssumption(assumption.id)
    } catch (err) {
      setError(describeError(err, t))
    } finally {
      setDeleting(false)
    }
  }

  const toggle = (target: Pane) => setPane((cur) => (cur === target ? 'none' : target))

  return (
    <article
      id={`assumption-${assumption.id}`}
      className={`rounded-lg border bg-surface-1 p-4 shadow-card transition-all sm:p-5 ${
        highlighted
          ? 'border-accent-ink ring-1 ring-accent-ink'
          : 'border-hairline hover:border-hairline-strong'
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded-full px-2 py-0.5 text-caption ${typeMeta.badgeClass}`}>{t(typeMeta.labelKey)}</span>
        <span className={`rounded-full px-2 py-0.5 text-caption ${statusMeta.badgeClass}`}>
          {t(statusMeta.labelKey)}
        </span>
        {isConfidenceEvidenceMismatch(assumption.confidence, strongestEvidence) && (
          <span
            className="rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 text-caption text-ink"
            title={t('assumption.evidenceMismatchTitle', {
              confidence: Math.round((assumption.confidence ?? 0) * 100),
            })}
          >
            {t('assumption.evidenceMismatch')}
          </span>
        )}
        {/* 分数本身是黑盒：25.00 看起来精确，但没人知道怎么来的。公式挂在
            title 上，hover 就能看到，不占版面。 */}
        <span className="ml-auto text-caption text-ink-faint" title={t('assumption.priorityScoreTitle')}>
          {t('assumption.priorityScore')} <span className="text-body-sm text-ink">{assumption.priorityScore.toFixed(2)}</span>
        </span>
      </div>

      <p className="mt-2 text-body text-ink">{assumption.statement}</p>

      {experimentSummary && (
        <p className="mt-1 text-caption text-ink-muted">
          {t('assumptions.outcomeSummary')}{' '}
          {[
            [experimentSummary.supported, 'assumptions.outcome.supported'],
            [experimentSummary.refuted, 'assumptions.outcome.refuted'],
            [experimentSummary.inconclusive, 'assumptions.outcome.inconclusive'],
          ]
            .filter(([count]) => Number(count) > 0)
            .map(([count, key]) => `${t(String(key))} ${count}`)
            .join(' · ')}
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-caption text-ink-muted">
        <span>{t('assumption.impactLabel', { value: assumption.impact })}</span>
        <span>{t('assumption.riskLabel', { value: assumption.risk })}</span>
        <span>
          {t('assumption.confidenceLabel', {
            value: assumption.confidence === null ? t('assumption.unassessed') : `${Math.round(assumption.confidence * 100)}%`,
          })}
        </span>
        <label className="ml-auto flex items-center gap-1.5">
          <span className="text-ink-faint">{t('assumption.statusLabel')}</span>
          <select
            value={assumption.status}
            onChange={(e) => void handleStatus(e.target.value as AssumptionStatus)}
            aria-label={t('assumption.statusLabel')}
            className="min-h-11 rounded-btn border border-hairline-strong bg-surface-2 px-2 text-caption text-ink focus:border-accent-focus focus:outline-none md:min-h-9"
          >
            {STATUS_OPTIONS.map(([value, meta]) => (
              <option key={value} value={value}>
                {t(meta.labelKey)}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="secondary" aria-expanded={pane === 'edit'} onClick={() => toggle('edit')}>
          {t('common.edit')}
        </Button>
        <Button variant="ghost" aria-expanded={pane === 'audit'} onClick={() => toggle('audit')}>
          {t('assumption.history')}
        </Button>
        <Button variant="ghost" aria-expanded={pane === 'sources'} onClick={() => toggle('sources')}>
          {t('research.count', { count: assumption.sources.length })}
        </Button>
        <Button variant="dangerQuiet" onClick={() => { void handleDelete() }} disabled={deleting}>
          {t('common.delete')}
        </Button>
      </div>

      {error && (
        <p role="alert" className="mt-2 text-body-sm text-danger">
          {error}
        </p>
      )}

      {pane === 'edit' && (
        <div className="mt-4 border-t border-hairline pt-4">
          <AssumptionForm initial={assumption} onDone={() => setPane('none')} onCancel={() => setPane('none')} />
        </div>
      )}
      {pane === 'audit' && (
        <div className="mt-4 border-t border-hairline pt-4">
          <AssumptionAudit assumptionId={assumption.id} />
        </div>
      )}
      {pane === 'sources' && (
        <div className="mt-4 border-t border-hairline pt-4">
          <ResearchPane owner={assumptionOwner(assumption)} />
        </div>
      )}
    </article>
  )
}
