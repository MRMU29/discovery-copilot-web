import { describeError } from '@/lib/errors'
import { useEffect, useMemo, useRef, useState } from 'react'
import { DEFAULT_PROMPT_OPTIONS, type PromptOptions } from '@/services/ai-gateway'
import { createProviderForRow } from '@/services/ai-providers'
import { AiProviderPicker } from '@/components/ai/AiProviderPicker'
import { AIReviewActions } from '@/components/ai/AIReviewActions'
import { BudgetNotice, ErrorLine, RouteBanner, RunStatus } from '@/components/ai/AiDialogParts'
import { useAiProviderSetup } from '@/components/ai/useAiProviderSetup'
import { useAiRunFlow } from '@/components/ai/useAiRunFlow'
import { PromptOptionsControl } from '@/components/ai/PromptOptionsControl'
import { PromptTemplatePicker } from '@/components/plugins/PromptTemplatePicker'
import type { PluginPromptTemplate } from '@/schemas/plugin'
import { RelayPanel } from '@/components/relay/RelayPanel'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { resolveAiRoute } from '@/lib/ai-mode'
import { markDuplicates } from '@/lib/source-extract'
import { truncate } from '@/lib/text'
import { ASSUMPTION_TYPE_META, type AssumptionType } from '@/lib/assumption-meta'
import { ASSUMPTION_TYPES, type ResearchSource } from '@/schemas/entities'
import {
  buildExtractSourcePrompt,
  estimateExtractSourceRun,
  extractPromptInput,
  extractSourceCandidates,
  extractSourceResultSchema,
  loadExtractContext,
  type ExtractProjectContext,
  type ExtractSourceResult,
  type ExtractedAssumption,
  type ExtractedOpportunity,
} from '@/services/source-extract'
import {
  applySourceExtraction,
  type ApplySourceExtractionResult,
} from './source-extract-apply'
import { useT } from '@/lib/i18n'
import { inputClass, selectInlineClass } from '@/components/ui/field'

type Stage = 'config' | 'relay' | 'preview'

interface SourceExtractDialogProps {
  projectId: string
  source: ResearchSource
  onClose: () => void
  onApplied: (result: ApplySourceExtractionResult) => void
}

function listsOf(ctx: ExtractProjectContext) {
  return {
    opportunityTitles: ctx.nodes.filter((node) => node.type === 'opportunity').map((node) => node.title),
    assumptionStatements: ctx.assumptions.map((assumption) => assumption.statement),
  }
}

/**
 * 从一条参考资料提炼候选 OST 机会与候选假设（T1b）。
 *
 * 沿用 AI 识别/实验/报告对话框的范式：配置（BYOK / Relay 两条路径共享同一份
 * prompt bundle）→ 审核预览（两组各自勾选、可改字，重复项默认不勾）→ 应用。
 * 只写本任务特有部分，运行状态 / Provider 装配 / 审核动作条全部复用 components/ai。
 *
 * Mounted only while open (ResearchPane renders it conditionally) — state starts
 * fresh each time.
 */
export function SourceExtractDialog({ projectId, source, onClose, onApplied }: SourceExtractDialogProps) {
  const t = useT()
  const [stage, setStage] = useState<Stage>('config')
  const [promptOptions, setPromptOptions] = useState<PromptOptions>(DEFAULT_PROMPT_OPTIONS)
  const [promptTemplate, setPromptTemplate] = useState<PluginPromptTemplate | null>(null)
  const [ctx, setCtx] = useState<ExtractProjectContext | null>(null)
  const ctxRef = useRef<ExtractProjectContext | null>(null)
  const [opps, setOpps] = useState<ExtractedOpportunity[]>([])
  const [oppChecked, setOppChecked] = useState<boolean[]>([])
  const [assumptions, setAssumptions] = useState<ExtractedAssumption[]>([])
  const [assumptionChecked, setAssumptionChecked] = useState<boolean[]>([])
  const [parentId, setParentId] = useState('')
  const [applying, setApplying] = useState(false)
  const { busy: running, error, budgetError, estimate, run, cancel, setError } = useAiRunFlow()
  const provider = useAiProviderSetup({ onError: setError })

  const selected = provider.selected
  const route = resolveAiRoute(provider.aiMode, provider.providers.length > 0)
  const hasExcerpt = source.excerpt.trim().length > 0

  // 进对话框就预取项目上下文（去重参考 + 父 outcome 候选）；失败落到错误栏不阻断配置展示。
  useEffect(() => {
    let alive = true
    loadExtractContext(projectId)
      .then((loaded) => {
        if (!alive) return
        ctxRef.current = loaded
        setCtx(loaded)
      })
      .catch((err) => {
        if (alive) setError(describeError(err))
      })
    return () => {
      alive = false
    }
  }, [projectId, setError])

  function ensureContext(): Promise<ExtractProjectContext> {
    if (ctxRef.current) return Promise.resolve(ctxRef.current)
    return loadExtractContext(projectId).then((loaded) => {
      ctxRef.current = loaded
      setCtx(loaded)
      return loaded
    })
  }

  const outcomes = useMemo(() => (ctx?.nodes ?? []).filter((node) => node.type === 'outcome'), [ctx])
  const existingOpportunityTitles = useMemo(() => (ctx ? listsOf(ctx).opportunityTitles : []), [ctx])
  const existingAssumptionStatements = useMemo(() => (ctx ? listsOf(ctx).assumptionStatements : []), [ctx])
  const opportunitiesDisabled = outcomes.length === 0
  const parentValue = outcomes.some((node) => node.id === parentId) ? parentId : (outcomes[0]?.id ?? '')

  // 重复标记随编辑实时重算；勾选状态只在进入预览时按默认规则初始化一次。
  const oppDuplicates = useMemo(
    () => markDuplicates(opps, (pick) => pick.title, existingOpportunityTitles).map((mark) => mark.duplicate),
    [opps, existingOpportunityTitles],
  )
  const assumptionDuplicates = useMemo(
    () => markDuplicates(assumptions, (pick) => pick.statement, existingAssumptionStatements).map((mark) => mark.duplicate),
    [assumptions, existingAssumptionStatements],
  )

  function promptInputOf(loaded: ExtractProjectContext) {
    const { opportunityTitles, assumptionStatements } = listsOf(loaded)
    return extractPromptInput({
      projectName: loaded.projectName,
      projectDescription: loaded.projectDescription,
      source,
      existingOpportunityTitles: opportunityTitles,
      existingAssumptionStatements: assumptionStatements,
    })
  }

  function enterPreview(data: ExtractSourceResult, loaded: ExtractProjectContext) {
    const { opportunityTitles, assumptionStatements } = listsOf(loaded)
    setOpps(data.opportunities)
    setOppChecked(
      markDuplicates(data.opportunities, (pick) => pick.title, opportunityTitles).map((mark) => mark.defaultChecked),
    )
    setAssumptions(data.assumptions)
    setAssumptionChecked(
      markDuplicates(data.assumptions, (pick) => pick.statement, assumptionStatements).map(
        (mark) => mark.defaultChecked,
      ),
    )
  }

  async function handleExtract(budgetConfirmed = false) {
    if (!selected || !provider.ensureKey()) return
    let loaded: ExtractProjectContext
    try {
      loaded = await ensureContext()
    } catch (err) {
      setError(describeError(err, t))
      return
    }
    const input = promptInputOf(loaded)
    const estimated = estimateExtractSourceRun(
      input,
      promptOptions,
      selected.model,
      promptTemplate ?? undefined,
    )
    await run({
      estimate: estimated,
      execute: (signal) =>
        extractSourceCandidates(createProviderForRow(selected), {
          projectId,
          projectName: input.projectName,
          projectDescription: input.projectDescription,
          source: { title: source.title, url: source.url, excerpt: source.excerpt },
          existingOpportunityTitles: input.existingOpportunityTitles,
          existingAssumptionStatements: input.existingAssumptionStatements,
          signal,
          budgetConfirmed,
          promptOptions,
          promptTemplate: promptTemplate ?? undefined,
        }),
      onSuccess: (result) => {
        enterPreview(result.data, loaded)
        setStage('preview')
      },
    })
  }

  async function handleOpenRelay() {
    try {
      await ensureContext()
      setStage('relay')
    } catch (err) {
      setError(describeError(err, t))
    }
  }

  function handleRelayApply(data: ExtractSourceResult) {
    void (async () => {
      try {
        const loaded = ctxRef.current ?? (await ensureContext())
        enterPreview(data, loaded)
        setStage('preview')
      } catch (err) {
        setError(describeError(err, t))
      }
    })()
  }

  function editOpp(index: number, patch: Partial<ExtractedOpportunity>) {
    setOpps((prev) => prev.map((pick, i) => (i === index ? { ...pick, ...patch } : pick)))
  }

  function editAssumption(index: number, patch: Partial<ExtractedAssumption>) {
    setAssumptions((prev) => prev.map((pick, i) => (i === index ? { ...pick, ...patch } : pick)))
  }

  const selectedOppCount = opportunitiesDisabled ? 0 : oppChecked.filter(Boolean).length
  const selectedAssumptionCount = assumptionChecked.filter(Boolean).length
  const selectedTotal = selectedOppCount + selectedAssumptionCount
  const selectableTotal = (opportunitiesDisabled ? 0 : opps.length) + assumptions.length

  function toggleAll(next: boolean) {
    if (!opportunitiesDisabled) setOppChecked(opps.map(() => next))
    setAssumptionChecked(assumptions.map(() => next))
  }

  async function handleApply() {
    const chosenOpps = (opportunitiesDisabled ? [] : opps.filter((_, i) => oppChecked[i])).map((pick) => ({
      title: pick.title.trim(),
    }))
    const chosenAssumptions = assumptions
      .filter((_, i) => assumptionChecked[i])
      .map((pick) => ({ ...pick, statement: pick.statement.trim() }))
    if (chosenOpps.length === 0 && chosenAssumptions.length === 0) {
      setError(t('ai.extract.pickAtLeastOne'))
      return
    }
    if (chosenOpps.some((pick) => pick.title.length === 0)) {
      setError(t('ai.extract.titleRequired'))
      return
    }
    if (chosenAssumptions.some((pick) => pick.statement.length < 5)) {
      setError(t('ai.extract.statementTooShort'))
      return
    }
    if (chosenOpps.length > 0 && !parentValue) {
      setError(t('ai.extract.parentRequired'))
      return
    }
    setApplying(true)
    setError(null)
    try {
      // 取最新的节点清单再算落点：对话框打开期间画布可能已新增/删除节点。
      const current = await loadExtractContext(projectId)
      const result = await applySourceExtraction({
        projectId,
        source,
        parentId: chosenOpps.length > 0 ? parentValue : null,
        nodes: current.nodes,
        opportunities: chosenOpps,
        assumptions: chosenAssumptions,
      })
      onApplied(result)
      onClose()
    } catch (err) {
      setError(describeError(err, t))
    } finally {
      setApplying(false)
    }
  }

  const relayPromptText =
    stage === 'relay' && ctx ? buildExtractSourcePrompt(promptInputOf(ctx), promptOptions, promptTemplate ?? undefined).relayText : ''

  return (
    <Dialog open title={t('ai.extract.title')} onClose={onClose} size={stage === 'relay' ? 'lg' : 'md'}>
      {!running && stage === 'config' && (
        <div className="space-y-4">
          <RouteBanner route={route} />

          <div className="rounded-lg border border-hairline bg-surface-2 p-3">
            <p className="text-caption text-ink-muted">{t('ai.extract.sourceLabel')}</p>
            <p className="mt-1 text-body-sm text-ink">{source.title}</p>
            {source.url && <p className="mt-0.5 truncate text-caption text-ink-faint">{source.url}</p>}
            <p className="mt-1 max-h-32 overflow-y-auto whitespace-pre-wrap break-words text-caption text-ink-secondary">
              {source.excerpt.trim().slice(0, 800)}
              {source.excerpt.trim().length > 800 ? '…' : ''}
            </p>
            <p className="mt-2 text-caption text-ink-faint">{t('ai.extract.rulesHint')}</p>
          </div>

          <PromptOptionsControl
            value={promptOptions}
            onChange={setPromptOptions}
            disabled={running || provider.testBusy}
          />

          <PromptTemplatePicker
            task="extract-source"
            idPrefix="extract"
            value={promptTemplate}
            onChange={setPromptTemplate}
            disabled={running || provider.testBusy}
          />

          {route === 'byok' && (
            <AiProviderPicker idPrefix="extract" setup={provider} running={running} />
          )}

          <BudgetNotice message={budgetError} onContinue={() => void handleExtract(true)} />
          <ErrorLine message={error} />

          <div className="flex gap-2">
            {route === 'byok' ? (
              <Button
                onClick={() => void handleExtract(false)}
                disabled={
                  running ||
                  !hasExcerpt ||
                  provider.providers.length === 0 ||
                  provider.newProviderOpen
                }
              >
                {t('ai.extract.cta')}
              </Button>
            ) : (
              <Button onClick={() => void handleOpenRelay()} disabled={!hasExcerpt}>
                {t('ai.dialog.generatePrompt')}
              </Button>
            )}
            <Button variant="ghost" onClick={onClose}>
              {t('common.close')}
            </Button>
          </div>
        </div>
      )}

      {running && <RunStatus label={t('ai.extract.running')} estimate={estimate} onCancel={cancel} />}

      {stage === 'relay' && ctx && (
        <RelayPanel
          key={`${promptOptions.tone}-${promptOptions.detail}`}
          promptText={relayPromptText}
          schema={extractSourceResultSchema}
          schemaDescription='{"opportunities":[{"title":"一句话描述未满足的需求或痛点"}],"assumptions":[{"statement":"一句话可证伪假设","type":"value|usability|feasibility|viability|go-to-market|strategy|team|legal","impact":1-5,"risk":1-5}]}，两个数组各最多 5 条'
          taskType="extract-source"
          onBack={() => setStage('config')}
          onApply={handleRelayApply}
        />
      )}

      {stage === 'preview' && (
        <div className="space-y-4">
          <p className="text-caption text-ink-muted">{t('ai.extract.reviewHint')}</p>

          <section aria-label={t('ai.extract.opportunitiesHeading')} className="space-y-2">
            <h3 className="text-body-sm font-medium text-ink">{t('ai.extract.opportunitiesHeading')}</h3>
            {opportunitiesDisabled ? (
              <p className="text-caption text-warning">{t('ai.extract.noOutcome')}</p>
            ) : (
              <div>
                <label htmlFor="ai-extract-parent" className="text-caption text-ink-muted">
                  {t('ai.extract.parentLabel')}
                </label>
                <select
                  id="ai-extract-parent"
                  value={parentValue}
                  onChange={(e) => setParentId(e.target.value)}
                  className={`${inputClass} min-h-11`}
                >
                  {outcomes.map((node) => (
                    <option key={node.id} value={node.id}>
                      {truncate(node.title, 30)}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {opps.length === 0 ? (
              <p className="text-caption text-ink-muted">{t('ai.extract.opportunitiesEmpty')}</p>
            ) : (
              <ul className="space-y-3">
                {opps.map((pick, i) => (
                  <li key={i} className="rounded-lg border border-hairline bg-surface-2 p-3">
                    <label className="flex min-h-11 flex-wrap items-center gap-2 text-body-sm text-ink">
                      <input
                        type="checkbox"
                        checked={oppChecked[i] ?? false}
                        disabled={opportunitiesDisabled}
                        onChange={(e) =>
                          setOppChecked((prev) =>
                            prev.map((checked, idx) => (idx === i ? e.target.checked : checked)),
                          )
                        }
                        className="size-4 accent-accent"
                      />
                      {t('ai.extract.applyOpportunity')}
                      {oppDuplicates[i] && (
                        <span className="rounded-full bg-warning/15 px-2 py-0.5 text-caption text-warning">
                          {t('ai.extract.duplicate')}
                        </span>
                      )}
                    </label>
                    <input
                      value={pick.title}
                      onChange={(e) => editOpp(i, { title: e.target.value })}
                      maxLength={200}
                      aria-label={t('ai.extract.itemTitle', { n: i + 1 })}
                      className={`${inputClass} mt-2`}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-label={t('ai.extract.assumptionsHeading')} className="space-y-2">
            <h3 className="text-body-sm font-medium text-ink">{t('ai.extract.assumptionsHeading')}</h3>
            {assumptions.length === 0 ? (
              <p className="text-caption text-ink-muted">{t('ai.extract.assumptionsEmpty')}</p>
            ) : (
              <ul className="space-y-3">
                {assumptions.map((pick, i) => (
                  <li key={i} className="rounded-lg border border-hairline bg-surface-2 p-3">
                    <label className="flex min-h-11 flex-wrap items-center gap-2 text-body-sm text-ink">
                      <input
                        type="checkbox"
                        checked={assumptionChecked[i] ?? false}
                        onChange={(e) =>
                          setAssumptionChecked((prev) =>
                            prev.map((checked, idx) => (idx === i ? e.target.checked : checked)),
                          )
                        }
                        className="size-4 accent-accent"
                      />
                      {t('ai.extract.applyAssumption')}
                      {assumptionDuplicates[i] && (
                        <span className="rounded-full bg-warning/15 px-2 py-0.5 text-caption text-warning">
                          {t('ai.extract.duplicate')}
                        </span>
                      )}
                    </label>
                    <textarea
                      value={pick.statement}
                      onChange={(e) => editAssumption(i, { statement: e.target.value })}
                      rows={2}
                      maxLength={500}
                      aria-label={t('ai.extract.itemStatement', { n: i + 1 })}
                      className={`${inputClass} mt-2`}
                    />
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-caption">
                      <label className="flex items-center gap-1 text-ink-muted">
                        {t('ai.identify.typeLabel')}
                        <select
                          value={pick.type}
                          onChange={(e) => editAssumption(i, { type: e.target.value as AssumptionType })}
                          aria-label={t('ai.extract.itemType', { n: i + 1 })}
                          className={selectInlineClass}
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
                          value={pick.impact}
                          onChange={(e) => editAssumption(i, { impact: Number(e.target.value) })}
                          aria-label={t('ai.extract.itemImpact', { n: i + 1 })}
                          className={selectInlineClass}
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
                          value={pick.risk}
                          onChange={(e) => editAssumption(i, { risk: Number(e.target.value) })}
                          aria-label={t('ai.extract.itemRisk', { n: i + 1 })}
                          className={selectInlineClass}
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
            )}
          </section>

          <ErrorLine message={error} />

          <AIReviewActions
            count={selectedTotal}
            total={selectableTotal}
            onToggleAll={toggleAll}
            applying={applying}
            regenerating={running}
            applyLabel={t('ai.extract.applyLabel')}
            onApply={() => void handleApply()}
            onReject={onClose}
            onRegenerate={() => {
              if (route === 'byok') void handleExtract(false)
              else setStage('relay')
            }}
            onBack={() => setStage('config')}
            backLabel={t('ai.extract.backLabel')}
          />
        </div>
      )}
    </Dialog>
  )
}
