import { useRef, useState, type DragEvent } from 'react'
import { useT } from '@/lib/i18n'
import { getLocale } from '@/lib/i18n'
import { PLUGIN_MAX_BYTES } from '@/schemas/plugin'
import { resolvePluginText } from '@/plugins/text'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { PluginProblemList } from '@/components/plugins/PluginProblemList'
import { manifestCounts } from '@/components/plugins/manifest-counts'
import { usePlugins } from '@/app/hooks/usePlugins'
import { installPluginPackage, previewPluginPackage, upgradePluginPackage } from '@/services/plugins'

export interface PluginImportDone {
  kind: 'installed' | 'upgraded'
  name: string
  version: string
}

interface PluginImportDialogProps {
  open: boolean
  onClose: () => void
  onDone: (done: PluginImportDone) => void
}

type PreviewResult = Awaited<ReturnType<typeof previewPluginPackage>>

/**
 * 插件导入对话框：文件（仅 .dcplugin，可拖拽）或粘贴 JSON → 校验预览 →
 * 安装 / 升级。校验走服务层（`previewPluginPackage`），失败时不写库。
 */
export function PluginImportDialog({ open, onClose, onDone }: PluginImportDialogProps) {
  const t = useT()
  const snapshot = usePlugins()
  const [mode, setMode] = useState<'file' | 'paste'>('file')
  const [text, setText] = useState('')
  const [fileName, setFileName] = useState<string | null>(null)
  const [preview, setPreview] = useState<PreviewResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [agreeNewCapabilities, setAgreeNewCapabilities] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const locale = getLocale()
  const installed =
    preview?.manifest
      ? snapshot.plugins.find((plugin) => plugin.id === preview.manifest!.id && plugin.tier === 'declarative')
      : undefined
  const previewName = preview?.manifest
    ? resolvePluginText(
        preview.manifest.id,
        preview.manifest.name,
        preview.manifest.contributes.i18n,
        locale,
      )
    : ''
  const newCapabilities =
    installed && preview?.manifest
      ? preview.manifest.capabilities.filter((cap) => !installed.manifest.capabilities.includes(cap))
      : []
  const needsAgreement = Boolean(installed) && newCapabilities.length > 0 && !agreeNewCapabilities

  async function readFile(file: File | null | undefined) {
    if (!file) return
    setError(null)
    setPreview(null)
    setAgreeNewCapabilities(false)
    if (!file.name.toLowerCase().endsWith('.dcplugin')) {
      setError(t('plugins.invalidFileType'))
      return
    }
    if (file.size > PLUGIN_MAX_BYTES) {
      setError(t('plugins.fileTooLarge'))
      return
    }
    try {
      const content = await file.text()
      setText(content)
      setFileName(file.name)
    } catch (err) {
      setError(t('plugins.fileReadError', { message: err instanceof Error ? err.message : String(err) }))
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    void readFile(event.dataTransfer.files?.[0] ?? null)
  }

  async function handlePreview() {
    if (!text.trim()) return
    setBusy(true)
    setError(null)
    setAgreeNewCapabilities(false)
    try {
      setPreview(await previewPluginPackage(text, mode === 'file' ? 'file' : 'paste'))
    } catch (err) {
      setError(t('plugins.operationFailed', { message: err instanceof Error ? err.message : String(err) }))
    } finally {
      setBusy(false)
    }
  }

  async function handleInstall() {
    if (!preview?.ok || !preview.manifest) return
    if (needsAgreement) return
    setBusy(true)
    setError(null)
    try {
      const opts = { sourceFileName: fileName ?? undefined, source: mode === 'file' ? 'file' : 'paste' }
      const result = installed
        ? await upgradePluginPackage(text, opts)
        : await installPluginPackage(text, opts)
      if (!result.ok || !result.manifest) {
        setPreview(result)
        return
      }
      const manifest = result.manifest
      onDone({
        kind: installed ? 'upgraded' : 'installed',
        name: resolvePluginText(manifest.id, manifest.name, manifest.contributes.i18n, locale),
        version: manifest.version,
      })
    } catch (err) {
      setError(t('plugins.operationFailed', { message: err instanceof Error ? err.message : String(err) }))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} title={t('plugins.importTitle')} onClose={onClose} size="lg">
      <div className="space-y-4">
        <div className="flex gap-2" role="tablist" aria-label={t('plugins.importTitle')}>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'file'}
            onClick={() => setMode('file')}
            className={`min-h-11 rounded-btn px-3 text-body-sm ${
              mode === 'file' ? 'bg-accent-soft font-semibold text-accent-ink' : 'text-ink-muted hover:bg-surface-2'
            }`}
          >
            {t('plugins.modeFile')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'paste'}
            onClick={() => setMode('paste')}
            className={`min-h-11 rounded-btn px-3 text-body-sm ${
              mode === 'paste' ? 'bg-accent-soft font-semibold text-accent-ink' : 'text-ink-muted hover:bg-surface-2'
            }`}
          >
            {t('plugins.modePaste')}
          </button>
        </div>

        {mode === 'file' ? (
          <div
            onDragOver={(event) => event.preventDefault()}
            onDrop={handleDrop}
            className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-hairline-strong bg-surface-2 px-4 py-6 text-center"
          >
            <p className="text-body-sm text-ink-secondary">{t('plugins.dropHint')}</p>
            <input
              ref={inputRef}
              type="file"
              accept=".dcplugin,application/json"
              className="sr-only"
              onChange={(event) => {
                void readFile(event.target.files?.[0] ?? null)
                event.target.value = ''
              }}
            />
            <Button variant="secondary" onClick={() => inputRef.current?.click()}>
              {t('plugins.chooseFile')}
            </Button>
            {fileName && <p className="text-caption text-ink-muted">{fileName}</p>}
          </div>
        ) : (
          <label className="block space-y-1.5">
            <span className="text-caption text-ink-secondary">{t('plugins.pasteLabel')}</span>
            <textarea
              value={text}
              onChange={(event) => {
                setText(event.target.value)
                setPreview(null)
              }}
              rows={10}
              spellCheck={false}
              placeholder={t('plugins.pastePlaceholder')}
              className="w-full rounded-lg border border-hairline-strong bg-surface-1 px-3 py-2 font-mono text-caption text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-focus"
            />
          </label>
        )}

        {preview && !preview.ok && preview.problems.length > 0 && (
          <div className="rounded-lg border border-danger/25 bg-tint-orange p-3">
            <PluginProblemList problems={preview.problems} />
          </div>
        )}

        {preview?.manifest && (
          <section
            aria-label={t('plugins.previewHeading', { name: previewName, version: preview.manifest.version })}
            className="space-y-3 rounded-lg border border-hairline bg-surface-2 p-3"
          >
            <div>
              <h3 className="text-subhead text-ink">
                {installed
                  ? t('plugins.previewHeadingUpgrade', {
                      name: previewName,
                      version: preview.manifest.version,
                    })
                  : t('plugins.previewHeading', {
                      name: previewName,
                      version: preview.manifest.version,
                    })}
              </h3>
              <p className="mt-1 font-mono text-[11px] text-ink-faint">
                {preview.manifest.id} · v{preview.manifest.version} · apiVersion {preview.manifest.apiVersion}
              </p>
            </div>
            <p className="text-caption text-ink-secondary">
              {(() => {
                const counts = manifestCounts(preview.manifest)
                return t('plugins.contributionCounts', counts)
              })()}
            </p>
            {installed && (
              <div className="space-y-2 rounded-lg border border-hairline bg-surface-1 p-3">
                <h4 className="text-caption font-semibold text-ink-secondary">{t('plugins.capabilities')}</h4>
                <ul className="space-y-1 text-caption text-ink-secondary">
                  {installed.manifest.capabilities.map((cap) => (
                    <li key={`old-${cap}`}>✓ {t(`plugins.capability.${cap}`)}</li>
                  ))}
                </ul>
                {newCapabilities.length > 0 && (
                  <div className="space-y-2 rounded-md border border-warning/50 bg-tint-orange p-2">
                    <p className="text-caption font-semibold text-ink">{t('plugins.newCapabilities')}</p>
                    <ul className="space-y-1 text-caption text-ink-secondary">
                      {newCapabilities.map((cap) => (
                        <li key={`new-${cap}`}>＋ {t(`plugins.capability.${cap}`)}</li>
                      ))}
                    </ul>
                    <label className="flex min-h-11 cursor-pointer items-start gap-2 text-body-sm text-ink">
                      <input
                        type="checkbox"
                        checked={agreeNewCapabilities}
                        onChange={(event) => setAgreeNewCapabilities(event.target.checked)}
                        className="mt-1 h-4 w-4 accent-[var(--color-accent)]"
                      />
                      <span>{t('plugins.agreeNewCapabilities')}</span>
                    </label>
                  </div>
                )}
              </div>
            )}
            {preview.problems.length > 0 ? (
              <PluginProblemList problems={preview.problems} />
            ) : (
              <p className="text-body-sm text-ink-secondary">{t('plugins.noProblems')}</p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={!preview.ok || busy || needsAgreement}
                onClick={() => void handleInstall()}
              >
                {installed ? t('plugins.upgrade') : t('plugins.install')}
              </Button>
              <Button variant="ghost" disabled={busy} onClick={onClose}>
                {t('common.cancel')}
              </Button>
            </div>
          </section>
        )}

        {error && (
          <p role="alert" className="text-body-sm text-danger">
            {error}
          </p>
        )}

        <div className="flex flex-wrap justify-end gap-2 border-t border-hairline pt-3">
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void handlePreview()} disabled={!text.trim() || busy}>
            {t('plugins.validate')}
          </Button>
        </div>
      </div>
    </Dialog>
  )
}