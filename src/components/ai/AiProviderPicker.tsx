import { useState } from 'react'
import { useT } from '@/lib/i18n'
import { Button } from '@/components/ui/Button'
import type { ProviderConfigRow } from '@/schemas/entities'
import type { NewProviderDraft, ProviderKind, ProviderTestState } from './useAiProviderSetup'

/**
 * BYOK 路径的 Provider 选择块：下拉 + 会话 Key +（可选）连接测试 +（可选）
 * 内联新建。三个 AI 对话框此前各抄了一份，行为差异只在「有没有测试行」和
 * 「能不能就地新建」，因此这两项做成可选 prop。
 */

const KINDS: ProviderKind[] = ['openai-compatible', 'gemini']

const inputClass =
  'mt-1 w-full rounded-btn border border-hairline-strong bg-surface-1 px-3 py-2 text-body text-ink placeholder:text-ink-faint focus:border-accent-focus focus:outline-none'

interface AiProviderPickerProps {
  /** 表单 id 前缀，避免同页多个对话框（理论上不会同时挂）撞 id。 */
  idPrefix: string
  providerLabel: string
  providers: ProviderConfigRow[]
  selectedId: string
  onSelect: (id: string) => void
  apiKey: string
  onApiKeyChange: (value: string) => void
  testState: ProviderTestState
  testBusy: boolean
  /** 请求进行中：禁用测试与新增入口。 */
  running: boolean
  /** 传了才渲染「测试连接」与「新增 Provider」入口；实验对话框不传。 */
  onTest?: () => void
  /** 传了才允许就地新建 Provider；成功返回 true 才会收起表单。 */
  onCreate?: (draft: NewProviderDraft) => Promise<boolean>
  /** 表单展开状态由调用方持有——主按钮的禁用条件也要看它。 */
  showForm?: boolean
  onShowFormChange?: (open: boolean) => void
}

export function AiProviderPicker({
  idPrefix,
  providerLabel,
  providers,
  selectedId,
  onSelect,
  apiKey,
  onApiKeyChange,
  testState,
  testBusy,
  running,
  onTest,
  onCreate,
  showForm = false,
  onShowFormChange = () => undefined,
}: AiProviderPickerProps) {
  const t = useT()
  const [draftLabel, setDraftLabel] = useState('')
  const [draftKind, setDraftKind] = useState<ProviderKind>('openai-compatible')
  const [draftBaseUrl, setDraftBaseUrl] = useState('')
  const [draftModel, setDraftModel] = useState('')

  const canCreate = onCreate !== undefined
  // 不支持就地新建时永远是「选择」形态（即便列表为空），与实验对话框原行为一致。
  const picking = canCreate ? providers.length > 0 && !showForm : true

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault()
    if (!onCreate) return
    const created = await onCreate({
      label: draftLabel.trim(),
      kind: draftKind,
      baseUrl: draftBaseUrl.trim(),
      model: draftModel.trim(),
    })
    if (!created) return
    setDraftLabel('')
    setDraftBaseUrl('')
    setDraftModel('')
  }

  if (!picking) {
    return (
      <form onSubmit={handleCreate} className="space-y-3 rounded-lg border border-hairline bg-surface-2 p-3">
        <p className="text-caption text-ink-muted">{t('ai.dialog.newProviderNote')}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={`${idPrefix}-np-label`} className="text-caption text-ink-muted">
              {t('settings.aiProvider.fieldLabel')}
            </label>
            <input
              id={`${idPrefix}-np-label`}
              value={draftLabel}
              onChange={(e) => setDraftLabel(e.target.value)}
              placeholder={t('settings.aiProvider.fieldLabelPlaceholder')}
              maxLength={60}
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor={`${idPrefix}-np-kind`} className="text-caption text-ink-muted">
              {t('settings.aiProvider.fieldKind')}
            </label>
            <select
              id={`${idPrefix}-np-kind`}
              value={draftKind}
              onChange={(e) => setDraftKind(e.target.value as ProviderKind)}
              className={`${inputClass} min-h-11`}
            >
              {KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {t(kind === 'openai-compatible' ? 'settings.aiProvider.kindOpenai' : 'settings.aiProvider.kindGemini')}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label htmlFor={`${idPrefix}-np-base-url`} className="text-caption text-ink-muted">
            {t('settings.aiProvider.fieldBaseUrl')}
          </label>
          <input
            id={`${idPrefix}-np-base-url`}
            value={draftBaseUrl}
            onChange={(e) => setDraftBaseUrl(e.target.value)}
            placeholder={t('settings.aiProvider.baseUrlPlaceholder')}
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor={`${idPrefix}-np-model`} className="text-caption text-ink-muted">
            {t('settings.aiProvider.fieldModel')}
          </label>
          <input
            id={`${idPrefix}-np-model`}
            value={draftModel}
            onChange={(e) => setDraftModel(e.target.value)}
            placeholder={t('settings.aiProvider.modelPlaceholder')}
            className={inputClass}
          />
        </div>
        <div className="flex gap-2">
          <Button
            type="submit"
            disabled={!draftLabel.trim() || !draftBaseUrl.trim() || !draftModel.trim()}
          >
            {t('ai.dialog.saveAndUse')}
          </Button>
          {providers.length > 0 && (
            <Button variant="ghost" onClick={() => onShowFormChange(false)}>
              {t('common.cancel')}
            </Button>
          )}
        </div>
      </form>
    )
  }

  return (
    <div className="space-y-4">
      <div>
        <label htmlFor={`${idPrefix}-provider-select`} className="text-caption text-ink-muted">
          {providerLabel}
        </label>
        <select
          id={`${idPrefix}-provider-select`}
          value={selectedId}
          onChange={(e) => onSelect(e.target.value)}
          className={`${inputClass} min-h-11`}
        >
          {providers.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}（{p.model}）
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor={`${idPrefix}-api-key`} className="text-caption text-ink-muted">
          {t('ai.dialog.keyLabel')}
        </label>
        <input
          id={`${idPrefix}-api-key`}
          type="password"
          value={apiKey}
          onChange={(e) => onApiKeyChange(e.target.value)}
          placeholder="sk-…"
          autoComplete="off"
          className={inputClass}
        />
      </div>

      {(onTest || canCreate) && (
        <div className="flex items-center gap-3">
          {onTest && (
            <Button variant="secondary" onClick={onTest} disabled={testBusy || running}>
              {t('settings.aiProvider.testConnection')}
            </Button>
          )}
          {testState === 'ok' && <span className="text-caption text-success">{t('ai.dialog.testOk')}</span>}
          {testState === 'fail' && <span className="text-caption text-danger">{t('ai.dialog.testFail')}</span>}
          {canCreate && (
            <button
              type="button"
              onClick={() => onShowFormChange(true)}
              className="ml-auto text-caption text-accent-ink-hover underline-offset-2 hover:underline"
            >
              {t('ai.dialog.addNewProvider')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
