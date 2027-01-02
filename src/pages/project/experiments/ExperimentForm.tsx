import { describeError } from '@/lib/errors'
import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { ASSUMPTION_TYPE_META } from '@/lib/assumption-meta'
import type { Assumption, Experiment } from '@/schemas/entities'
import { createExperiment, updateExperiment } from '@/services/experiments'
import { useT } from '@/lib/i18n'
import { truncate } from '@/lib/text'
import { OUTCOME_META, type ExperimentOutcome } from './experiment-meta'
import { inputClass } from '@/components/ui/field'

interface ExperimentFormProps {
  /** Required when creating; editing passes `initial` instead. */
  projectId?: string
  initial?: Experiment
  assumptions: Assumption[]
  onDone: () => void
  onCancel: () => void
}

/** Create/edit form for one experiment. Status/result live on the card. */
export function ExperimentForm({ projectId, initial, assumptions, onDone, onCancel }: ExperimentFormProps) {
  const t = useT()
  const [hypothesis, setHypothesis] = useState(initial?.hypothesis ?? '')
  const [method, setMethod] = useState(initial?.method ?? '')
  const [successCriteria, setSuccessCriteria] = useState(initial?.successCriteria ?? '')
  const [assumptionId, setAssumptionId] = useState(initial?.assumptionId ?? '')
  const [outcome, setOutcome] = useState<ExperimentOutcome | ''>(initial?.outcome ?? '')
  const [metric, setMetric] = useState(initial?.metric ?? '')
  const [actualValue, setActualValue] = useState(initial?.actualValue ?? '')
  const [ifSupported, setIfSupported] = useState(initial?.ifSupported ?? '')
  const [ifRefuted, setIfRefuted] = useState(initial?.ifRefuted ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const editing = initial !== undefined

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (!hypothesis.trim() || !method.trim()) {
      setError(t('experiment.required'))
      return
    }
    setSaving(true)
    setError(null)
    const payload = {
      hypothesis: hypothesis.trim(),
      method: method.trim(),
      successCriteria: successCriteria.trim() || null,
      assumptionId: assumptionId || null,
      outcome: outcome || null,
      metric: metric.trim(),
      actualValue: actualValue.trim(),
      ifSupported: ifSupported.trim() || null,
      ifRefuted: ifRefuted.trim() || null,
    }
    try {
      if (editing && initial) {
        await updateExperiment(initial.id, payload)
      } else if (projectId) {
        await createExperiment(projectId, payload)
      }
      onDone()
    } catch (err) {
      setError(describeError(err, t))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form
      onSubmit={(event) => {
        void handleSubmit(event)
      }}
      className="space-y-4"
    >
      <div>
        <label htmlFor="experiment-hypothesis" className="text-caption text-ink-muted">
          {t('experiment.hypothesisLabel')}
        </label>
        <textarea
          id="experiment-hypothesis"
          value={hypothesis}
          onChange={(e) => setHypothesis(e.target.value)}
          rows={3}
          maxLength={2000}
          placeholder={t('experiment.hypothesisPlaceholder')}
          className={inputClass}
        />
      </div>

      <div>
        <label htmlFor="experiment-method" className="text-caption text-ink-muted">
          {t('experiment.methodFieldLabel')}
        </label>
        <textarea
          id="experiment-method"
          value={method}
          onChange={(e) => setMethod(e.target.value)}
          rows={3}
          maxLength={1000}
          placeholder={t('experiment.methodPlaceholder')}
          className={inputClass}
        />
      </div>

      <div>
        <label htmlFor="experiment-criteria" className="text-caption text-ink-muted">
          {t('experiment.criteriaFieldLabel')}
        </label>
        <textarea
          id="experiment-criteria"
          value={successCriteria ?? ''}
          onChange={(e) => setSuccessCriteria(e.target.value)}
          rows={2}
          maxLength={2000}
          placeholder={t('experiment.criteriaPlaceholder')}
          className={inputClass}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="experiment-outcome" className="text-caption text-ink-muted">
            {t('experiments.outcome.label')}
          </label>
          <select
            id="experiment-outcome"
            value={outcome}
            onChange={(e) => setOutcome(e.target.value as ExperimentOutcome | '')}
            className={`${inputClass} min-h-11`}
          >
            <option value="">{t('experiments.outcome.none')}</option>
            {(Object.keys(OUTCOME_META) as ExperimentOutcome[]).map((value) => (
              <option key={value} value={value}>
                {t(OUTCOME_META[value].labelKey)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="experiment-metric" className="text-caption text-ink-muted">
            {t('experiments.outcome.metric')}
          </label>
          <input
            id="experiment-metric"
            value={metric}
            onChange={(e) => setMetric(e.target.value)}
            maxLength={200}
            placeholder={t('experiments.outcome.metricPlaceholder')}
            className={inputClass}
          />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="experiment-actual-value" className="text-caption text-ink-muted">
            {t('experiments.outcome.actualValue')}
          </label>
          <input
            id="experiment-actual-value"
            value={actualValue}
            onChange={(e) => setActualValue(e.target.value)}
            maxLength={200}
            placeholder={t('experiments.outcome.actualValuePlaceholder')}
            className={inputClass}
          />
        </div>
      </div>

      <div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label htmlFor="experiment-if-supported" className="text-caption text-ink-muted">
            {t('experiment.ifSupportedLabel')}
            <textarea
              id="experiment-if-supported"
              value={ifSupported}
              onChange={(e) => setIfSupported(e.target.value)}
              rows={2}
              maxLength={1000}
              className={`${inputClass} mt-1`}
            />
          </label>
          <label htmlFor="experiment-if-refuted" className="text-caption text-ink-muted">
            {t('experiment.ifRefutedLabel')}
            <textarea
              id="experiment-if-refuted"
              value={ifRefuted}
              onChange={(e) => setIfRefuted(e.target.value)}
              rows={2}
              maxLength={1000}
              className={`${inputClass} mt-1`}
            />
          </label>
        </div>

        <label htmlFor="experiment-assumption" className="text-caption text-ink-muted">
          {t('experiment.linkAssumption')}
        </label>
        <select
          id="experiment-assumption"
          value={assumptionId ?? ''}
          onChange={(e) => setAssumptionId(e.target.value)}
          className={`${inputClass} min-h-11`}
        >
          <option value="">{t('experiment.linkNone')}</option>
          {assumptions.map((a) => (
            <option key={a.id} value={a.id}>
              [{t(ASSUMPTION_TYPE_META[a.type].labelKey)}] {truncate(a.statement, 32)}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <p role="alert" className="text-body-sm text-danger">
          {error}
        </p>
      )}

      <div className="flex gap-2">
        <Button type="submit" disabled={saving || !hypothesis.trim() || !method.trim()}>
          {saving ? t('common.saving') : editing ? t('common.saveEdit') : t('experiment.add')}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  )
}
