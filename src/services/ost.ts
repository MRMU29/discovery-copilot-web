import type { z } from 'zod'
import { db } from '@/db/db'
import { assumptionsRepo, experimentsRepo, ostRepo, projectsRepo } from '@/db/repositories'
import { nowIso } from '@/lib/clock'
import { DomainError } from '@/lib/errors'
import { CAPS } from '@/lib/limits'
import { REQUIRED_PARENT, type OstNodeType } from '@/lib/ost-chain'
import { ostNodeSchema, type OstNode } from '@/schemas/entities'
import { readRow, readRows } from './row-codec'

// §5.3 chain rule lives in the pure lib module so the backup validator and the
// offline CLI can use it without dragging the DB layer in. Re-exported here
// because `@/services/ost` is the service-layer authority callers already use.
export { REQUIRED_PARENT, type OstNodeType }

type OstNodeInput = Omit<z.input<typeof ostNodeSchema>, 'id' | 'projectId' | 'createdAt'>
type OstMovePatch = Partial<
  Pick<
    z.input<typeof ostNodeSchema>,
    'parentId' | 'position' | 'title' | 'linkedAssumptionId' | 'linkedExperimentId' | 'importance' | 'satisfaction' | 'sources'
  >
>

async function assertLinkedRefs(
  projectId: string,
  linkedAssumptionId: string | null | undefined,
  linkedExperimentId: string | null | undefined,
): Promise<void> {
  if (linkedAssumptionId) {
    const a = await assumptionsRepo.get(linkedAssumptionId)
    if (!a || a.projectId !== projectId) {
      throw new DomainError('INTEGRITY', `关联假设不存在或不属于本项目: ${linkedAssumptionId}`, {
        key: 'errors.ost.linkedAssumptionInvalid',
        params: { id: linkedAssumptionId },
      })
    }
  }
  if (linkedExperimentId) {
    const e = await experimentsRepo.get(linkedExperimentId)
    if (!e || e.projectId !== projectId) {
      throw new DomainError('INTEGRITY', `关联实验不存在或不属于本项目: ${linkedExperimentId}`, {
        key: 'errors.ost.linkedExperimentInvalid',
        params: { id: linkedExperimentId },
      })
    }
  }
}

async function assertParentRule(
  projectId: string,
  type: OstNodeType,
  parentId: string | null,
): Promise<void> {
  if (type === 'outcome') {
    if (parentId != null) {
      throw new DomainError('PARENT_RULE', 'outcome 是根节点，不能有父节点', {
        key: 'errors.ost.outcomeCannotHaveParent',
      })
    }
    return
  }
  if (!parentId) {
    throw new DomainError('PARENT_RULE', `${type} 节点必须有父节点`, {
      key: 'errors.ost.nodeRequiresParent',
      params: { type },
    })
  }
  const parent = await ostRepo.get(parentId)
  if (!parent) {
    throw new DomainError('NOT_FOUND', `父节点不存在: ${parentId}`, {
      key: 'errors.ost.parentNotFound',
      params: { id: parentId },
    })
  }
  if (parent.projectId !== projectId) {
    throw new DomainError('INTEGRITY', 'OST 节点必须与父节点同项目', {
      key: 'errors.ost.parentCrossProject',
    })
  }
  if (parent.type !== REQUIRED_PARENT[type]) {
    throw new DomainError('PARENT_RULE', `${type} 的父节点必须是 ${REQUIRED_PARENT[type]}`, {
      key: 'errors.ost.parentWrongType',
      params: { type, parentType: REQUIRED_PARENT[type] },
    })
  }
}

export async function createOstNode(projectId: string, input: OstNodeInput): Promise<OstNode> {
  return db.transaction(
    'rw',
    [db.projects, db.assumptions, db.experiments, db.ost_nodes],
    async () => {
      const project = await projectsRepo.get(projectId)
      if (!project || project.deletedAt) {
        throw new DomainError('NOT_FOUND', `项目不存在或已在回收站: ${projectId}`, {
          key: 'errors.project.notFoundOrTrashed',
          params: { id: projectId },
        })
      }
      const count = await ostRepo.countByProject(projectId)
      if (count >= CAPS.ostNodes) {
        throw new DomainError('CAPACITY_LIMIT', `单项目 OST 节点数已达上限 ${CAPS.ostNodes}`, {
          key: 'errors.ost.capacity',
          params: { max: CAPS.ostNodes },
        })
      }
      await assertParentRule(projectId, input.type, input.parentId ?? null)
      await assertLinkedRefs(projectId, input.linkedAssumptionId, input.linkedExperimentId)
      const row = ostNodeSchema.parse({
        ...input,
        id: crypto.randomUUID(),
        projectId,
        createdAt: nowIso(),
      })
      await ostRepo.put(row)
      return row
    },
  )
}

/** Move/rename/re-link one node — the single write path for existing nodes. */
export async function moveOstNode(id: string, patch: OstMovePatch): Promise<OstNode> {
  // Scope covers every table read inside: assertParentRule/cycle walk read
  // ost_nodes, assertLinkedRefs reads assumptions + experiments (same-project
  // link check). Reading outside the scope makes Dexie throw NotFoundError.
  return db.transaction('rw', [db.ost_nodes, db.assumptions, db.experiments], async () => {
    const raw = await ostRepo.get(id)
    if (!raw) {
      throw new DomainError('NOT_FOUND', `OST 节点不存在: ${id}`, {
        key: 'errors.ost.nodeNotFound',
        params: { id },
      })
    }
    const current = readRow(ostNodeSchema, 'errors.rowCodec.corruptRow.ostNode', raw)
    if (patch.parentId !== undefined && patch.parentId !== current.parentId) {
      await assertParentRule(current.projectId, current.type, patch.parentId)
      // Cycle guard: walk the candidate ancestor chain; reaching self would close a loop.
      let cursor = patch.parentId
      while (cursor != null) {
        if (cursor === id) {
          throw new DomainError('CYCLE', '不能把节点移动到它自己的子孙节点下', {
            key: 'errors.ost.cycleMove',
          })
        }
        const ancestor = await ostRepo.get(cursor)
        if (!ancestor) {
          throw new DomainError('NOT_FOUND', `父节点不存在: ${cursor}`, {
            key: 'errors.ost.parentNotFound',
            params: { id: cursor },
          })
        }
        cursor = ancestor.parentId
      }
    }
    if (
      patch.linkedAssumptionId !== undefined ||
      patch.linkedExperimentId !== undefined
    ) {
      await assertLinkedRefs(current.projectId, patch.linkedAssumptionId, patch.linkedExperimentId)
    }
    const row = ostNodeSchema.parse({ ...current, ...patch })
    await ostRepo.put(row)
    return row
  })
}

/** Subtree cascade delete (children reparenting is a command-7 UI concern). */
export async function deleteOstNode(id: string): Promise<number> {
  return db.transaction('rw', [db.ost_nodes], async () => {
    const root = await ostRepo.get(id)
    if (!root) {
      throw new DomainError('NOT_FOUND', `OST 节点不存在: ${id}`, {
        key: 'errors.ost.nodeNotFound',
        params: { id },
      })
    }
    const doomed: string[] = [id]
    const queue: OstNode[] = [readRow(ostNodeSchema, 'errors.rowCodec.corruptRow.ostNode', root)]
    while (queue.length > 0) {
      const node = queue.pop()!
      const children = await ostRepo.childrenOf(node.projectId, node.id)
      for (const child of children) {
        doomed.push(child.id)
        queue.push(child)
      }
    }
    await ostRepo.delete(doomed)
    return doomed.length
  })
}

export async function getOstNode(id: string): Promise<OstNode> {
  const raw = await ostRepo.get(id)
  if (!raw) {
    throw new DomainError('NOT_FOUND', `OST 节点不存在: ${id}`, {
      key: 'errors.ost.nodeNotFound',
      params: { id },
    })
  }
  return readRow(ostNodeSchema, 'errors.rowCodec.corruptRow.ostNode', raw)
}

export async function listOstNodesByProject(projectId: string): Promise<OstNode[]> {
  const rows = await ostRepo.byProject(projectId)
  return readRows(ostNodeSchema, 'errors.rowCodec.corruptRow.ostNode', rows)
}
