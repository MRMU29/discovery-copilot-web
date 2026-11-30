import { Dialog } from '@/components/ui/Dialog'
import { MOD_KEY } from '@/lib/shortcut'
import { useT } from '@/lib/i18n'

/** 只列真正实现的快捷键；没做的别写进来（v0.2.4 起就欠着这张表）。 */
const ROWS: { keys: string[]; labelKey: string }[] = [
  { keys: [`${MOD_KEY}K`], labelKey: 'shortcuts.palette' },
  { keys: ['↑', '↓'], labelKey: 'shortcuts.navigate' },
  { keys: ['Enter'], labelKey: 'shortcuts.run' },
  { keys: ['Esc'], labelKey: 'shortcuts.close' },
  { keys: ['?'], labelKey: 'shortcuts.help' },
]

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const t = useT()
  return (
    <Dialog open title={t('shortcuts.title')} onClose={onClose}>
      <dl className="space-y-1">
        {ROWS.map((row) => (
          <div
            key={row.labelKey}
            className="flex min-h-11 items-center justify-between gap-4 rounded-btn px-1"
          >
            <dt className="min-w-0 text-body-sm text-ink">{t(row.labelKey)}</dt>
            <dd className="flex shrink-0 gap-1">
              {row.keys.map((key) => (
                <kbd
                  key={key}
                  className="rounded border border-hairline bg-surface-2 px-1.5 py-0.5 font-mono text-caption text-ink-muted"
                >
                  {key}
                </kbd>
              ))}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-caption text-ink-faint">{t('shortcuts.note')}</p>
    </Dialog>
  )
}
