import { useState } from 'react'
import { useT } from '@/lib/i18n'
import { resolvePluginText } from '@/plugins/text'
import type { PluginRuntimeInfo } from '@/schemas/plugin'
import { Button } from '@/components/ui/Button'
import { PluginConfigForm } from '@/components/plugins/PluginConfigForm'

interface PluginCardProps {
  plugin: PluginRuntimeInfo
  locale: Parameters<typeof resolvePluginText>[3]
  busy: boolean
  onToggle: (plugin: PluginRuntimeInfo, enabled: boolean) => void
  onUninstall: (plugin: PluginRuntimeInfo) => void
  onExport?: (plugin: PluginRuntimeInfo) => void
}

/**
 * 单个插件条目：名称/版本/状态徽章 + 来源与完整性 + 贡献摘要 + 启停/卸载。
 * 文本字段统一经 resolvePluginText 解析 `$key`（缺词典时保留原 key）。
 */
export function PluginCard({ plugin, locale, busy, onToggle, onUninstall, onExport }: PluginCardProps) {
  const t = useT()
  const [configOpen, setConfigOpen] = useState(false)
  const hasConfig = Object.keys(plugin.manifest.configSchema).length > 0
  const dict = plugin.manifest.contributes.i18n
  const name = resolvePluginText(plugin.id, plugin.name, dict, locale)
  const description = resolvePluginText(plugin.id, plugin.description, dict, locale)
  const counts = plugin.contributionCounts
  const summary = t('plugins.contributionCounts', {
    prompts: counts.prompts,
    commands: counts.commands,
    templates: counts.reportTemplates,
    widgets: counts.panelWidgets,
    i18n: counts.i18nKeys,
  })
  const statusLabel =
    plugin.status === 'active'
      ? t('plugins.statusActive')
      : plugin.status === 'disabled'
        ? t('plugins.statusDisabled')
        : t('plugins.statusIncompatible', { version: plugin.manifest.minAppVersion })
  const statusClass =
    plugin.status === 'active'
      ? 'bg-accent-soft text-accent-ink'
      : plugin.status === 'disabled'
        ? 'bg-surface-2 text-ink-muted'
        : 'bg-tint-orange text-danger'

  return (
    <article
      aria-label={name}
      className="space-y-3 rounded-lg border border-hairline bg-surface-1 p-4 shadow-card sm:p-5"
    >
      <header className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-subhead text-ink">{name}</h3>
            <span className="font-mono text-caption text-ink-faint">v{plugin.version}</span>
            <span className="rounded-full bg-surface-2 px-2 py-0.5 text-caption text-ink-muted">
              {plugin.tier === 'builtin' ? t('plugins.tierBuiltin') : t('plugins.tierDeclarative')}
            </span>
          </div>
          <p className="font-mono text-[11px] text-ink-faint">{plugin.id}</p>
        </div>
        <span className={`rounded-full px-2.5 py-1 text-caption font-semibold ${statusClass}`}>
          {statusLabel}
        </span>
      </header>

      {description && <p className="text-body-sm text-ink-secondary">{description}</p>}

      <dl className="grid gap-1 text-caption text-ink-muted sm:grid-cols-2">
        {plugin.author && <div>{t('plugins.authorLine', { author: plugin.author })}</div>}
        {plugin.license && <div>{t('plugins.licenseLine', { license: plugin.license })}</div>}
        {plugin.sourceFileName && <div>{t('plugins.sourceFile', { file: plugin.sourceFileName })}</div>}
        {plugin.integrity !== 'builtin' && (
          <div className="min-w-0 truncate" title={plugin.integrity}>
            {t('plugins.integrityLine', { integrity: plugin.integrity })}
          </div>
        )}
        {plugin.manifest.homepage && (
          <div>
            <a
              href={plugin.manifest.homepage}
              target="_blank"
              rel="noreferrer noopener"
              className="text-accent-ink underline underline-offset-2"
            >
              {t('plugins.homepage')}
            </a>
          </div>
        )}
      </dl>

      {plugin.manifest.capabilities.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-caption text-ink-faint">{t('plugins.capabilities')}</span>
          {plugin.manifest.capabilities.map((capability) => (
            <code
              key={capability}
              className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] text-ink-secondary"
            >
              {capability}
            </code>
          ))}
        </div>
      )}

      <p className="text-caption text-ink-secondary">{summary}</p>

      <footer className="flex flex-wrap items-center gap-2 border-t border-hairline pt-3">
        <Button
          variant="secondary"
          disabled={busy}
          aria-pressed={plugin.enabled}
          onClick={() => onToggle(plugin, !plugin.enabled)}
        >
          {plugin.enabled ? t('plugins.disable') : t('plugins.enable')}
        </Button>
        {plugin.tier === 'builtin' && hasConfig && (
          <Button
            variant="secondary"
            disabled={busy}
            aria-expanded={configOpen}
            onClick={() => setConfigOpen((open) => !open)}
          >
            {t('plugins.config.title')}
          </Button>
        )}
        {plugin.tier === 'declarative' ? (
          <>
            {onExport && (
              <Button variant="secondary" disabled={busy} onClick={() => onExport(plugin)}>
                {t('plugins.export')}
              </Button>
            )}
            <Button variant="dangerQuiet" disabled={busy} onClick={() => onUninstall(plugin)}>
              {t('plugins.uninstall')}
            </Button>
          </>
        ) : (
          <span className="text-caption text-ink-faint">{t('plugins.builtinNote')}</span>
        )}
      </footer>

      {plugin.tier === 'builtin' && hasConfig && configOpen && (
        <PluginConfigForm plugin={plugin} locale={locale} disabled={busy} />
      )}
    </article>
  )
}
