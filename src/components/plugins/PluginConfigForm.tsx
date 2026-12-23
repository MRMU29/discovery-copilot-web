import { useState } from 'react'
import { getPluginConfig, setPluginConfig } from '@/services/plugins'
import { useT } from '@/lib/i18n'
import { resolvePluginText } from '@/plugins/text'
import type { PluginConfigField, PluginConfigValues, PluginLocale, PluginRuntimeInfo } from '@/schemas/plugin'
import { Button } from '@/components/ui/Button'
import { inputClass } from '@/components/ui/field'

interface PluginConfigFormProps {
  plugin: PluginRuntimeInfo
  locale: PluginLocale
  disabled?: boolean
  onSaved?: () => void
}

type DraftValues = Record<string, string | boolean>

function initialDraft(plugin: PluginRuntimeInfo, values: PluginConfigValues): DraftValues {
  const draft: DraftValues = {}
  for (const [key, field] of Object.entries(plugin.manifest.configSchema)) {
    const current = values[key] ?? field.default
    if (field.type === 'boolean') draft[key] = current === true
    else draft[key] = current === undefined ? '' : String(current)
  }
  return draft
}

/**
 * Tier A 插件配置表单：按 `manifest.configSchema` 的四类字段（string / number /
 * boolean / enum）渲染，label/description/枚举选项都支持 `$key` 词条；保存时做
 * 基础类型/范围校验并调用 `setPluginConfig`（写 `plugin_prefs.config`，runtime 以新
 * 配置指纹重放 apply）。
 */
export function PluginConfigForm({ plugin, locale, disabled, onSaved }: PluginConfigFormProps) {
  const t = useT()
  const dict = plugin.manifest.contributes.i18n
  const fields = Object.entries(plugin.manifest.configSchema)
  const [draft, setDraft] = useState<DraftValues>(() =>
    initialDraft(plugin, getPluginConfig(plugin.id)),
  )
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  if (fields.length === 0) return null

  function patchField(key: string, value: string | boolean) {
    setDraft((prev) => ({ ...prev, [key]: value }))
    setNotice(null)
    setError(null)
  }

  async function handleSave() {
    const values: PluginConfigValues = {}
    for (const [key, field] of fields) {
      const raw = draft[key]
      if (field.type === 'boolean') {
        values[key] = raw === true
      } else if (field.type === 'number') {
        const parsed = Number(raw)
        if (raw === '' || !Number.isFinite(parsed)) {
          setError(`${key}: 请输入有效数字`)
          return
        }
        if (field.min !== undefined && parsed < field.min) {
          setError(`${key}: 不能小于 ${field.min}`)
          return
        }
        if (field.max !== undefined && parsed > field.max) {
          setError(`${key}: 不能大于 ${field.max}`)
          return
        }
        values[key] = parsed
      } else if (field.type === 'string') {
        const text = String(raw ?? '')
        if (field.maxLength !== undefined && text.length > field.maxLength) {
          setError(`${key}: 不能超过 ${field.maxLength} 个字符`)
          return
        }
        values[key] = text
      } else {
        values[key] = String(raw ?? '')
      }
    }
    setSaving(true)
    setError(null)
    setNotice(null)
    try {
      await setPluginConfig(plugin.id, values)
      setNotice(t('plugins.config.saved'))
      onSaved?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  function fieldLabel(field: PluginConfigField): string {
    return resolvePluginText(plugin.id, field.label, dict, locale)
  }

  return (
    <section
      aria-label={t('plugins.config.title')}
      className="space-y-3 rounded-lg border border-hairline bg-surface-2 p-3"
    >
      {fields.map(([key, field]) => {
        const id = `plugin-config-${plugin.id}-${key}`
        const label = fieldLabel(field)
        const description = field.description
          ? resolvePluginText(plugin.id, field.description, dict, locale)
          : ''
        return (
          <div key={key} className="space-y-1">
            {field.type === 'boolean' ? (
              <label htmlFor={id} className="flex min-h-11 cursor-pointer items-center gap-2 text-body-sm text-ink">
                <input
                  id={id}
                  type="checkbox"
                  checked={draft[key] === true}
                  disabled={disabled || saving}
                  onChange={(event) => patchField(key, event.target.checked)}
                  className="h-4 w-4 accent-[var(--color-accent)]"
                />
                <span>{label}</span>
              </label>
            ) : (
              <>
                <label htmlFor={id} className="block text-caption text-ink-secondary">
                  {label}
                </label>
                {field.type === 'enum' ? (
                  <select
                    id={id}
                    value={String(draft[key] ?? '')}
                    disabled={disabled || saving}
                    onChange={(event) => patchField(key, event.target.value)}
                    className={`${inputClass} min-h-11`}
                  >
                    {field.options.map((option) => (
                      <option key={option.value} value={option.value}>
                        {resolvePluginText(plugin.id, option.label, dict, locale)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id={id}
                    type={field.type === 'number' ? 'number' : 'text'}
                    value={String(draft[key] ?? '')}
                    min={field.type === 'number' ? field.min : undefined}
                    max={field.type === 'number' ? field.max : undefined}
                    maxLength={field.type === 'string' ? field.maxLength : undefined}
                    disabled={disabled || saving}
                    onChange={(event) => patchField(key, event.target.value)}
                    className={`${inputClass} min-h-11`}
                  />
                )}
              </>
            )}
            {description && <p className="text-caption text-ink-faint">{description}</p>}
          </div>
        )
      })}
      {error && (
        <p role="alert" className="text-body-sm text-danger">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-body-sm text-success">
          {notice}
        </p>
      )}
      <div>
        <Button disabled={disabled || saving} onClick={() => void handleSave()}>
          {saving ? t('common.saving') : t('plugins.config.save')}
        </Button>
      </div>
    </section>
  )
}