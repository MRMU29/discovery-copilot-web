import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, resetDb } from '@/db/db'
import {
  assumptionSchema,
  experimentSchema,
  type Assumption,
  type Experiment,
} from '@/schemas/entities'
import { loadPortfolioReview } from '@/services/portfolio-review'
import { createProject } from '@/services/projects'
import {
  addResearchSource,
  applyResearchSummary,
  assumptionOwner,
  experimentOwner,
  removeResearchSource,
} from '@/services/research'
import { updateAssumption } from '@/services/assumptions'
import { updateExperiment } from '@/services/experiments'

/**
 * H3 regression: attaching / summarizing / removing a research source is not a
 * validation event. `updatedAt` must stay put so portfolio review does not
 * re-count an old validation inside the current window.
 */

const NOW = new Date('2027-01-01T00:00:00.000Z')
const OLD = '2026-11-01T00:00:00.000Z' // 61 days before NOW → outside the 30-day window

beforeEach(async () => {
  await resetDb()
})

async function seedOldRows() {
  const project = await createProject({ name: '时间窗项目' })
  const assumption: Assumption = await db.assumptions.put(
    assumptionSchema.parse({
      id: 'validated-old',
      projectId: project.id,
      type: 'value',
      statement: '早已验证的假设',
      impact: 4,
      risk: 3,
      confidence: 0.8,
      priorityScore: 12,
      status: 'validated',
      sources: [],
      createdAt: OLD,
      updatedAt: OLD,
    }),
  ).then(() => db.assumptions.get('validated-old') as Promise<Assumption>)
  const experiment: Experiment = await db.experiments
    .put(
      experimentSchema.parse({
        id: 'completed-old',
        projectId: project.id,
        hypothesis: '早已完成的实验',
        method: '访谈',
        status: 'completed',
        outcome: 'supported',
        sources: [],
        createdAt: OLD,
        updatedAt: OLD,
      }),
    )
    .then(() => db.experiments.get('completed-old') as Promise<Experiment>)
  return { project, assumption, experiment }
}

describe('素材变更不刷新 updatedAt（H3）', () => {
  it('assumption：挂/摘要/删素材都保留 updatedAt，阶段复盘不把旧验证算进窗内', async () => {
    const { assumption } = await seedOldRows()

    const added = (await addResearchSource(assumptionOwner(assumption), {
      title: '访谈 01',
      excerpt: '一段访谈原文',
    })) as Assumption
    expect(added.updatedAt).toBe(OLD)
    expect(added.sources).toHaveLength(1)

    const summarized = (await applyResearchSummary(assumptionOwner(added), added.sources[0]!.id, {
      summary: '摘要',
      points: [{ text: '要点', quote: '原文' }],
    })) as Assumption
    expect(summarized.updatedAt).toBe(OLD)

    const removed = (await removeResearchSource(
      assumptionOwner(summarized),
      summarized.sources[0]!.id,
    )) as Assumption
    expect(removed.updatedAt).toBe(OLD)
    expect((await db.assumptions.get(assumption.id))?.updatedAt).toBe(OLD)
    // 只挂素材不产生分数审计事件
    expect(await db.score_events.where('assumptionId').equals(assumption.id).count()).toBe(0)

    const review = await loadPortfolioReview(30, NOW)
    expect(review.totals.assumptionsValidated).toBe(0)
    expect(review.totals.assumptionsInvalidated).toBe(0)
    expect(review.projects).toEqual([])
  })

  it('experiment：挂/删素材都保留 updatedAt，阶段复盘不把旧完成算进窗内', async () => {
    const { experiment } = await seedOldRows()

    const added = (await addResearchSource(experimentOwner(experiment), {
      title: '访谈 02',
      excerpt: '另一段访谈原文',
    })) as Experiment
    expect(added.updatedAt).toBe(OLD)
    expect(added.sources).toHaveLength(1)

    const removed = (await removeResearchSource(
      experimentOwner(added),
      added.sources[0]!.id,
    )) as Experiment
    expect(removed.updatedAt).toBe(OLD)

    const review = await loadPortfolioReview(30, NOW)
    expect(review.totals.experimentsCompleted).toBe(0)
    expect(review.projects).toEqual([])
  })

  it('实质字段变更（statement / hypothesis）仍会刷新 updatedAt', async () => {
    const { assumption, experiment } = await seedOldRows()

    const editedAssumption = await updateAssumption(assumption.id, { statement: '改写后的假设' })
    expect(editedAssumption.updatedAt).not.toBe(OLD)
    expect(Date.parse(editedAssumption.updatedAt)).toBeGreaterThan(Date.parse(OLD))

    const editedExperiment = await updateExperiment(experiment.id, { hypothesis: '改写后的实验' })
    expect(editedExperiment.updatedAt).not.toBe(OLD)
    expect(Date.parse(editedExperiment.updatedAt)).toBeGreaterThan(Date.parse(OLD))
  })

  it('同时改 sources 与实质字段时仍刷新 updatedAt', async () => {
    const { assumption } = await seedOldRows()
    const edited = await updateAssumption(assumption.id, {
      statement: '改写后的假设',
      impact: 5,
    })
    expect(edited.updatedAt).not.toBe(OLD)
  })
})
