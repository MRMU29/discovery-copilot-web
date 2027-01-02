import { describeError } from '@/lib/errors'
import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import type { Assumption, Experiment, OstNode } from '@/schemas/entities'
import { OST_NODE_TYPES } from '@/schemas/entities'
import { createOstNode, moveOstNode } from '@/services/ost'
import { ostNodeOwner } from '@/services/research'
import { ResearchPane } from '../experiments/ResearchPane'
import { REQUIRED_PARENT } from '@/lib/ost-chain'
import { OST_TYPE_META, NODE_WIDTH, childSlot, descendantIds, freeSlot } from './ost-meta'
import { useT } from '@/lib/i18n'
import { truncate } from '@/lib/text'
import { inputClass, selectInlineClass } from '@/components/ui/field'

/** UI 父类型规则直接复用 `ost-chain.ts` 的唯一权威（outcome 为根）。 */
function parentRuleFor(type: OstNode['type']): OstNode['type'] | null {
  return type === 'outcome' ? null : REQUIRED_PARENT[type]
}

interface OstNodeFormProps {
  projectId: string
  nodes: OstNode[]
  assumptions: Assumption[]
  experiments: Experiment[]
  /** 编辑传入既有节点；创建省略。 */
  initial?: OstNode
  /** 创建时预选的类型（「添加子节点」入口按父类型推断）。 */
  defaultType?: OstNode['type']
  onDone: () => void
  onCancel: () => void
}

/** 创建/编辑 OST 节点。类型在创建时选定；编辑可改标题/父节点/关联/位置。 */
export function OstNodeForm({
  projectId,
  nodes,
  assumptions,
  experiments,
  initial,
  defaultType,
  onDone,
  onCancel,
}: OstNodeFormProps) {
  const t = useT()
  // 空树上第一个节点只能是「目标结果」（其余类型都需要父节点，默认成机会痛点
  // 会让「第一次建树」必然报错一次）。非空树沿用调用方的推断。
  const initialType = initial?.type ?? defaultType ?? (nodes.length === 0 ? 'outcome' : 'opportunity')
  const [type, setType] = useState<OstNode['type']>(initialType)
  // 只有一个合法父节点时直接预选：这一步没有选择余地，让用户再点一次是白费。
  const [parentId, setParentId] = useState(() => {
    if (initial?.parentId) return initial.parentId
    const required = parentRuleFor(initialType)
    if (!required) return ''
    const candidates = nodes.filter((n) => n.type === required)
    return candidates.length === 1 ? candidates[0].id : ''
  })
  const [title, setTitle] = useState(initial?.title ?? '')
  const [importance, setImportance] = useState<number | ''>(initial?.importance ?? '')
  const [satisfaction, setSatisfaction] = useState<number | ''>(initial?.satisfaction ?? '')
  const [linkedAssumptionId, setLinkedAssumptionId] = useState(initial?.linkedAssumptionId ?? '')
  const [linkedExperimentId, setLinkedExperimentId] = useState(initial?.linkedExperimentId ?? '')
  // 预选了父节点，落点就得在父节点下方，否则新节点会飘在画布别处。
  const initialSlot = (() => {
    if (initial) return initial.position
    const required = parentRuleFor(initialType)
    if (required) {
      const candidates = nodes.filter((n) => n.type === required)
      if (candidates.length === 1) return childSlot(nodes, candidates[0])
    }
    return freeSlot(nodes)
  })()
  const [x, setX] = useState(initialSlot.x)
  const [y, setY] = useState(initialSlot.y)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const editing = initial !== undefined
  // 素材面板要读最新的 DB 行：父级传来的 `initial` 是打开对话框那一刻的快照，
  // 加/删素材后不会变；`nodes` 是 live query，写回后立刻带上新的 sources。
  const currentNode = initial ? (nodes.find((n) => n.id === initial.id) ?? initial) : null

  const editingDescendants = editing && initial ? descendantIds(nodes, initial.id) : new Set<string>()
  const requiredType = parentRuleFor(type)
  const legalParents = requiredType
    ? nodes.filter((n) => n.type === requiredType && n.id !== initial?.id && !editingDescendants.has(n.id))
    : []

  function handleTypeChange(next: OstNode['type']) {
    setType(next)
    const required = parentRuleFor(next)
    const current = nodes.find((n) => n.id === parentId)
    setParentId(required && current?.type === required ? parentId : '')
    // 新建时落点跟着类型走：有父节点就排在父节点下方（兄弟错开），
    // 根节点就找第一个空网格——绝不再叠在同一个坐标上。
    if (editing) return
    if (!required) {
      const slot = freeSlot(nodes)
      setX(slot.x)
      setY(slot.y)
      return
    }
    const anchor =
      nodes.find((n) => n.id === parentId && n.type === required) ??
      nodes.find((n) => n.type === required)
    if (anchor) {
      const slot = childSlot(nodes, anchor)
      setX(slot.x)
      setY(slot.y)
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (!title.trim()) {
      setError(t('ost.titleRequired'))
      return
    }
    if (requiredType && !parentId) {
      setError(t('ost.parentRule', { type: t(OST_TYPE_META[type].labelKey), parent: t(OST_TYPE_META[requiredType].labelKey) }))
      return
    }
    setSaving(true)
    setError(null)
    try {
      if (editing && initial) {
        await moveOstNode(initial.id, {
          title: title.trim(),
          parentId: requiredType ? parentId : null,
          position: { x, y },
          linkedAssumptionId: linkedAssumptionId || null,
          linkedExperimentId: linkedExperimentId || null,
          importance: type === 'opportunity' ? importance || null : null,
          satisfaction: type === 'opportunity' ? satisfaction || null : null,
        })
      } else {
        await createOstNode(projectId, {
          type,
          parentId: requiredType ? parentId : null,
          title: title.trim(),
          position: { x, y },
          linkedAssumptionId: linkedAssumptionId || null,
          linkedExperimentId: linkedExperimentId || null,
          importance: type === 'opportunity' ? importance || null : null,
          satisfaction: type === 'opportunity' ? satisfaction || null : null,
        })
      }
      onDone()
    } catch (err) {
      setError(describeError(err, t))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form
      onSubmit={(event) => {
        void handleSubmit(event)
      }}
      className="space-y-4"
    >
      <div>
        <label htmlFor="ost-type" className="text-caption text-ink-muted">
          {t('ost.typeLabel')}{editing ? t('ost.typeLocked') : ''}
        </label>
        <select
          id="ost-type"
          value={type}
          disabled={editing}
          onChange={(e) => handleTypeChange(e.target.value as OstNode['type'])}
          className={`${inputClass} min-h-11`}
        >
          {OST_NODE_TYPES.map((ty) => (
            <option key={ty} value={ty}>
              {t(OST_TYPE_META[ty].labelKey)}
              {ty === 'outcome' ? t('ost.rootSuffix') : ''}
            </option>
          ))}
        </select>
      </div>

      {requiredType && (
        <div>
          <label htmlFor="ost-parent" className="text-caption text-ink-muted">
            {t('ost.parentLabel', { type: t(OST_TYPE_META[requiredType].labelKey) })}
          </label>
          <select
            id="ost-parent"
            value={parentId}
            onChange={(e) => {
              const next = e.target.value
              setParentId(next)
              // 换了父节点，落点跟着换：不然新节点会留在上一个父节点的子树里。
              const anchor = nodes.find((n) => n.id === next)
              if (!editing && anchor) {
                const slot = childSlot(nodes, anchor)
                setX(slot.x)
                setY(slot.y)
              }
            }}
            className={`${inputClass} min-h-11`}
          >
            <option value="">{legalParents.length === 0 ? t('ost.noParents') : t('common.selectPlaceholder')}</option>
            {legalParents.map((n) => (
              <option key={n.id} value={n.id}>
                {truncate(n.title, 30)}
              </option>
            ))}
          </select>
          {legalParents.length === 0 && (
            <p className="mt-1 text-caption text-warning">{t('ost.createParentHint', { type: t(OST_TYPE_META[requiredType].labelKey) })}</p>
          )}
        </div>
      )}

      <div>
        <label htmlFor="ost-title" className="text-caption text-ink-muted">
          {t('ost.titleLabel')}
        </label>
        <input
          id="ost-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={200}
          placeholder={t(
            type === 'outcome'
              ? 'ost.titlePlaceholder.outcome'
              : type === 'opportunity'
                ? 'ost.titlePlaceholder.opportunity'
                : type === 'solution'
                  ? 'ost.titlePlaceholder.solution'
                  : 'ost.titlePlaceholder.experiment',
          )}
          className={inputClass}
        />
      </div>

      <div>
        <label htmlFor="ost-assumption" className="text-caption text-ink-muted">
          {t('experiment.linkAssumption')}
        </label>
        <select
          id="ost-assumption"
          value={linkedAssumptionId ?? ''}
          onChange={(e) => setLinkedAssumptionId(e.target.value)}
          className={`${inputClass} min-h-11`}
        >
          <option value="">{t('experiment.linkNone')}</option>
          {assumptions.map((a) => (
            <option key={a.id} value={a.id}>
              {truncate(a.statement, 36)}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor="ost-experiment" className="text-caption text-ink-muted">
          {t('experiment.linkExperiment')}
        </label>
        <select
          id="ost-experiment"
          value={linkedExperimentId ?? ''}
          onChange={(e) => setLinkedExperimentId(e.target.value)}
          className={`${inputClass} min-h-11`}
        >
          <option value="">{t('experiment.linkNone')}</option>
          {experiments.map((e) => (
            <option key={e.id} value={e.id}>
              {truncate(e.hypothesis, 36)}
            </option>
          ))}
        </select>
      </div>

      {type === 'opportunity' && (
        <fieldset className="grid gap-3 sm:grid-cols-2">
          <legend className="text-caption text-ink-muted">{t('ost.scoreLegend')}</legend>
          <label className="flex items-center justify-between gap-2 text-caption text-ink-muted">
            {t('ost.importance')}
            <select
              value={importance}
              onChange={(e) => setImportance(e.target.value ? Number(e.target.value) : '')}
              className={selectInlineClass}
            >
              <option value="">{t('ost.scoreUnset')}</option>
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center justify-between gap-2 text-caption text-ink-muted">
            {t('ost.satisfaction')}
            <select
              value={satisfaction}
              onChange={(e) => setSatisfaction(e.target.value ? Number(e.target.value) : '')}
              className={selectInlineClass}
            >
              <option value="">{t('ost.scoreUnset')}</option>
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        </fieldset>
      )}

      <fieldset>
        <legend className="text-caption text-ink-muted">
          {t('ost.positionLabel', { width: NODE_WIDTH * 10 })}
        </legend>
        <div className="mt-1 flex items-center gap-3">
          <label className="flex items-center gap-1 text-caption text-ink-muted">
            X
            <input
              type="number"
              min={0}
              step={10}
              value={x}
              onChange={(e) => setX(Math.max(0, Number(e.target.value)))}
              aria-label={t('ost.xAria')}
              className="w-24 rounded-btn border border-hairline-strong bg-surface-1 px-2 py-1.5 text-caption text-ink focus:border-accent-focus focus:outline-none"
            />
          </label>
          <label className="flex items-center gap-1 text-caption text-ink-muted">
            Y
            <input
              type="number"
              min={0}
              step={10}
              value={y}
              onChange={(e) => setY(Math.max(0, Number(e.target.value)))}
              aria-label={t('ost.yAria')}
              className="w-24 rounded-btn border border-hairline-strong bg-surface-1 px-2 py-1.5 text-caption text-ink focus:border-accent-focus focus:outline-none"
            />
          </label>
        </div>
      </fieldset>

      {/* 证据溯源（v0.3.1）：只有已存在的机会节点能挂素材，表单先保存节点再谈出处。
          面板放在表单内，所以显式拦住输入框回车——否则在「添加资料」里按回车
          会顺手把整个节点表单提交掉。 */}
      {editing && currentNode?.type === 'opportunity' && (
        <section
          aria-label={t('research.count', { count: currentNode.sources.length })}
          className="border-t border-hairline pt-4"
          onKeyDown={(event) => {
            if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.preventDefault()
          }}
        >
          <p className="mb-2 text-caption text-ink-muted">
            {t('research.count', { count: currentNode.sources.length })}
          </p>
          <ResearchPane owner={ostNodeOwner(currentNode)} />
        </section>
      )}

      {error && (
        <p role="alert" className="text-body-sm text-danger">
          {error}
        </p>
      )}

      <div className="flex gap-2">
        <Button type="submit" disabled={saving || !title.trim()}>
          {saving ? t('common.saving') : editing ? t('common.saveEdit') : t('ost.createNode')}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  )
}
