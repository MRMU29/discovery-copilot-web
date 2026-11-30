import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  createProvider as createAiProvider,
  estimateCostUsd,
  estimateMessagesTokens,
  getSessionKey,
} from '@/ai'
import { resolvePricing } from '@/ai/pricing'
import { buildReportPrompt } from '@/ai/prompts/builders'
import { DEFAULT_PROMPT_OPTIONS, type PromptOptions } from '@/ai/prompts/options'
import { AIReviewActions } from '@/components/ai/AIReviewActions'
import { AiProviderPicker } from '@/components/ai/AiProviderPicker'
import { BudgetNotice, ErrorLine, RouteBanner, RunStatus } from '@/components/ai/AiDialogParts'
import { useAiProviderSetup } from '@/components/ai/useAiProviderSetup'
import { useAiRunFlow } from '@/components/ai/useAiRunFlow'
import { PromptOptionsControl } from '@/components/ai/PromptOptionsControl'
import { RelayPanel } from '@/components/relay/RelayPanel'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { resolveAiRoute } from '@/lib/ai-mode'
import { diffLines, mergeSections, splitSections } from '@/lib/diff'
import { renderMarkdown } from '@/lib/markdown'
import type { Report } from '@/schemas/entities'
import { listAssumptionsByProject } from '@/services/assumptions'
import {
  applyReportDraft,
  buildReportContext,
  deriveSections,
  generateReport,
  reportResultSchema,
  type ReportDraft,
} from '@/services/report-ai'
import { listExperimentsByProject } from '@/services/experiments'
import { listOstNodesByProject } from '@/services/ost'
import { useT } from '@/lib/i18n'

type Stage = 'config' | 'relay' | 'preview'
type DraftOrigin = 'byok' | 'relay'

interface AIReportDialogProps {
  projectId: string
  projectName?: string
  /** Present = AI 重写模式：审核后覆盖更新这份报告而不是新建。 */
  targetReport?: Report
  onClose: () => void
  onApplied: (report: Report, mode: 'created' | 'updated') => void
}

const inputClass =
  'mt-1 w-full rounded-btn border border-hairline-strong bg-surface-1 px-3 py-2 text-body text-ink placeholder:text-ink-faint focus:border-accent-focus focus:outline-none'

/**
 * Mounted only while open — every local state starts fresh on mount.
 * Unlike identify/experiment, the model's input is the project's confirmed
 * data (auto-aggregated), so the config stage has no context textarea.
 */
export function AIReportDialog({ projectId, projectName, targetReport, onClose, onApplied }: AIReportDialogProps) {
  const t = useT()
  const dialogTitle = targetReport ? t('ai.report.titleRewrite') : t('ai.report.titleCreate')
  const [stage, setStage] = useState<Stage>('config')
  const [context, setContext] = useState('')
  const [draft, setDraft] = useState<ReportDraft | null>(null)
  // Regeneration produces a candidate instead of overwriting: the user picks.
  const [previousDraft, setPreviousDraft] = useState<ReportDraft | null>(null)
  const [pendingDraft, setPendingDraft] = useState<ReportDraft | null>(null)
  const [promptOptions, setPromptOptions] = useState<PromptOptions>(DEFAULT_PROMPT_OPTIONS)
  const [mergeMode, setMergeMode] = useState(false)
  const [mergePicks, setMergePicks] = useState<boolean[]>([])
  const [origin, setOrigin] = useState<DraftOrigin>('byok')
  const [renderView, setRenderView] = useState<'render' | 'source'>('render')
  const [applying, setApplying] = useState(false)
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

  const stats = useLiveQuery(async () => {
    const [assumptions, experiments, nodes] = await Promise.all([
      listAssumptionsByProject(projectId),
      listExperimentsByProject(projectId),
      listOstNodesByProject(projectId),
    ])
    return { assumptions: assumptions.length, experiments: experiments.length, nodes: nodes.length }
  }, [projectId])

  const selected = provider.selected
  const route = resolveAiRoute(provider.aiMode, provider.providers.length > 0)
  const noData = stats !== undefined && stats.assumptions === 0 && stats.experiments === 0

  /** Aggregated once per dialog session; both BYOK and Relay reuse it. */
  async function ensureContext(): Promise<string | null> {
    if (context) return context
    try {
      const ctx = await buildReportContext(projectId)
      setContext(ctx)
      return ctx
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      return null
    }
  }

  async function handleGenerate(budgetConfirmed = false) {
    if (!selected || !provider.ensureKey()) return
    const ctx = await ensureContext()
    if (!ctx) return
    // Snapshot before the await: regenerating must compare against what the
    // user was looking at, not against the incoming result.
    const previous = draft
    setOrigin('byok')
    // §6.4 请求前预估（输入侧）：报告输出较长，按 maxTokens 4096 计。
    const pricing = resolvePricing(selected.model)
    const bundle = buildReportPrompt({ projectName, context: ctx }, promptOptions)
    const inputTokens = estimateMessagesTokens([
      { content: bundle.instruction },
      { content: bundle.inputBlock },
    ])
    await run({
      estimate: { inputTokens, usd: pricing ? estimateCostUsd(inputTokens, 4096, pricing) : null },
      execute: (signal) =>
        generateReport(createAiProvider(selected, { getApiKey: () => getSessionKey(selected.id) }), {
          projectId,
          projectName,
          context: ctx,
          signal,
          budgetConfirmed,
          promptOptions,
        }),
      onSuccess: (result) => {
        if (previous) {
          setPreviousDraft(previous)
          setPendingDraft(result.data)
          setMergeMode(false)
          setMergePicks([])
        } else {
          setDraft(result.data)
        }
        setRenderView('render')
        setStage('preview')
      },
      // 失败即丢弃半成品：旧草稿仍在 draft 里，合并态不能残留。
      onError: () => {
        setStage('config')
        setPreviousDraft(null)
        setPendingDraft(null)
      },
    })
  }

  async function handleRelayPrompt() {
    setError(null)
    const ctx = await ensureContext()
    if (!ctx) return
    setStage('relay')
  }

  function editDraft(patch: Partial<ReportDraft>) {
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev))
  }

  async function handleApply() {
    if (!draft) return
    setApplying(true)
    setError(null)
    try {
      const report = await applyReportDraft(projectId, draft, targetReport?.id)
      onApplied(report, targetReport ? 'updated' : 'created')
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setApplying(false)
    }
  }

  function handleRegenerate() {
    if (origin === 'relay') {
      // Relay drafts can only be re-run externally — back to the prompt stage.
      void handleRelayPrompt()
      return
    }
    void handleGenerate(false)
  }

  const derivedSections = draft ? deriveSections(draft.content) : []

  // Regeneration compare state (§roadmap 5.2): the new draft waits in
  // `pendingDraft` until the user picks a side.
  const comparing = previousDraft !== null && pendingDraft !== null
  const pendingDiff = useMemo(
    () =>
      previousDraft && pendingDraft
        ? diffLines(previousDraft.content, pendingDraft.content)
        : null,
    [previousDraft, pendingDraft],
  )
  const previousSections = useMemo(
    () => (previousDraft ? splitSections(previousDraft.content) : []),
    [previousDraft],
  )
  const pendingSections = useMemo(
    () => (pendingDraft ? splitSections(pendingDraft.content) : []),
    [pendingDraft],
  )

  function acceptPending() {
    if (!pendingDraft) return
    setDraft(pendingDraft)
    setPreviousDraft(null)
    setPendingDraft(null)
    setMergeMode(false)
  }

  function keepPrevious() {
    setPreviousDraft(null)
    setPendingDraft(null)
    setMergeMode(false)
  }

  function startMerge() {
    setMergePicks(pendingSections.map(() => true))
    setMergeMode(true)
  }

  function applyMerge() {
    if (!previousDraft || !pendingDraft) return
    const merged = mergeSections(previousDraft.content, pendingDraft.content, mergePicks)
    const sections = deriveSections(merged)
    setDraft({
      ...pendingDraft,
      content: merged,
      sections: sections.length > 0 ? sections : pendingDraft.sections,
    })
    setPreviousDraft(null)
    setPendingDraft(null)
    setMergeMode(false)
  }

  return (
    <Dialog
      open
      title={dialogTitle}
      onClose={onClose}
      size={stage === 'relay' ? 'lg' : 'md'}
    >
      {!running && stage === 'config' && (
        <div className="space-y-4">
          <RouteBanner route={route} />

          {targetReport && (
            <div className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-caption text-ink">
              {t('ai.report.overwriteWarning', { title: targetReport.title })}
            </div>
          )}

          <div className="rounded-lg border border-hairline bg-surface-2 p-3 text-caption text-ink-secondary">
            <p className="font-medium text-ink">{t('ai.report.dataIntro')}</p>
            {stats ? (
              <p className="mt-1">
                {t('ai.report.stats', {
                  assumptions: stats.assumptions,
                  experiments: stats.experiments,
                  nodes: stats.nodes,
                })}
              </p>
            ) : (
              <p className="mt-1">{t('ai.report.statsLoading')}</p>
            )}
            <p className="mt-1 text-ink-faint">{t('ai.report.noFabrication')}</p>
          </div>

          <PromptOptionsControl
            value={promptOptions}
            onChange={setPromptOptions}
            disabled={running || provider.testBusy}
          />

          {route === 'byok' && (
            <AiProviderPicker
              idPrefix="report"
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

          <BudgetNotice message={budgetError} onContinue={() => void handleGenerate(true)} />
          <ErrorLine message={error} />

          <div className="flex gap-2">
            {route === 'byok' ? (
              <Button
                onClick={() => void handleGenerate(false)}
                disabled={
                  running || noData || provider.providers.length === 0 || provider.newProviderOpen
                }
              >
                {t('ai.report.start')}
              </Button>
            ) : (
              <Button onClick={() => void handleRelayPrompt()} disabled={noData}>
                {t('ai.dialog.generatePrompt')}
              </Button>
            )}
            <Button variant="ghost" onClick={onClose}>
              {t('common.close')}
            </Button>
          </div>
          {noData && (
            <p className="text-caption text-ink-faint">
              {t('ai.report.noData')}
            </p>
          )}
        </div>
      )}

      {running && <RunStatus label={t('ai.report.running')} estimate={estimate} onCancel={cancel} />}

      {stage === 'relay' && context && (
        <RelayPanel
          key={`${promptOptions.tone}-${promptOptions.detail}`}
          promptText={buildReportPrompt({ projectName, context }, promptOptions).relayText}
          schema={reportResultSchema}
          schemaDescription='{"title":"报告标题","sections":["背景","假设优先级","结论与下一步"],"content":"## 背景\\n……\\n## 结论与下一步\\n……"}（content 为完整 Markdown 正文，2–6 个「## 」节）'
          taskType="generate-report"
          onApply={(data) => {
            setOrigin('relay')
            setDraft(data)
            setPreviousDraft(null)
            setPendingDraft(null)
            setRenderView('render')
            setStage('preview')
          }}
        />
      )}

      {stage === 'preview' && draft && (comparing && previousDraft && pendingDraft ? (
        <div className="space-y-4">
          <p className="text-caption text-ink-muted">{t('ai.report.diff.compareTitle')}</p>
          {pendingDiff && (
            <p className="text-body-sm text-ink-secondary">
              {t('ai.report.diff.summary', {
                added: pendingDiff.lines.filter((line) => line.type === 'added').length,
                removed: pendingDiff.lines.filter((line) => line.type === 'removed').length,
                unchanged: pendingDiff.lines.filter((line) => line.type === 'same').length,
              })}
            </p>
          )}
          {pendingDiff?.truncated && (
            <p className="text-caption text-warning">{t('ai.report.diff.truncated')}</p>
          )}

          {mergeMode ? (
            <div className="space-y-3">
              <p className="text-caption text-ink-muted">{t('ai.report.diff.mergeHint')}</p>
              <p className="text-caption text-ink-faint">{t('ai.report.diff.preambleNote')}</p>
              <ul className="space-y-1">
                {pendingSections.map((section, index) =>
                  index === 0 ? null : (
                    <li key={`${section.heading}-${index}`}>
                      <label className="flex min-h-11 items-center gap-2 rounded-btn border border-hairline px-3 text-body-sm text-ink">
                        <input
                          type="checkbox"
                          checked={mergePicks[index] !== false}
                          onChange={(e) =>
                            setMergePicks((current) => {
                              const next = [...current]
                              next[index] = e.target.checked
                              return next
                            })
                          }
                          className="size-4 accent-accent"
                        />
                        <span className="min-w-0 flex-1">{section.heading}</span>
                        {!previousSections.some((old) => old.heading === section.heading) && (
                          <span className="rounded-full border border-hairline bg-surface-2 px-1.5 text-caption text-ink-faint">
                            {t('ai.report.diff.newSection')}
                          </span>
                        )}
                      </label>
                    </li>
                  ),
                )}
              </ul>
              <div className="flex flex-wrap gap-2">
                <Button onClick={applyMerge}>{t('ai.report.diff.applyMerge')}</Button>
                <Button variant="ghost" onClick={() => setMergeMode(false)}>
                  {t('common.cancel')}
                </Button>
              </div>
            </div>
          ) : (
            <>
              <ol className="max-h-[46dvh] overflow-auto rounded-lg border border-hairline font-mono text-caption">
                {(pendingDiff?.lines ?? []).map((line, index) => (
                  <li
                    key={index}
                    className={
                      line.type === 'added'
                        ? 'flex gap-2 bg-success/5 px-3 text-success'
                        : line.type === 'removed'
                          ? 'flex gap-2 bg-danger/5 px-3 text-danger'
                          : 'flex gap-2 px-3 text-ink-secondary'
                    }
                  >
                    <span aria-hidden className="w-4 shrink-0 select-none">
                      {line.type === 'added' ? '+' : line.type === 'removed' ? '−' : ' '}
                    </span>
                    <span className="whitespace-pre-wrap break-words">{line.text || ' '}</span>
                  </li>
                ))}
              </ol>
              <div className="flex flex-wrap gap-2">
                <Button onClick={acceptPending}>{t('ai.report.diff.keepNew')}</Button>
                <Button variant="secondary" onClick={keepPrevious}>
                  {t('ai.report.diff.keepOld')}
                </Button>
                <Button variant="ghost" onClick={startMerge}>
                  {t('ai.report.diff.mergeBySection')}
                </Button>
              </div>
            </>
          )}

          <ErrorLine message={error} />
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-caption text-ink-muted">
            {t('ai.report.reviewHint')}
          </p>
          <div>
            <label htmlFor="report-draft-title" className="text-caption text-ink-muted">
              {t('ai.report.titleLabel')}
            </label>
            <input
              id="report-draft-title"
              value={draft.title}
              onChange={(e) => editDraft({ title: e.target.value })}
              maxLength={200}
              className={inputClass}
            />
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant={renderView === 'render' ? 'secondary' : 'ghost'}
              onClick={() => setRenderView('render')}
            >
              {t('ai.report.preview')}
            </Button>
            <Button
              variant={renderView === 'source' ? 'secondary' : 'ghost'}
              onClick={() => setRenderView('source')}
            >
              {t('ai.report.editSource')}
            </Button>
          </div>

          {renderView === 'render' ? (
            <div
              aria-label={t('ai.report.previewAria')}
              className="reading-surface reading-prose max-h-[46dvh] overflow-y-auto rounded-lg border border-hairline p-5"
              dangerouslySetInnerHTML={{ __html: renderMarkdown(draft.content) }}
            />
          ) : (
            <textarea
              value={draft.content}
              onChange={(e) => editDraft({ content: e.target.value })}
              rows={12}
              aria-label={t('ai.report.sourceAria')}
              className={`${inputClass} mt-0 font-mono text-body-sm`}
            />
          )}

          {derivedSections.length > 0 && (
            <p className="text-caption text-ink-faint">
              {t('ai.report.markedSections', { sections: derivedSections.join('、') })}
            </p>
          )}

          <ErrorLine message={error} />

          <AIReviewActions
            count={1}
            total={1}
            onToggleAll={() => undefined}
            selectable={false}
            applying={applying}
            regenerating={running}
            applyLabel={t('ai.report.applyLabel')}
            applyText={applying ? t('review.applying') : targetReport ? t('ai.report.applyRewrite') : t('ai.report.applyCreate')}
            onApply={() => void handleApply()}
            onReject={onClose}
            onRegenerate={handleRegenerate}
            onBack={() => setStage('config')}
            backLabel={t('ai.report.backLabel')}
          />
        </div>
      ))}
    </Dialog>
  )
}
