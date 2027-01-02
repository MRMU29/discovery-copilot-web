import { describeError } from '@/lib/errors'
import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { inputClass } from '@/components/ui/field'
import { useT } from '@/lib/i18n'
import { RESEARCH_SOURCE_MAX, type ResearchSource } from '@/schemas/entities'
import {
  createProviderForRow,
  hasProviderSessionKey,
  resolveDefaultProvider,
} from '@/services/ai-providers'
import {
  addResearchSource,
  applyResearchSummary,
  canAddSource,
  removeResearchSource,
  summarizeResearchSource,
  type ResearchOwner,
} from '@/services/research'
import { confirmAction } from '@/components/ui/confirm'
import { safeExternalUrl } from '@/lib/url'
import { SourceExtractDialog } from './SourceExtractDialog'

/**
 * 参考资料面板（v0.2.8，方案 B；v0.3.1 起 owner 无关）。
 *
 * 不做联网检索：素材是用户自己粘贴的原文，AI 只在给定文本里做摘要，
 * 每条要点必须带一段逐字引用。价值不在「AI 帮我搜」，而在
 * 「我没时间重读，但每条结论都能追到原话」。
 *
 * owner 决定素材挂在哪、写回哪：实验卡、假设卡与 OST 机会节点复用同一个面板。
 */
/** 出处链接：能解析成 http/https 才渲染成可点的链接，否则当纯文本。 */
function SourceUrl({ url }: { url: string }) {
  const href = safeExternalUrl(url)
  if (!href) {
    return <p className="mt-0.5 truncate text-caption text-ink-faint">{url}</p>
  }
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="mt-0.5 block truncate text-caption text-accent-ink hover:text-accent-ink-hover"
    >
      {url}
    </a>
  )
}

export function ResearchPane({ owner }: { owner: ResearchOwner }) {
  const t = useT()
  const [title, setTitle] = useState('')
  const [url, setUrl] = useState('')
  const [excerpt, setExcerpt] = useState('')
  const [adding, setAdding] = useState(false)
  const [saving, setSaving] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [extractSource, setExtractSource] = useState<ResearchSource | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const sources = owner.sources

  async function handleAdd() {
    if (!title.trim()) return
    setSaving(true)
    setError(null)
    try {
      await addResearchSource(owner, { title, url, excerpt })
      setTitle('')
      setUrl('')
      setExcerpt('')
      setAdding(false)
    } catch (err) {
      setError(describeError(err, t))
    } finally {
      setSaving(false)
    }
  }

  async function handleRemove(source: ResearchSource) {
    if (!(await confirmAction({ title: t('confirm.deleteTitle'), body: t('research.removeConfirm'), tone: 'danger' }))) {
      return
    }
    setError(null)
    try {
      await removeResearchSource(owner, source.id)
    } catch (err) {
      setError(describeError(err, t))
    }
  }

  async function handleSummarize(source: ResearchSource) {
    setBusyId(source.id)
    setError(null)
    try {
      const row = await resolveDefaultProvider()
      if (!row) {
        setError(t('research.needProvider'))
        return
      }
      if (!hasProviderSessionKey(row.id)) {
        setError(t('research.needKey'))
        return
      }
      const provider = createProviderForRow(row)
      const result = await summarizeResearchSource(provider, source, { projectId: owner.projectId })
      await applyResearchSummary(owner, source.id, result.data)
    } catch (err) {
      setError(describeError(err, t))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="space-y-3">
      {sources.length === 0 && !adding && (
        <p className="text-caption text-ink-muted">{t('research.empty')}</p>
      )}

      {sources.map((source) => (
        <div key={source.id} className="rounded-lg border border-hairline bg-surface-2/50 px-3 py-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-body-sm text-ink">{source.title}</p>
              {/* 出处是用户输入的，也可能是别人发来的 .dcopilot 里带的：
                  只有解析成 http/https 才当链接，否则原样显示文本。
                  `javascript:` 在应用自身 origin 里执行，等于交出去整库数据。 */}
              {source.url && <SourceUrl url={source.url} />}
            </div>
            <button
              type="button"
              onClick={() => void handleRemove(source)}
              className="min-h-8 shrink-0 rounded-btn px-2 text-caption text-ink-faint hover:bg-danger/10 hover:text-danger"
            >
              {t('common.delete')}
            </button>
          </div>

          {source.summary ? (
            <div className="mt-2 space-y-2 border-t border-hairline pt-2">
              <p className="text-caption text-ink-muted">{source.summary}</p>
              {source.keyPoints.length > 0 && (
                <ul className="space-y-1.5">
                  {source.keyPoints.map((point, index) => (
                    <li key={`${source.id}-${index}`} className="text-caption">
                      <p className="text-ink-secondary">· {point.text}</p>
                      {point.quote && (
                        <p className="mt-0.5 border-l-2 border-accent/30 pl-2 text-ink-faint">「{point.quote}」</p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <Button
                variant="ghost"
                onClick={() => void handleSummarize(source)}
                disabled={busyId !== null}
              >
                {busyId === source.id ? t('research.summarizing') : t('research.resummarize')}
              </Button>
            </div>
          ) : (
            <div className="mt-2 flex items-center gap-2">
              <Button
                variant="secondary"
                onClick={() => void handleSummarize(source)}
                disabled={busyId !== null || source.excerpt.length === 0}
              >
                {busyId === source.id ? t('research.summarizing') : t('research.summarize')}
              </Button>
              {source.excerpt.length === 0 && (
                <span className="text-caption text-ink-faint">{t('research.noExcerpt')}</span>
              )}
            </div>
          )}

          {/* 素材提炼：只依据这段原文提炼候选 OST 机会与假设，审核后再入库。 */}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button
              variant="ghost"
              onClick={() => {
                setNotice(null)
                setExtractSource(source)
              }}
              disabled={source.excerpt.trim().length === 0}
            >
              {t('research.extract')}
            </Button>
            {source.excerpt.trim().length === 0 && (
              <span className="text-caption text-ink-faint">{t('research.extractNoExcerpt')}</span>
            )}
          </div>
        </div>
      ))}

      {adding ? (
        <div className="space-y-2 rounded-lg border border-hairline bg-surface-1 p-3">
          <label className="block text-caption text-ink-muted">
            {t('research.titleLabel')}
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={300}
              className={`${inputClass} mt-1`}
            />
          </label>
          <label className="block text-caption text-ink-muted">
            {t('research.urlLabel')}
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              maxLength={2000}
              className={`${inputClass} mt-1`}
            />
          </label>
          <label className="block text-caption text-ink-muted">
            {t('research.excerptLabel')}
            <textarea
              value={excerpt}
              onChange={(e) => setExcerpt(e.target.value)}
              rows={4}
              maxLength={20000}
              className={`${inputClass} mt-1`}
            />
          </label>
          <div className="flex gap-2">
            <Button onClick={() => void handleAdd()} disabled={saving || !title.trim()}>
              {saving ? t('common.saving') : t('research.save')}
            </Button>
            <Button variant="ghost" onClick={() => setAdding(false)} disabled={saving}>
              {t('common.cancel')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            onClick={() => setAdding(true)}
            disabled={!canAddSource(owner.sources)}
          >
            {t('research.add')}
          </Button>
          {!canAddSource(owner.sources) && (
            <span className="text-caption text-ink-faint">{t('research.limit', { max: RESEARCH_SOURCE_MAX })}</span>
          )}
        </div>
      )}

      {notice && (
        <p role="status" className="text-caption text-success">
          {notice}
        </p>
      )}

      {error && (
        <p role="alert" className="text-caption text-danger">
          {error}
        </p>
      )}

      {extractSource && (
        <SourceExtractDialog
          projectId={owner.projectId}
          source={extractSource}
          onClose={() => setExtractSource(null)}
          onApplied={(result) => {
            setExtractSource(null)
            setNotice(
              t('ai.extract.appliedNotice', {
                opportunities: result.opportunities,
                assumptions: result.assumptions,
              }),
            )
          }}
        />
      )}
    </div>
  )
}
