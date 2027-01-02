// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import '@testing-library/jest-dom/vitest'
import { NextActions } from '@/components/project/NextActions'
import { buildNextActions } from '@/lib/next-actions'
import { translate } from '@/lib/i18n'
import type { Assumption, Experiment } from '@/schemas/entities'

const T0 = '2026-12-01T00:00:00.000Z'

function assumption(over: Partial<Assumption> & { id: string }): Assumption {
  return {
    projectId: 'p1',
    type: 'value',
    statement: `假设 ${over.id}`,
    impact: 3,
    risk: 3,
    confidence: null,
    priorityScore: 9,
    status: 'open',
    sources: [],
    createdAt: T0,
    updatedAt: T0,
    ...over,
  }
}

function experiment(over: Partial<Experiment> & { id: string }): Experiment {
  return {
    projectId: 'p1',
    assumptionId: null,
    hypothesis: '实验',
    method: '方法',
    successCriteria: null,
    status: 'completed',
    result: null,
    outcome: null,
    evidenceType: null,
    evidenceStrength: null,
    ifSupported: null,
    ifRefuted: null,
    sources: [],
    metric: '',
    actualValue: '',
    createdAt: T0,
    updatedAt: T0,
    ...over,
  }
}

function renderActions(actions: ReturnType<typeof buildNextActions>) {
  return render(
    <MemoryRouter>
      <NextActions projectId="p1" actions={actions} />
    </MemoryRouter>,
  )
}

afterEach(cleanup)

describe('NextActions — 证据错配徽标', () => {
  const mismatchLabel = translate('assumption.evidenceMismatch')
  const titleFor = (confidence: number) => translate('assumption.evidenceMismatchTitle', { confidence })

  it('高置信弱证据的那条显示徽标与百分比 title，其他条不显示', () => {
    const low = assumption({ id: 'low', priorityScore: 5, confidence: 0.9 })
    const strong = assumption({ id: 'strong', priorityScore: 20, confidence: 0.9 })
    const actions = buildNextActions({
      assumptions: [low, strong],
      experiments: [
        experiment({ id: 'e1', assumptionId: 'strong', outcome: 'supported', evidenceStrength: 'strong' }),
      ],
      decisions: [],
    })
    renderActions(actions)

    const badges = screen.getAllByText(mismatchLabel)
    expect(badges).toHaveLength(1)
    expect(badges[0]).toHaveAttribute('title', titleFor(90))
    // 两条都照常渲染动作链接：徽标不改变列表内容
    expect(screen.getAllByRole('link')).toHaveLength(2)
  })

  it('没有任何错配时不渲染徽标', () => {
    const actions = buildNextActions({
      assumptions: [assumption({ id: 'a1', confidence: 0.5 })],
      experiments: [],
      decisions: [],
    })
    renderActions(actions)
    expect(screen.queryByText(mismatchLabel)).not.toBeInTheDocument()
  })
})
