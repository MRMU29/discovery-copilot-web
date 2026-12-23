import { useState } from 'react'
import { useOnboarding } from '@/app/hooks/useOnboarding'
import { DEFAULT_PROMPT_OPTIONS, type PromptOptions } from '@/services/ai-gateway'
import { createProviderForRow } from '@/services/ai-providers'
import { AIReviewActions } from '@/components/ai/AIReviewActions'
import { AiProviderPicker } from '@/components/ai/AiProviderPicker'
import { BudgetNotice, ErrorLine, RouteBanner, RunStatus } from '@/components/ai/AiDialogParts'
import { useAiProviderSetup } from '@/components/ai/useAiProviderSetup'
import { useAiRunFlow } from '@/components/ai/useAiRunFlow'
import { PromptOptionsControl } from '@/components/ai/PromptOptionsControl'
import { PromptTemplatePicker } from '@/components/plugins/PromptTemplatePicker'
import type { PluginPromptTemplate } from '@/schemas/plugin'
import { RelayPanel } from '@/components/relay/RelayPanel'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { FieldHint } from '@/components/onboarding/FieldHint'
import { resolveAiRoute } from '@/lib/ai-mode'
import { ASSUMPTION_TYPE_META } from '@/lib/assumption-meta'
import type { Assumption } from '@/schemas/entities'
import {
  applySuggestedExperiments,
  buildExperimentPrompt,
  estimateExperimentRun,
  experimentSuggestionSchema,
  suggestExperiments,
  type SuggestedExperiment,
} from '@/services/experiment-ai'
import { markOnboardingDone } from '@/services/onboarding'
import { useT } from '@/lib/i18n'
import { inputClass } from '@/components/ui/field'

type Stage = 'config' | 'relay' | 'preview'

interface AIExperimentDialogProps {
  projectId: string
  projectName?: string
  assumptions: Assumption[]
  /** 从总览「下一步」跳进来时预选这条假设。 */
  initialAssumptionId?: string
  onClose: () => void
  onApplied: (created: number, skipped: number) => void
}

/**
 * Mounted only while open (parent renders {aiOpen && ...}) — state starts
 * fresh each time. Routes byok ↔ relay from settings + provider presence;
 * both paths share the same prompt bundle and the same review/apply chain.
 */
export function AIExperimentDialog({
  projectId,
  projectName,
  assumptions,
  initialAssumptionId,
  onClose,
  onApplied,
}: AIExperimentDialogProps) {
  const t = useT()
  const [stage, setStage] = useState<Stage>('config')
  const [promptOptions, setPromptOptions] = useState<PromptOptions>(DEFAULT_PROMPT_OPTIONS)
  const [promptTemplate, setPromptTemplate] = useState<PluginPromptTemplate | null>(null)
  const [assumptionId, setAssumptionId] = useState(
    assumptions.find((a) => a.id === initialAssumptionId)?.id ?? assumptions[0]?.id ?? '',
  )
  const [context, setContext] = useState('')
  const [picks, setPicks] = useState<SuggestedExperiment[]>([])
  const [checked, setChecked] = useState<boolean[]>([])
  const [applying, setApplying] = useState(false)
  const { busy, error, budgetError, estimate, run, cancel, setError } = useAiRunFlow()
  const provider = useAiProviderSetup({ onError: setError })

  const route = resolveAiRoute(provider.aiMode, provider.providers.length > 0)
  const selected = provider.selected
  const assumption = assumptions.find((a) => a.id === assumptionId) ?? null
  const onboarding = useOnboarding()
  const hintsHighlighted = onboarding !== undefined && !onboarding.fieldHints

  async function handleSuggest(budgetConfirmed = false) {
    if (!assumption || !selected || !provider.ensureKey()) return
    // §6.4 请求前预估（输入侧）：假设块 + 背景，按内置参考价折算。
    const estimate = estimateExperimentRun(
      {
        projectName,
        assumption: {
          statement: assumption.statement,
          type: assumption.type,
          impact: assumption.impact,
          risk: assumption.risk,
          confidence: assumption.confidence,
        },
        context,
      },
      promptOptions,
      selected.model,
    )
    await run({
      estimate,
      execute: (signal) =>
        suggestExperiments(createProviderForRow(selected), {
          projectId,
          projectName,
          assumption: {
            statement: assumption.statement,
            type: assumption.type,
            impact: assumption.impact,
            risk: assumption.risk,
            confidence: assumption.confidence,
          },
          context,
          signal,
          budgetConfirmed,
          promptOptions,
          promptTemplate: promptTemplate ?? undefined,
        }),
      onSuccess: (result) => {
        setPicks(result.data)
        setChecked(result.data.map(() => true))
        void markOnboardingDone('fieldHints').catch(() => undefined)
        setStage('preview')
      },
    })
  }

  function handleRelayApply(data: { experiments: SuggestedExperiment[] }) {
    setPicks(data.experiments)
    setChecked(data.experiments.map(() => true))
    setStage('preview')
  }

  function editPick(index: number, patch: Partial<SuggestedExperiment>) {
    setPicks((prev) => prev.map((p, i) => (i === index ? { ...p, ...patch } : p)))
  }

  async function handleApply() {
    if (!assumption) return
    const chosen = picks.filter((_, i) => checked[i])
    if (chosen.length === 0) {
      setError(t('ai.dialog.pickAtLeastOneExperiment'))
      return
    }
    setApplying(true)
    setError(null)
    try {
      const result = await applySuggestedExperiments(projectId, assumption.id, chosen)
      onApplied(result.created, result.skipped)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setApplying(false)
    }
  }

  const assumptionBlock = assumption ? (
    <p className="rounded-lg border border-hairline bg-surface-2 p-3 text-caption text-ink-secondary">
      <span className={`mr-1 inline-block rounded-full px-2 py-0.5 text-caption ${ASSUMPTION_TYPE_META[assumption.type].badgeClass}`}>
        {t(ASSUMPTION_TYPE_META[assumption.type].labelKey)}
      </span>
      {assumption.statement}
    </p>
  ) : null

  return (
    <Dialog
      open
      title={t('ai.experiment.title')}
      onClose={onClose}
      size={stage === 'relay' ? 'lg' : 'md'}
    >
      {!busy && stage === 'config' && (
        <div className="space-y-4">
          <RouteBanner route={route} />

          <PromptOptionsControl value={promptOptions} onChange={setPromptOptions} />

          <PromptTemplatePicker
            task="design-experiments"
            idPrefix="experiment"
            value={promptTemplate}
            onChange={setPromptTemplate}
            disabled={busy}
          />

          <div>
            <label htmlFor="ai-exp-assumption" className="text-caption text-ink-muted">
              {t('ai.experiment.assumptionLabel')}
            </label>
            <select
              id="ai-exp-assumption"
              value={assumptionId}
              onChange={(e) => setAssumptionId(e.target.value)}
              className={`${inputClass} min-h-11`}
            >
              <option value="">{t('ai.experiment.assumptionPlaceholder')}</option>
              {assumptions.map((a) => (
                <option key={a.id} value={a.id}>
                  [{t(ASSUMPTION_TYPE_META[a.type].labelKey)}]{' '}
                  {a.statement.length > 32 ? `${a.statement.slice(0, 32)}…` : a.statement}
                </option>
              ))}
            </select>
            {assumptionBlock}
            {assumptions.length === 0 && (
              <p className="mt-1 text-caption text-warning">
                {t('ai.experiment.noAssumptions')}
              </p>
            )}
          </div>

          {route === 'byok' && (
            <AiProviderPicker
              idPrefix="experiment"
              providerLabel={t('settings.aiProvider.title')}
              providers={provider.providers}
              selectedId={provider.selectedId}
              onSelect={provider.select}
              apiKey={provider.apiKey}
              onApiKeyChange={provider.updateApiKey}
              testState={provider.testState}
              testBusy={provider.testBusy}
              running={busy}
            />
          )}

          <div>
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="ai-exp-context" className="text-caption text-ink-muted">
                {t('ai.experiment.contextLabel')}
              </label>
              <FieldHint
                field={t('ai.experiment.contextField')}
                highlighted={hintsHighlighted}
                onRead={() => void markOnboardingDone('fieldHints').catch(() => undefined)}
                good={t('ai.experiment.contextGood')}
                bad={t('ai.experiment.contextBad')}
              />
            </div>
            <textarea
              id="ai-exp-context"
              value={context}
              onChange={(e) => setContext(e.target.value)}
              rows={4}
              maxLength={4000}
              placeholder={t('ai.experiment.contextPlaceholder')}
              className={inputClass}
            />
          </div>

          <BudgetNotice message={budgetError} onContinue={() => void handleSuggest(true)} />
          <ErrorLine message={error} />

          <div className="flex gap-2">
            {route === 'byok' ? (
              <Button
                onClick={() => void handleSuggest(false)}
                disabled={!assumption || provider.providers.length === 0}
              >
                {t('ai.experiment.cta')}
              </Button>
            ) : (
              <Button disabled={!assumption} onClick={() => setStage('relay')}>
                {t('ai.dialog.generatePrompt')}
              </Button>
            )}
            <Button variant="ghost" onClick={onClose}>
              {t('common.close')}
            </Button>
          </div>
        </div>
      )}

      {busy && <RunStatus label={t('ai.experiment.running')} estimate={estimate} onCancel={cancel} />}

      {stage === 'relay' && assumption && (
        <RelayPanel
          key={`${promptOptions.tone}-${promptOptions.detail}`}
          promptText={
            buildExperimentPrompt(
              {
                projectName,
                assumption: {
                  statement: assumption.statement,
                  type: assumption.type,
                  impact: assumption.impact,
                  risk: assumption.risk,
                  confidence: assumption.confidence,
                },
                context,
              },
              promptOptions,
              promptTemplate ?? undefined,
            ).relayText
          }
          schema={experimentSuggestionSchema}
          schemaDescription='{"experiments":[{"hypothesis":"可证伪的实验假设","method":"实验方法与步骤","successCriteria":"含数字的成功阈值"}]，1–3 条'
          taskType="design-experiments"
          onBack={() => setStage('config')}
          onApply={handleRelayApply}
        />
      )}

      {stage === 'preview' && (
        <div className="space-y-4">
          <p className="text-caption text-ink-muted">
            {t('ai.experiment.reviewHint')}
          </p>
          <ul className="space-y-3">
            {picks.map((pick, i) => (
              <li key={i} className="rounded-lg border border-hairline bg-surface-2 p-3">
                <label className="flex min-h-9 items-center gap-2 text-body-sm text-ink">
                  <input
                    type="checkbox"
                    checked={checked[i] ?? false}
                    onChange={(e) =>
                      setChecked((prev) => prev.map((c, idx) => (idx === i ? e.target.checked : c)))
                    }
                    className="size-4 accent-accent"
                  />
                  {t('ai.experiment.applyPick')}
                </label>
                <textarea
                  value={pick.hypothesis}
                  onChange={(e) => editPick(i, { hypothesis: e.target.value })}
                  rows={2}
                  maxLength={2000}
                  aria-label={t('ai.experiment.itemHypothesis', { n: i + 1 })}
                  className={`${inputClass} mt-2`}
                />
                <textarea
                  value={pick.method}
                  onChange={(e) => editPick(i, { method: e.target.value })}
                  rows={2}
                  maxLength={1000}
                  aria-label={t('ai.experiment.itemMethod', { n: i + 1 })}
                  className={`${inputClass} mt-2`}
                />
                <textarea
                  value={pick.successCriteria}
                  onChange={(e) => editPick(i, { successCriteria: e.target.value })}
                  rows={2}
                  maxLength={2000}
                  aria-label={t('ai.experiment.itemCriteria', { n: i + 1 })}
                  className={`${inputClass} mt-2`}
                />
              </li>
            ))}
          </ul>

          <ErrorLine message={error} />

          <AIReviewActions
            count={checked.filter(Boolean).length}
            total={picks.length}
            onToggleAll={(next) => setChecked(picks.map(() => next))}
            applying={applying}
            regenerating={false}
            applyLabel={t('ai.experiment.applyLabel')}
            onApply={() => void handleApply()}
            onReject={onClose}
            onRegenerate={() => void handleSuggest(false)}
            onBack={() => setStage('config')}
            backLabel={t('ai.experiment.backLabel')}
          />
        </div>
      )}
    </Dialog>
  )
}
