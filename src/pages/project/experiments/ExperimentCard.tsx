import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { EVIDENCE_STRENGTHS, EVIDENCE_TYPES, type Assumption, type Experiment } from '@/schemas/entities'
import { deleteExperiment, updateExperiment } from '@/services/experiments'
import { confirmAction } from '@/components/ui/confirm'
import { useT } from '@/lib/i18n'
import {
  EVIDENCE_STRENGTH_META,
  EVIDENCE_TYPE_META,
  EXPERIMENT_STATUS_META,
  OUTCOME_META,
  type EvidenceStrength,
  type EvidenceType,
  type ExperimentOutcome,
  type ExperimentStatus,
} from './experiment-meta'
import { ExperimentForm } from './ExperimentForm'
import { RefutedForkDialog } from './RefutedForkDialog'
import { ResearchPane } from './ResearchPane'
import { inputBare, selectBlockClass } from '@/components/ui/field'

type Pane = 'none' | 'edit' | 'result' | 'sources'

const STATUS_OPTIONS = Object.entries(EXPERIMENT_STATUS_META)

interface ExperimentCardProps {
  experiment: Experiment
  /** Resolved linked assumption; null renders the 未关联 badge. */
  assumption: Assumption | null
  assumptions: Assumption[]
  /** planned/running 超过 14 天没更新时的天数；null / 省略表示不提醒。 */
  staleDays?: number | null
}

export function ExperimentCard({
  experiment,
  assumption,
  assumptions,
  staleDays = null,
}: ExperimentCardProps) {
  const t = useT()
  const [pane, setPane] = useState<Pane>('none')
  const [forkOpen, setForkOpen] = useState(false)
  const [resultDraft, setResultDraft] = useState(experiment.result ?? '')
  const [outcomeDraft, setOutcomeDraft] = useState<ExperimentOutcome | ''>(experiment.outcome ?? '')
  const [evidenceTypeDraft, setEvidenceTypeDraft] = useState<EvidenceType | ''>(experiment.evidenceType ?? '')
  const [evidenceStrengthDraft, setEvidenceStrengthDraft] = useState<EvidenceStrength | ''>(
    experiment.evidenceStrength ?? '',
  )
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const statusMeta = EXPERIMENT_STATUS_META[experiment.status]
  const outcomeMeta = experiment.outcome ? OUTCOME_META[experiment.outcome] : null
  const pendingResult =
    experiment.status === 'completed' && !experiment.result?.trim() && experiment.outcome === null

  async function handleStatus(status: ExperimentStatus) {
    setError(null)
    try {
      await updateExperiment(experiment.id, { status })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  async function handleSaveResult() {
    setError(null)
    try {
      await updateExperiment(experiment.id, {
        result: resultDraft.trim() || null,
        outcome: outcomeDraft || null,
        // 没写结论就没有「证据」可言，顺手清掉标注，避免出现「无结论但有强证据」的脏数据。
        evidenceType: outcomeDraft ? evidenceTypeDraft || null : null,
        evidenceStrength: outcomeDraft ? evidenceStrengthDraft || null : null,
      })
      setPane('none')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  async function handleDelete() {
    if (!(await confirmAction({ title: t('confirm.deleteTitle'), body: t('experiment.deleteConfirm'), tone: 'danger' }))) return
    setDeleting(true)
    setError(null)
    try {
      await deleteExperiment(experiment.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setDeleting(false)
    }
  }

  const toggle = (target: Pane) => {
    if (target === 'result') {
      // The full form may have changed these since the card mounted.
      setResultDraft(experiment.result ?? '')
      setOutcomeDraft(experiment.outcome ?? '')
      setEvidenceTypeDraft(experiment.evidenceType ?? '')
      setEvidenceStrengthDraft(experiment.evidenceStrength ?? '')
    }
    setPane((cur) => (cur === target ? 'none' : target))
  }

  return (
    <article className="rounded-lg border border-hairline bg-surface-1 p-4 shadow-card">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded-full px-2 py-0.5 text-caption ${statusMeta.badgeClass}`}>
          {t(statusMeta.labelKey)}
        </span>
        {outcomeMeta && (
          <span className={`rounded-full px-2 py-0.5 text-caption ${outcomeMeta.badgeClass}`}>
            {t(outcomeMeta.labelKey)}
          </span>
        )}
        {experiment.outcome && experiment.evidenceStrength && (
          <span
            className={`rounded-full px-2 py-0.5 text-caption ${EVIDENCE_STRENGTH_META[experiment.evidenceStrength].badgeClass}`}
            title={t('evidence.badgeTitle')}
          >
            {experiment.evidenceType ? `${t(EVIDENCE_TYPE_META[experiment.evidenceType])} · ` : ''}
            {t(EVIDENCE_STRENGTH_META[experiment.evidenceStrength].labelKey)}
          </span>
        )}
        {pendingResult && (
          <span className="rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 text-caption text-ink">
            {t('experiments.board.pendingResult')}
          </span>
        )}
        {staleDays !== null && (
          <span className="rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 text-caption text-ink">
            {t('experiments.staleBadge', { days: staleDays })}
          </span>
        )}
        {assumption ? (
          <span className="rounded-full bg-tint-blue px-2 py-0.5 text-caption text-reading-ink" title={assumption.statement}>
            {t('experiment.assumptionBadge', {
              statement:
                assumption.statement.length > 24 ? `${assumption.statement.slice(0, 24)}…` : assumption.statement,
            })}
          </span>
        ) : (
          <span className="rounded-full border border-hairline bg-surface-3 px-2 py-0.5 text-caption text-ink-faint">
            {t('experiment.unlinked')}
          </span>
        )}
      </div>

      <p className="mt-2 text-body font-medium text-ink">{experiment.hypothesis}</p>
      {experiment.successCriteria && (
        <p className="mt-1.5 text-caption text-ink-muted">
          <span className="text-ink-faint">{t('experiment.criteriaLabel')}</span>
          {experiment.successCriteria}
        </p>
      )}
      {experiment.result && (
        <p className="mt-1.5 whitespace-pre-wrap text-caption text-ink-muted">
          <span className="text-ink-faint">{t('experiment.resultLabel')}</span>
          {experiment.result}
        </p>
      )}

      {/* 方法与预演分支折进 details：需要时展开，不需要时把版面让给其他卡。 */}
      <details className="mt-2">
        <summary className="min-h-11 cursor-pointer text-caption text-ink-faint hover:text-ink-secondary md:min-h-8">
          {t('experiment.moreDetail')}
        </summary>
        <dl className="mt-1 space-y-1 text-caption text-ink-muted">
          <div>
            <dt className="inline text-ink-faint">{t('experiment.methodLabel')}</dt>
            <dd className="inline">{experiment.method}</dd>
          </div>
          {(experiment.metric || experiment.actualValue) && (
            <div>
              <dt className="inline text-ink-faint">{t('experiments.outcome.metricValueLabel')}</dt>
              <dd className="inline">
                {experiment.metric}
                {experiment.metric && experiment.actualValue ? ' = ' : ''}
                {experiment.actualValue}
              </dd>
            </div>
          )}
        </dl>

        {(experiment.ifSupported || experiment.ifRefuted) && (
          <div className="mt-2 rounded-btn bg-surface-2/60 px-2.5 py-2 text-caption">
            <p className="text-ink-faint">{t('experiment.precommitHeading')}</p>
            {experiment.ifSupported && (
              <p className="mt-1 text-ink-muted">{t('experiment.ifSupportedLine', { text: experiment.ifSupported })}</p>
            )}
            {experiment.ifRefuted && (
              <p className="mt-0.5 text-ink-muted">{t('experiment.ifRefutedLine', { text: experiment.ifRefuted })}</p>
            )}
          </div>
        )}
      </details>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-caption text-ink-muted">
        <label className="ml-auto flex items-center gap-1.5">
          <span className="text-ink-faint">{t('experiment.statusLabel')}</span>
          <select
            value={experiment.status}
            onChange={(e) => void handleStatus(e.target.value as ExperimentStatus)}
            aria-label={t('experiment.statusLabel')}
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
        <Button variant="ghost" aria-expanded={pane === 'result'} onClick={() => toggle('result')}>
          {experiment.result ? t('experiment.editResult') : t('experiment.recordResult')}
        </Button>
        <Button variant="ghost" aria-expanded={pane === 'sources'} onClick={() => toggle('sources')}>
          {t('research.count', { count: experiment.sources.length })}
        </Button>
        {/* 结论是「推翻」时，卡片上留一条出口：记下接下来怎么走。
            假设已经被标成「已证伪」就不再提示，那是已经处理过了。 */}
        {experiment.outcome === 'refuted' && assumption?.status !== 'invalidated' && (
          <Button variant="secondary" onClick={() => setForkOpen(true)}>
            {t('experiment.fork.open')}
          </Button>
        )}
        <Button variant="dangerQuiet" onClick={handleDelete} disabled={deleting}>
          {t('common.delete')}
        </Button>
      </div>

      {error && (
        <p role="alert" className="mt-2 text-body-sm text-danger">
          {error}
        </p>
      )}

      {forkOpen && (
        <RefutedForkDialog
          open
          experiment={experiment}
          assumption={assumption}
          onClose={() => setForkOpen(false)}
          onDone={() => setForkOpen(false)}
        />
      )}

      {pane === 'sources' && (
        <div className="mt-4 border-t border-hairline pt-4">
          <ResearchPane experiment={experiment} />
        </div>
      )}

      {pane === 'edit' && (
        <div className="mt-4 border-t border-hairline pt-4">
          <ExperimentForm
            initial={experiment}
            assumptions={assumptions}
            onDone={() => setPane('none')}
            onCancel={() => setPane('none')}
          />
        </div>
      )}
      {pane === 'result' && (
        <div className="mt-4 space-y-2 border-t border-hairline pt-4">
          <label htmlFor={`experiment-result-outcome-${experiment.id}`} className="text-caption text-ink-muted">
            {t('experiments.outcome.label')}
          </label>
          <select
            id={`experiment-result-outcome-${experiment.id}`}
            value={outcomeDraft}
            onChange={(e) => setOutcomeDraft(e.target.value as ExperimentOutcome | '')}
            className={selectBlockClass}
          >
            <option value="">{t('experiments.outcome.none')}</option>
            {(Object.keys(OUTCOME_META) as ExperimentOutcome[]).map((value) => (
              <option key={value} value={value}>
                {t(OUTCOME_META[value].labelKey)}
              </option>
            ))}
          </select>
          <label htmlFor={`experiment-result-${experiment.id}`} className="text-caption text-ink-muted">
            {t('experiment.resultFieldLabel')}
          </label>
          <textarea
            id={`experiment-result-${experiment.id}`}
            value={resultDraft}
            onChange={(e) => setResultDraft(e.target.value)}
            rows={3}
            maxLength={5000}
            placeholder={t('experiment.resultPlaceholder')}
            className={inputBare}
          />
          {/* 证据标注：只在写了结论时才有意义，所以整块跟着 outcome 出现。
              卡片在 300px 宽的看板列里，两列会把「未标注」挤成「未标…」——这里一律竖排。 */}
          {outcomeDraft !== '' && (
            <div className="grid gap-2">
              <label className="text-caption text-ink-muted">
                {t('experiment.evidenceType')}
                <select
                  value={evidenceTypeDraft}
                  onChange={(e) => setEvidenceTypeDraft(e.target.value as EvidenceType | '')}
                  className={`${selectBlockClass} mt-1`}
                >
                  <option value="">{t('evidence.unset')}</option>
                  {EVIDENCE_TYPES.map((value) => (
                    <option key={value} value={value}>
                      {t(EVIDENCE_TYPE_META[value])}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-caption text-ink-muted">
                {t('experiment.evidenceStrength')}
                <select
                  value={evidenceStrengthDraft}
                  onChange={(e) => setEvidenceStrengthDraft(e.target.value as EvidenceStrength | '')}
                  className={`${selectBlockClass} mt-1`}
                >
                  <option value="">{t('evidence.unset')}</option>
                  {EVIDENCE_STRENGTHS.map((value) => (
                    <option key={value} value={value}>
                      {t(EVIDENCE_STRENGTH_META[value].labelKey)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          <div className="flex gap-2">
            <Button onClick={handleSaveResult}>{t('experiment.saveResult')}</Button>
            <Button variant="ghost" onClick={() => setPane('none')}>
              {t('common.cancel')}
            </Button>
          </div>
        </div>
      )}
    </article>
  )
}
