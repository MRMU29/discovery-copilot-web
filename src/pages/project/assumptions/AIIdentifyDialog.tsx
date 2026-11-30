import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  createProvider as createAiProvider,
  estimateCostUsd,
  estimateMessagesTokens,
  getSessionKey,
} from '@/ai'
import { resolvePricing } from '@/ai/pricing'
import { buildIdentifyPrompt } from '@/ai/prompts/builders'
import { DEFAULT_PROMPT_OPTIONS, type PromptOptions } from '@/ai/prompts/options'
import { AiProviderPicker } from '@/components/ai/AiProviderPicker'
import { AIReviewActions } from '@/components/ai/AIReviewActions'
import { BudgetNotice, ErrorLine, RouteBanner, RunStatus } from '@/components/ai/AiDialogParts'
import { useAiProviderSetup } from '@/components/ai/useAiProviderSetup'
import { useAiRunFlow } from '@/components/ai/useAiRunFlow'
import { PromptOptionsControl } from '@/components/ai/PromptOptionsControl'
import { RelayPanel } from '@/components/relay/RelayPanel'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { FieldHint } from '@/components/onboarding/FieldHint'
import { resolveAiRoute } from '@/lib/ai-mode'
import { analyzeInputQuality } from '@/lib/input-quality'
import { ASSUMPTION_TYPE_META, type AssumptionType } from '@/lib/assumption-meta'
import { ASSUMPTION_TYPES } from '@/schemas/entities'
import {
  applyIdentifiedAssumptions,
  identifyAssumptions,
  identifyResultSchema,
  type IdentifiedAssumption,
} from '@/services/assumption-ai'
import { getOnboarding, markOnboardingDone } from '@/services/onboarding'
import { useT } from '@/lib/i18n'

type Stage = 'config' | 'relay' | 'preview'

interface AIIdentifyDialogProps {
  projectId: string
  projectName?: string
  /** Pre-fills the context textarea. */
  projectDescription?: string
  onClose: () => void
  onApplied: (created: number, skipped: number) => void
}

const inputClass =
  'mt-1 w-full rounded-btn border border-hairline-strong bg-surface-1 px-3 py-2 text-body text-ink placeholder:text-ink-faint focus:border-accent-focus focus:outline-none'

/**
 * Mounted only while open (parent renders {aiOpen && ...}) — every local state
 * starts fresh on mount, so no reset-on-open effect is needed.
 */
export function AIIdentifyDialog({
  projectId,
  projectName,
  projectDescription,
  onClose,
  onApplied,
}: AIIdentifyDialogProps) {
  const t = useT()
  const [stage, setStage] = useState<Stage>('config')
  const [promptOptions, setPromptOptions] = useState<PromptOptions>(DEFAULT_PROMPT_OPTIONS)
  const [context, setContext] = useState(projectDescription ?? '')
  const [applying, setApplying] = useState(false)
  const [picks, setPicks] = useState<IdentifiedAssumption[]>([])
  const [checked, setChecked] = useState<boolean[]>([])
  const {
    busy: running,
    error,
    budgetError,
    estimate,
    run,
    cancel,
    setError,
  } = useAiRunFlow()
  const provider = useAiProviderSetup({ onError: setError })

  const selected = provider.selected
  const route = resolveAiRoute(provider.aiMode, provider.providers.length > 0)
  const quality = analyzeInputQuality(context)
  const onboarding = useLiveQuery(() => getOnboarding(), [])
  const hintsHighlighted = onboarding !== undefined && !onboarding.fieldHints

  async function handleIdentify(budgetConfirmed = false) {
    if (!selected || !provider.ensureKey()) return
    // §6.4 请求前预估（输入侧）：上下文 + 系统指令，按内置参考价折算。
    const pricing = resolvePricing(selected.model)
    const inputTokens = estimateMessagesTokens([
      { content: buildIdentifyPrompt({ projectName, context }, promptOptions).instruction },
      { content: context },
    ])
    await run({
      estimate: { inputTokens, usd: pricing ? estimateCostUsd(inputTokens, 2048, pricing) : null },
      execute: (signal) =>
        identifyAssumptions(createAiProvider(selected, { getApiKey: () => getSessionKey(selected.id) }), {
          projectId,
          projectName,
          context,
          signal,
          budgetConfirmed,
          promptOptions,
        }),
      onSuccess: (result) => {
        setPicks(result.data)
        setChecked(result.data.map(() => true))
        void markOnboardingDone('fieldHints').catch(() => undefined)
        setStage('preview')
      },
    })
  }

  function editPick(index: number, patch: Partial<IdentifiedAssumption>) {
    setPicks((prev) => prev.map((p, i) => (i === index ? { ...p, ...patch } : p)))
  }

  async function handleApply() {
    const chosen = picks.filter((_, i) => checked[i])
    if (chosen.length === 0) {
      setError(t('ai.dialog.pickAtLeastOneAssumption'))
      return
    }
    setApplying(true)
    setError(null)
    try {
      const result = await applyIdentifiedAssumptions(projectId, chosen)
      onApplied(result.created, result.skipped)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setApplying(false)
    }
  }

  const contextReady = context.trim().length >= 10

  return (
    <Dialog
      open
      title={t('ai.identify.title')}
      onClose={onClose}
      size={stage === 'relay' ? 'lg' : 'md'}
    >
      {!running && stage === 'config' && (
        <div className="space-y-4">
          <RouteBanner route={route} />

          <PromptOptionsControl
            value={promptOptions}
            onChange={setPromptOptions}
            disabled={running || provider.testBusy}
          />

          {route === 'byok' && (
            <AiProviderPicker
              idPrefix="identify"
              providerLabel={t('settings.aiProvider.title')}
              providers={provider.providers}
              selectedId={provider.selectedId}
              onSelect={provider.select}
              apiKey={provider.apiKey}
              onApiKeyChange={provider.updateApiKey}
              testState={provider.testState}
              testBusy={provider.testBusy}
              running={running}
              onTest={() => void provider.testConnection()}
              onCreate={provider.addProvider}
              showForm={provider.newProviderOpen}
              onShowFormChange={provider.setNewProviderOpen}
            />
          )}

          <div>
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="ai-context" className="text-caption text-ink-muted">
                {t('ai.identify.contextLabel')}
              </label>
              <FieldHint
                field={t('ai.identify.contextField')}
                highlighted={hintsHighlighted}
                onRead={() => void markOnboardingDone('fieldHints').catch(() => undefined)}
                good={t('ai.identify.contextGood')}
                bad={t('ai.identify.contextBad')}
              />
            </div>
            <textarea
              id="ai-context"
              value={context}
              onChange={(e) => setContext(e.target.value)}
              rows={6}
              placeholder={t('ai.identify.contextPlaceholder')}
              className={inputClass}
            />
          </div>

          {quality.level === 'warn' && (
            <div className="rounded-lg border border-warning/40 bg-warning/10 p-3">
              <p className="text-caption font-medium text-warning">{t('ai.identify.qualityTitle')}</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-caption text-ink-secondary">
                {quality.issues.map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            </div>
          )}

          <BudgetNotice message={budgetError} onContinue={() => void handleIdentify(true)} />
          <ErrorLine message={error} />

          <div className="flex gap-2">
            {route === 'byok' ? (
              <Button
                onClick={() => void handleIdentify(false)}
                disabled={
                  running || !contextReady || provider.providers.length === 0 || provider.newProviderOpen
                }
              >
                {t('ai.identify.start')}
              </Button>
            ) : (
              <Button onClick={() => setStage('relay')} disabled={!contextReady}>
                {t('ai.dialog.generatePrompt')}
              </Button>
            )}
            <Button variant="ghost" onClick={onClose}>
              {t('common.close')}
            </Button>
          </div>
        </div>
      )}

      {running && (
        <RunStatus label={t('ai.identify.running')} estimate={estimate} onCancel={cancel} />
      )}

      {stage === 'relay' && (
        <RelayPanel
          promptText={buildIdentifyPrompt({ projectName, context }, promptOptions).relayText}
          schema={identifyResultSchema}
          schemaDescription='{"assumptions":[{"statement":"一句话可证伪假设","type":"value|usability|feasibility|viability|go-to-market|strategy|team|legal","rationale":"判断错误为何损失重大","suggestedImpact":1-5,"suggestedRisk":1-5}]}，5–12 条'
          taskType="identify-assumptions"
          onApply={(data) => {
            setPicks(data.assumptions)
            setChecked(data.assumptions.map(() => true))
            setStage('preview')
          }}
        />
      )}

      {stage === 'preview' && (
        <div className="space-y-4">
          <p className="text-caption text-ink-muted">
            {t('ai.identify.reviewHint')}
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
                  {t('ai.identify.applyPick')}
                </label>
                <textarea
                  value={pick.statement}
                  onChange={(e) => editPick(i, { statement: e.target.value })}
                  rows={2}
                  maxLength={500}
                  aria-label={t('ai.identify.itemStatement', { n: i + 1 })}
                  className={`${inputClass} mt-2`}
                />
                {pick.rationale && (
                  <p className="mt-2 text-caption text-ink-faint">{t('ai.identify.rationale')}{pick.rationale}</p>
                )}
                <div className="mt-2 flex flex-wrap items-center gap-2 text-caption">
                  <label className="flex items-center gap-1 text-ink-muted">
                    {t('ai.identify.typeLabel')}
                    <select
                      value={pick.type}
                      onChange={(e) => editPick(i, { type: e.target.value as AssumptionType })}
                      aria-label={t('ai.identify.itemType', { n: i + 1 })}
                      className="min-h-9 rounded-btn border border-hairline-strong bg-surface-1 px-2 text-caption text-ink"
                    >
                      {ASSUMPTION_TYPES.map((ty) => (
                        <option key={ty} value={ty}>
                          {t(ASSUMPTION_TYPE_META[ty].labelKey)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex items-center gap-1 text-ink-muted">
                    {t('ai.identify.impactLabel')}
                    <select
                      value={pick.suggestedImpact}
                      onChange={(e) => editPick(i, { suggestedImpact: Number(e.target.value) })}
                      aria-label={t('ai.identify.itemImpact', { n: i + 1 })}
                      className="min-h-9 rounded-btn border border-hairline-strong bg-surface-1 px-2 text-caption text-ink"
                    >
                      {[1, 2, 3, 4, 5].map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex items-center gap-1 text-ink-muted">
                    {t('ai.identify.riskLabel')}
                    <select
                      value={pick.suggestedRisk}
                      onChange={(e) => editPick(i, { suggestedRisk: Number(e.target.value) })}
                      aria-label={t('ai.identify.itemRisk', { n: i + 1 })}
                      className="min-h-9 rounded-btn border border-hairline-strong bg-surface-1 px-2 text-caption text-ink"
                    >
                      {[1, 2, 3, 4, 5].map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </li>
            ))}
          </ul>

          <ErrorLine message={error} />

          <AIReviewActions
            count={checked.filter(Boolean).length}
            total={picks.length}
            onToggleAll={(next) => setChecked(picks.map(() => next))}
            applying={applying}
            regenerating={running}
            applyLabel={t('ai.identify.applyLabel')}
            onApply={() => void handleApply()}
            onReject={onClose}
            onRegenerate={() => void handleIdentify(false)}
            onBack={() => setStage('config')}
            backLabel={t('ai.identify.backLabel')}
          />
        </div>
      )}
    </Dialog>
  )
}
