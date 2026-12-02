import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { useT } from '@/lib/i18n'
import { createDecision } from '@/services/decisions'
import { updateAssumption } from '@/services/assumptions'
import type { Assumption, Experiment } from '@/schemas/entities'

/**
 * 实验结论为「推翻」之后的决策分叉（v0.2.8）。
 *
 * 杀掉一个假设本身是正向动作，但原来只有两个出口：手动去改假设状态，或者什么都不做——
 * 「为什么停」不会留在任何地方。这里把三种常见后续变成一条**决策日志记录**：
 * 修正假设后重试 / 移入已排除 / 接受风险继续。
 *
 * 只追加，不修改既有决策：同一个实验可以记录多次（方向变了本来就该再记一条）。
 * 不新增字段、不改 formatVersion——出口就是 decision + assumption.status。
 */

export type RefutedForkChoice = 'retry' | 'ruleOut' | 'accept'

const CHOICES: { value: RefutedForkChoice; labelKey: string; hintKey: string }[] = [
  { value: 'retry', labelKey: 'experiment.fork.retry', hintKey: 'experiment.fork.retryHint' },
  { value: 'ruleOut', labelKey: 'experiment.fork.ruleOut', hintKey: 'experiment.fork.ruleOutHint' },
  { value: 'accept', labelKey: 'experiment.fork.accept', hintKey: 'experiment.fork.acceptHint' },
]

/** 三种出口各自写进决策日志的句子。 */
const STATEMENT_KEY: Record<RefutedForkChoice, string> = {
  retry: 'experiment.fork.statementRetry',
  ruleOut: 'experiment.fork.statementRuleOut',
  accept: 'experiment.fork.statementAccept',
}

export function RefutedForkDialog({
  open,
  experiment,
  assumption,
  onClose,
  onDone,
}: {
  open: boolean
  experiment: Experiment
  /** 关联假设；未关联时以实验假设本身作为决策对象。 */
  assumption: Assumption | null
  onClose: () => void
  onDone: () => void
}) {
  const t = useT()
  const [choice, setChoice] = useState<RefutedForkChoice>('retry')
  const [rationale, setRationale] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleConfirm() {
    setSaving(true)
    setError(null)
    try {
      const subject = assumption?.statement ?? experiment.hypothesis
      await createDecision(experiment.projectId, {
        // 决策 statement 上限 200 字，长假设截断后仍保留指代。
        statement: t(STATEMENT_KEY[choice], { subject: subject.slice(0, 120) }),
        rationale: rationale.trim(),
        linkedAssumptionIds: assumption ? [assumption.id] : [],
        linkedExperimentIds: [experiment.id],
      })
      if (assumption && choice === 'ruleOut') {
        await updateAssumption(assumption.id, { status: 'invalidated' }, { changedBy: 'user' })
      }
      if (assumption && choice === 'retry') {
        // 「修正后重试」= 这条假设重新进入验证中，而不是留在「待验证」里假装没跑过。
        await updateAssumption(assumption.id, { status: 'testing' }, { changedBy: 'user' })
      }
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} title={t('experiment.fork.title')} onClose={onClose}>
      <p className="text-body-sm text-ink-secondary">{t('experiment.fork.desc')}</p>

      <fieldset className="mt-4 space-y-2">
        <legend className="sr-only">{t('experiment.fork.title')}</legend>
        {CHOICES.map((item) => (
          <label
            key={item.value}
            className={`flex cursor-pointer gap-3 rounded-lg border px-3 py-2.5 transition-colors ${
              choice === item.value
                ? 'border-accent-ink bg-accent-soft'
                : 'border-hairline hover:border-hairline-strong'
            }`}
          >
            <input
              type="radio"
              name="refuted-fork"
              value={item.value}
              checked={choice === item.value}
              onChange={() => setChoice(item.value)}
              className="mt-1 size-4 shrink-0 accent-accent"
            />
            <span className="min-w-0">
              <span className="block text-body-sm text-ink">{t(item.labelKey)}</span>
              <span className="mt-0.5 block text-caption text-ink-muted">{t(item.hintKey)}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <label className="mt-4 block text-caption text-ink-muted">
        {t('experiment.fork.rationale')}
        <textarea
          value={rationale}
          onChange={(e) => setRationale(e.target.value)}
          rows={2}
          maxLength={500}
          className="mt-1 w-full rounded-btn border border-hairline-strong bg-surface-1 px-3 py-2 text-body text-ink placeholder:text-ink-faint focus:border-accent-focus focus:outline-none"
        />
      </label>

      {error && (
        <p role="alert" className="mt-2 text-body-sm text-danger">
          {error}
        </p>
      )}

      <div className="mt-5 flex flex-wrap gap-2">
        <Button onClick={() => void handleConfirm()} disabled={saving}>
          {saving ? t('common.saving') : t('experiment.fork.confirm')}
        </Button>
        <Button variant="ghost" onClick={onClose} disabled={saving}>
          {t('common.cancel')}
        </Button>
      </div>
    </Dialog>
  )
}
