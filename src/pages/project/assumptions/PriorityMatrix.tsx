import { useCallback, useMemo, useRef } from 'react'
import {
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { ASSUMPTION_TYPE_META, QUADRANT_META, STATUS_META } from '@/lib/assumption-meta'
import { groupMatrixPoints, overlappingPointCount, type MatrixPoint } from '@/lib/matrix-points'
import type { Assumption } from '@/schemas/entities'
import { useT } from '@/lib/i18n'

const STATUS_COLOR: Record<Assumption['status'], string> = {
  open: 'var(--color-accent)',
  testing: 'var(--color-accent)',
  validated: 'var(--color-success)',
  invalidated: 'var(--color-danger)',
  archived: 'var(--color-ink-faint)',
}

/** Area grows with the complement (§5.2): r = 4 + 12·√z keeps dots visible at z=0. */
function dotRadius(z: number): number {
  return 4 + 12 * Math.sqrt(Math.min(1, Math.max(0, z)))
}

interface DotProps {
  cx?: number
  cy?: number
  payload?: MatrixPoint
  onSelect?: (id: string) => void
}

function StatusDot({ cx, cy, payload, onSelect }: DotProps) {
  const t = useT()
  if (typeof cx !== 'number' || typeof cy !== 'number' || !payload) return <g />
  const r = dotRadius(payload.z)
  const count = payload.group.length
  const a = payload.assumption
  // 圆点只靠颜色区分状态；读屏用户需要一个说出假设、状态与分数的名称。
  const label = [
    a.statement,
    t(STATUS_META[a.status].labelKey),
    t('matrix.tooltip', {
      type: t(ASSUMPTION_TYPE_META[a.type].labelKey),
      impact: a.impact,
      risk: a.risk,
      confidence: a.confidence === null ? t('assumption.unassessed') : `${Math.round(a.confidence * 100)}%`,
      score: a.priorityScore.toFixed(2),
    }),
    count > 1 ? t('matrix.overlapHint', { count }) : '',
  ]
    .filter(Boolean)
    .join(' ')
  return (
    <g
      className="group cursor-pointer outline-none"
      data-matrix-dot={a.id}
      onClick={() => onSelect?.(a.id)}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        onSelect?.(a.id)
      }}
      role="button"
      tabIndex={0}
      aria-label={label}
    >
      {/* 触屏命中区：可见圆点半径 4–16，补一个透明圆把触摸目标抬到 44px。 */}
      <circle cx={cx} cy={cy} r={Math.max(r, 22)} fill="transparent" pointerEvents="all" />
      <circle
        cx={cx}
        cy={cy}
        r={r}
        fill={STATUS_COLOR[a.status]}
        fillOpacity={0.8}
        stroke="var(--color-canvas)"
        strokeWidth={1}
      />
      {/* SVG 上的 outline 不可靠：用描边圆画出与组件 ring 等价的键盘焦点环。 */}
      <circle
        cx={cx}
        cy={cy}
        r={r + 4}
        fill="none"
        stroke="var(--color-accent-focus)"
        strokeWidth={2}
        className="opacity-0 group-focus-visible:opacity-100"
        pointerEvents="none"
      />
      {count > 1 && (
        <>
          {/* 计数徽标贴在圆点右上角：14 条只画 5 个点时必须让人看出「这里是 3 条」。 */}
          <circle
            cx={cx + r * 0.78}
            cy={cy - r * 0.78}
            r={9}
            fill="var(--color-surface-3)"
            stroke="var(--color-hairline-strong)"
            strokeWidth={1}
          />
          <text
            x={cx + r * 0.78}
            y={cy - r * 0.78}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={10}
            fill="var(--color-ink)"
          >
            {count}
          </text>
        </>
      )}
    </g>
  )
}

interface TooltipItem {
  payload?: MatrixPoint
}

function MatrixTooltip({ active, payload }: { active?: boolean; payload?: TooltipItem[] }) {
  const t = useT()
  const point = active ? payload?.[0]?.payload : undefined
  if (!point) return null
  const a = point.assumption
  const count = point.group.length
  return (
    <div className="max-w-72 rounded-md border border-hairline-strong bg-surface-3 px-3 py-2 text-caption text-ink-secondary shadow-lg">
      <p className="text-ink">{a.statement}</p>
      <p className="mt-1 text-ink-muted">
        {t('matrix.tooltip', {
          type: t(ASSUMPTION_TYPE_META[a.type].labelKey),
          impact: a.impact,
          risk: a.risk,
          confidence: a.confidence === null ? t('assumption.unassessed') : `${Math.round(a.confidence * 100)}%`,
          score: a.priorityScore.toFixed(2),
        })}
      </p>
      {count > 1 && (
        <p className="mt-1 text-ink-faint">{t('matrix.overlapHint', { count })}</p>
      )}
    </div>
  )
}

const AXIS_TICK = { fill: 'var(--color-ink-muted)', fontSize: 12 }

/**
 * Four-quadrant Priority Matrix (§5.2): X = Impact, Y = Risk, split at 3.5;
 * dot area maps the confidence complement. Quadrant corners carry the
 * prioritize-assumptions actions in Chinese.
 */
export function PriorityMatrix({
  items,
  onSelectPoint,
}: {
  items: Assumption[]
  onSelectPoint?: (id: string) => void
}) {
  const t = useT()
  const rootRef = useRef<HTMLDivElement>(null)
  const points = useMemo<MatrixPoint[]>(() => groupMatrixPoints(items), [items])
  const overlapping = useMemo(() => overlappingPointCount(points), [points])

  /**
   * 选中圆点会让上一层重渲染（滚动高亮假设卡片 / 跳到墓地）。recharts
   * 随之重建圆点的 DOM，旧 <g> 被摘下后焦点掉回 <body>——键盘用户再按
   * Enter 就落空了，读屏也回到页首。回调返回后的下一拍若焦点确实丢了，
   * 把它送回同一条假设对应的新圆点。
   */
  const handleSelectPoint = useCallback(
    (id: string) => {
      onSelectPoint?.(id)
      queueMicrotask(() => {
        const active = document.activeElement
        // 调用方自己把焦点放到了别处（或弹层接管了焦点）：不抢回来。
        if (active && active !== document.body) return
        const dot = Array.from(
          rootRef.current?.querySelectorAll<SVGGElement>('[data-matrix-dot]') ?? [],
        ).find((el) => el.dataset.matrixDot === id)
        dot?.focus()
      })
    },
    [onSelectPoint],
  )

  return (
    <div
      ref={rootRef}
      className="relative"
      role="img"
      aria-label={t('matrix.aria', { count: items.length })}
    >
      <ResponsiveContainer width="100%" height={340}>
        <ScatterChart margin={{ top: 24, right: 16, bottom: 8, left: 0 }}>
          <XAxis
            type="number"
            dataKey="x"
            domain={[0.5, 5.5]}
            ticks={[1, 2, 3, 4, 5]}
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={{ stroke: 'var(--color-hairline-strong)' }}
            tickMargin={8}
          />
          <YAxis
            type="number"
            dataKey="y"
            domain={[0.5, 5.5]}
            ticks={[1, 2, 3, 4, 5]}
            width={28}
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={false}
          />
          <ReferenceLine x={3.5} stroke="var(--color-hairline-strong)" strokeDasharray="4 4" />
          <ReferenceLine y={3.5} stroke="var(--color-hairline-strong)" strokeDasharray="4 4" />
          <Tooltip
            content={<MatrixTooltip />}
            cursor={{ stroke: 'var(--color-hairline-tertiary)', strokeDasharray: '4 4' }}
          />
          <Scatter data={points} shape={<StatusDot onSelect={handleSelectPoint} />} isAnimationActive={false} />
        </ScatterChart>
      </ResponsiveContainer>

      <span className="pointer-events-none absolute left-10 top-1 text-caption text-ink-faint">
        {t(QUADRANT_META.reject.labelKey)}
      </span>
      <span className="pointer-events-none absolute right-4 top-1 text-caption text-ink-faint">
        {t(QUADRANT_META.experiment.labelKey)}
      </span>
      {/* 用 top 锚定在图表内（而非依赖图例高度的 bottom）：窄屏图例换行后
          底部象限标签仍留在下半象限，不与轴说明文字重叠。 */}
      <span className="pointer-events-none absolute left-10 top-[250px] text-caption text-ink-faint">
        {t(QUADRANT_META.defer.labelKey)}
      </span>
      <span className="pointer-events-none absolute right-4 top-[250px] text-caption text-ink-faint">
        {t(QUADRANT_META.implement.labelKey)}
      </span>

      <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-caption leading-relaxed text-ink-faint">
        {/* 优先分决定「下一步做什么」，但全产品只有设置里的营销文案提过公式。
            这里直接摊在图上——不用跳页、不用心算。 */}
        <span className="w-full tabular-nums text-ink-muted">{t('matrix.scoreFormula')}</span>
        <span className="w-full">{t('matrix.axisHint')}</span>
        {overlapping > 0 && (
          <span className="w-full">{t('matrix.overlapHint', { count: overlapping })}</span>
        )}
        <span className="flex items-center gap-1">
          <span aria-hidden className="inline-block size-2.5 rounded-full bg-accent" />
          {t('matrix.legendOpen')}
        </span>
        <span className="flex items-center gap-1">
          <span aria-hidden className="inline-block size-2.5 rounded-full bg-success" />
          {t('matrix.legendValidated')}
        </span>
        <span className="flex items-center gap-1">
          <span aria-hidden className="inline-block size-2.5 rounded-full bg-danger" />
          {t('matrix.legendInvalidated')}
        </span>
      </p>
    </div>
  )
}

/** §8.5: the table is the matrix's screen-reader-equivalent view. */
export function MatrixTable({ items }: { items: Assumption[] }) {
  const t = useT()
  if (items.length === 0) {
    return <p className="text-body-sm text-ink-faint">{t('matrix.tableEmpty')}</p>
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-body-sm">
        <caption className="mb-2 text-left text-caption text-ink-muted">{t('matrix.tableCaption')}</caption>
        <thead>
          <tr className="border-b border-hairline text-left text-caption text-ink-muted">
            <th scope="col" className="py-2 pr-3 font-medium">
              {t('matrix.th.statement')}
            </th>
            <th scope="col" className="py-2 pr-3 font-medium">
              {t('matrix.th.type')}
            </th>
            <th scope="col" className="py-2 pr-3 font-medium">
              {t('matrix.th.impact')}
            </th>
            <th scope="col" className="py-2 pr-3 font-medium">
              {t('matrix.th.risk')}
            </th>
            <th scope="col" className="py-2 pr-3 font-medium">
              {t('matrix.th.confidence')}
            </th>
            <th scope="col" className="py-2 pr-3 font-medium">
              {t('matrix.th.score')}
            </th>
            <th scope="col" className="py-2 font-medium">
              {t('matrix.th.status')}
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((a) => (
            <tr key={a.id} className="border-b border-hairline/60 align-top">
              <td className="max-w-72 py-2 pr-3 text-ink">{a.statement}</td>
              <td className="py-2 pr-3">
                <span className={`rounded-full px-2 py-0.5 text-caption ${ASSUMPTION_TYPE_META[a.type].badgeClass}`}>
                  {t(ASSUMPTION_TYPE_META[a.type].labelKey)}
                </span>
              </td>
              <td className="py-2 pr-3 text-ink-secondary">{a.impact}</td>
              <td className="py-2 pr-3 text-ink-secondary">{a.risk}</td>
              <td className="py-2 pr-3 text-ink-secondary">
                {a.confidence === null ? t('assumption.unassessed') : `${Math.round(a.confidence * 100)}%`}
              </td>
              <td className="py-2 pr-3 text-ink">{a.priorityScore.toFixed(2)}</td>
              <td className="py-2">
                <span className={`rounded-full px-2 py-0.5 text-caption ${STATUS_META[a.status].badgeClass}`}>
                  {t(STATUS_META[a.status].labelKey)}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
