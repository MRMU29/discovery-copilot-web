import { useState } from 'react'
import { usePlugins } from '@/app/hooks/usePlugins'
import { EmptyState, PageSkeleton } from '@/components/common/states'
import { PluginCard } from '@/components/plugins/PluginCard'
import { PluginImportDialog, type PluginImportDone } from '@/components/plugins/PluginImportDialog'
import { PluginProblemList } from '@/components/plugins/PluginProblemList'
import { Button } from '@/components/ui/Button'
import { confirmAction } from '@/components/ui/confirm'
import { getLocale, useT } from '@/lib/i18n'
import { resolvePluginText } from '@/plugins/text'
import type { PluginRuntimeInfo } from '@/schemas/plugin'
import { exportPluginPackage, setPluginEnabled, uninstallPlugin } from '@/services/plugins'

/** 设置 → 插件：导入/升级/启停/卸载声明式 `.dcplugin` 插件包。 */
export default function Plugins() {
  const t = useT()
  const snapshot = usePlugins()
  const locale = getLocale()
  const [importOpen, setImportOpen] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  async function handleToggle(plugin: PluginRuntimeInfo, enabled: boolean) {
    setBusyId(plugin.id)
    setError(null)
    setNotice(null)
    try {
      await setPluginEnabled(plugin.id, enabled)
    } catch (err) {
      setError(t('plugins.operationFailed', { message: err instanceof Error ? err.message : String(err) }))
    } finally {
      setBusyId(null)
    }
  }

  async function handleUninstall(plugin: PluginRuntimeInfo) {
    const name = resolvePluginText(plugin.id, plugin.name, plugin.manifest.contributes.i18n, locale)
    const confirmed = await confirmAction({
      title: t('plugins.uninstallTitle'),
      body: t('plugins.uninstallConfirm', { name }),
      confirmLabel: t('plugins.uninstall'),
      tone: 'danger',
    })
    if (!confirmed) return
    setBusyId(plugin.id)
    setError(null)
    setNotice(null)
    try {
      await uninstallPlugin(plugin.id)
      setNotice(t('plugins.uninstalled', { name }))
    } catch (err) {
      setError(t('plugins.operationFailed', { message: err instanceof Error ? err.message : String(err) }))
    } finally {
      setBusyId(null)
    }
  }

  async function handleExport(plugin: PluginRuntimeInfo) {
    const text = exportPluginPackage(plugin.id)
    if (!text) return
    const blob = new Blob([text], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${plugin.id}-${plugin.version}.dcplugin`
    document.body.append(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  }

  function handleDone(done: PluginImportDone) {
    setImportOpen(false)
    setError(null)
    setNotice(
      done.kind === 'upgraded'
        ? t('plugins.upgradeSuccess', { name: done.name, version: done.version })
        : t('plugins.installSuccess', { name: done.name, version: done.version }),
    )
  }

  const sampleHref = `${import.meta.env.BASE_URL}plugins/samples/ux-research-pack.dcplugin`

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-headline text-ink">{t('plugins.title')}</h1>
          <p className="mt-1 max-w-2xl text-body-sm text-ink-muted">{t('plugins.desc')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href={sampleHref}
            download
            className="inline-flex min-h-11 items-center justify-center rounded-btn border border-hairline-strong/70 bg-surface-1 px-4 py-2.5 text-button text-ink transition hover:bg-surface-2"
          >
            {t('plugins.downloadSample')}
          </a>
          <Button onClick={() => setImportOpen(true)}>{t('plugins.import')}</Button>
        </div>
      </header>

      {notice && (
        <p
          role="status"
          className="rounded-lg border border-hairline bg-surface-2 px-3 py-2 text-body-sm text-ink-secondary"
        >
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-lg border border-danger/25 bg-tint-orange px-3 py-2 text-body-sm text-danger">
          {error}
        </p>
      )}

      {snapshot.problems.length > 0 && (
        <section
          role="alert"
          aria-label={t('plugins.runtimeProblemsHeading', { count: snapshot.problems.length })}
          className="rounded-lg border border-danger/25 bg-tint-orange p-3"
        >
          <PluginProblemList
            problems={snapshot.problems}
            heading={t('plugins.runtimeProblemsHeading', { count: snapshot.problems.length })}
          />
        </section>
      )}

      <section aria-label={t('plugins.listHeading')} className="space-y-3">
        <h2 className="text-eyebrow text-ink-muted">{t('plugins.listHeading')}</h2>
        {!snapshot.initialized ? (
          <PageSkeleton />
        ) : snapshot.plugins.length === 0 ? (
          <EmptyState title={t('plugins.empty')} action={<Button onClick={() => setImportOpen(true)}>{t('plugins.import')}</Button>} />
        ) : (
          <div className="space-y-3">
            {snapshot.plugins.map((plugin) => (
              <PluginCard
                key={plugin.id}
                plugin={plugin}
                locale={locale}
                busy={busyId === plugin.id}
                onToggle={(target, enabled) => void handleToggle(target, enabled)}
                onUninstall={(target) => void handleUninstall(target)}
                onExport={(target) => void handleExport(target)}
              />
            ))}
          </div>
        )}
      </section>

      {importOpen && (
        <PluginImportDialog open onClose={() => setImportOpen(false)} onDone={handleDone} />
      )}
    </div>
  )
}