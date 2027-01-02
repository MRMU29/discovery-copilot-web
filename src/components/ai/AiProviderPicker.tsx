import { useState } from 'react'
import { useT } from '@/lib/i18n'
import { Button } from '@/components/ui/Button'
import type { AiProviderSetup, ProviderKind } from './useAiProviderSetup'
import { inputClass } from '@/components/ui/field'

/**
 * BYOK 路径的 Provider 选择块：下拉 + 会话 Key +（可选）连接测试 +（可选）
 * 内联新建。装配状态全部来自 `useAiProviderSetup()`，调用方只传 setup 与运行态。
 */

const KINDS: ProviderKind[] = ['openai-compatible', 'gemini']

interface AiProviderPickerProps {
  /** 表单 id 前缀，避免同页多个对话框（理论上不会同时挂）撞 id。 */
  idPrefix: string
  setup: AiProviderSetup
  /** 请求进行中：禁用测试与新增入口。 */
  running: boolean
  /** 默认 true；实验对话框不提供测试连接与新增 Provider，传 false 保持原行为。 */
  canManage?: boolean
}

export function AiProviderPicker({ idPrefix, setup, running, canManage = true }: AiProviderPickerProps) {
  const t = useT()
  const [draftLabel, setDraftLabel] = useState('')
  const [draftKind, setDraftKind] = useState<ProviderKind>('openai-compatible')
  const [draftBaseUrl, setDraftBaseUrl] = useState('')
  const [draftModel, setDraftModel] = useState('')

  const canCreate = canManage
  // 不支持就地新建时永远是「选择」形态（即便列表为空），与实验对话框原行为一致。
  const picking = canCreate ? setup.providers.length > 0 && !setup.newProviderOpen : true

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault()
    if (!canCreate) return
    const created = await setup.addProvider({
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
      <form onSubmit={(event) => { void handleCreate(event) }} className="space-y-3 rounded-lg border border-hairline bg-surface-2 p-3">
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
          {setup.providers.length > 0 && (
            <Button variant="ghost" onClick={() => setup.setNewProviderOpen(false)}>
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
          {t('settings.aiProvider.title')}
        </label>
        <select
          id={`${idPrefix}-provider-select`}
          value={setup.selectedId}
          onChange={(e) => setup.select(e.target.value)}
          className={`${inputClass} min-h-11`}
        >
          {setup.providers.map((p) => (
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
          value={setup.apiKey}
          onChange={(e) => setup.updateApiKey(e.target.value)}
          placeholder="sk-…"
          autoComplete="off"
          className={inputClass}
        />
      </div>

      {canManage && (
        <div className="flex items-center gap-3">
          <Button
            variant="secondary"
            onClick={() => void setup.testConnection()}
            disabled={setup.testBusy || running}
          >
            {t('settings.aiProvider.testConnection')}
          </Button>
          {setup.testState === 'ok' && <span className="text-caption text-success">{t('ai.dialog.testOk')}</span>}
          {setup.testState === 'fail' && <span className="text-caption text-danger">{t('ai.dialog.testFail')}</span>}
          <button
            type="button"
            onClick={() => setup.setNewProviderOpen(true)}
            className="ml-auto text-caption text-accent-ink-hover underline-offset-2 hover:underline"
          >
            {t('ai.dialog.addNewProvider')}
          </button>
        </div>
      )}
    </div>
  )
}
