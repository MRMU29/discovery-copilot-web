import { useEffect, useMemo } from 'react'
import { usePlugins } from '@/app/hooks/usePlugins'
import { getLocale, useT } from '@/lib/i18n'
import type { PluginLocale, PluginPromptTemplate, PromptTask } from '@/schemas/plugin'
import { inputClass } from '@/components/ui/field'
import { promptTemplateOptions, promptTemplateRef } from '@/components/plugins/prompt-template-options'

interface PromptTemplatePickerProps {
  task: PromptTask
  idPrefix: string
  value: PluginPromptTemplate | null
  onChange: (template: PluginPromptTemplate | null) => void
  disabled?: boolean
}

/**
 * 提示词模板选择器：选项 =「内置」+ 当前 task 的生效插件模板。
 * 选择只存在对话框组件 state（不写 settings）；模板被停用/卸载时自动回退内置。
 */
export function PromptTemplatePicker({ task, idPrefix, value, onChange, disabled }: PromptTemplatePickerProps) {
  const t = useT()
  const snapshot = usePlugins()
  const locale = getLocale() as PluginLocale
  const options = useMemo(() => promptTemplateOptions(snapshot, task, locale), [snapshot, task, locale])
  const selectedRef = value ? promptTemplateRef(value.pluginId, value.tplId) : ''
  const selected = options.find((option) => option.ref === selectedRef) ?? null

  useEffect(() => {
    if (value && !selected) onChange(null)
  }, [value, selected, onChange])

  if (options.length === 0) return null

  return (
    <div className="space-y-2">
      <label htmlFor={`${idPrefix}-prompt-template`} className="text-caption text-ink-muted">
        {t('plugins.promptTemplate.label')}
      </label>
      <select
        id={`${idPrefix}-prompt-template`}
        value={selected ? selected.ref : ''}
        disabled={disabled}
        onChange={(event) => {
          const next = options.find((option) => option.ref === event.target.value)
          onChange(next ? next.template : null)
        }}
        className={`${inputClass} min-h-11`}
      >
        <option value="">{t('plugins.promptTemplate.builtin')}</option>
        {options.map((option) => (
          <option key={option.ref} value={option.ref}>
            {option.title} · {option.pluginName}
          </option>
        ))}
      </select>
      {selected && (
        <details className="rounded-lg border border-hairline bg-surface-2 px-3 py-2 text-caption">
          <summary className="cursor-pointer text-ink-muted">
            {t('plugins.promptTemplate.details')}
          </summary>
          {selected.description && <p className="mt-1 text-ink-secondary">{selected.description}</p>}
          <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-caption text-ink-secondary">
            {selected.instruction}
          </pre>
        </details>
      )}
    </div>
  )
}
