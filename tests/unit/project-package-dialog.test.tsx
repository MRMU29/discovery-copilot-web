// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { resetDb } from '@/db/db'
import { translate } from '@/lib/i18n'
import { ProjectPackageDialog } from '@/components/project/ProjectPackageDialog'
import { createAssumption } from '@/services/assumptions'
import { listDecisionsByProject } from '@/services/decisions'
import { createExperiment } from '@/services/experiments'
import { createProject } from '@/services/projects'
import { buildProjectPackage } from '@/services/project-package'

beforeEach(async () => {
  await resetDb()
})

afterEach(() => {
  cleanup()
})

async function seed() {
  const project = await createProject({ name: '回填对话框' })
  const low = await createAssumption(project.id, {
    type: 'value',
    statement: '低优先：愿意分享',
    impact: 2,
    risk: 2,
  })
  const high = await createAssumption(project.id, {
    type: 'value',
    statement: '高优先：愿意为自动对账付费',
    impact: 5,
    risk: 4,
  })
  const experiment = await createExperiment(project.id, {
    hypothesis: '试用后付费转化提升',
    method: '假门测试',
  })
  const review = await buildProjectPackage(project.id, 'review')
  const standard = await buildProjectPackage(project.id, 'standard')
  if (!review.ok || !standard.ok) throw new Error('package build failed')
  return { project, low, high, experiment, reviewHtml: review.html, standardHtml: standard.html }
}

function uploadHtml(html: string, name = 'demo-review.html') {
  const input = screen.getByLabelText('评审包 HTML 文件') as HTMLInputElement
  const file = new File([html], name, { type: 'text/html' })
  return userEvent.upload(input, file)
}

describe('ProjectPackageDialog · 解析评审回填', () => {
  it('识别评审包、预览匹配结果、写入决策日志并锁定已写入条目', async () => {
    const { project, high, experiment, reviewHtml } = await seed()
    render(<ProjectPackageDialog projectId={project.id} open onClose={() => undefined} />)

    await uploadHtml(reviewHtml)
    expect(await screen.findByText(/已识别评审包/)).toHaveTextContent('2 条假设、1 条实验')

    const textarea = screen.getByLabelText('评审者回填的文本')
    fireEvent.change(textarea, {
      target: {
        value: [
          '编号 | 判断 | 依据',
          'A-01 | 不同意 | 样本只有 2 人',
          '| E-01 | 补充 | 先做假门测试 |',
          'A-99 | 同意 | 不存在的编号',
          'A-02 |  | ',
        ].join('\n'),
      },
    })

    // 目标条目从项目当前数据取文本展示；未匹配项给出原因并禁用。
    expect(await screen.findByText(/高优先：愿意为自动对账付费/)).toBeInTheDocument()
    expect(screen.getByText(/实验 · 试用后付费转化提升/)).toBeInTheDocument()
    expect(screen.getByText('评审包中没有编号 A-99')).toBeInTheDocument()

    const a01 = screen.getByRole('checkbox', { name: '选择 A-01 写入决策' }) as HTMLInputElement
    const e01 = screen.getByRole('checkbox', { name: '选择 E-01 写入决策' }) as HTMLInputElement
    const a99 = screen.getByRole('checkbox', { name: '选择 A-99 写入决策' }) as HTMLInputElement
    const a02 = screen.getByRole('checkbox', { name: '选择 A-02 写入决策' }) as HTMLInputElement
    expect(a01).toBeChecked()
    expect(e01).toBeChecked()
    expect(a99).toBeDisabled()
    expect(a99).not.toBeChecked()
    // 模板里原样没动的空行默认不勾
    expect(a02).not.toBeDisabled()
    expect(a02).not.toBeChecked()

    const apply = screen.getByRole('button', { name: '写入决策日志' })
    await userEvent.click(apply)

    expect(await screen.findByText('已写入 2 条决策')).toBeInTheDocument()
    expect(await screen.findByText('已写入 2 条决策')).toHaveAttribute('role', 'status')
    expect(screen.getAllByText('已写入')).toHaveLength(2)
    expect(a01).toBeDisabled()
    expect(e01).toBeDisabled()

    const rows = await listDecisionsByProject(project.id)
    expect(rows).toHaveLength(2)
    const assumptionRow = rows.find((row) => row.statement.includes('A-01'))
    expect(assumptionRow).toMatchObject({
      statement: translate('package.feedbackStatement', { code: 'A-01', judgment: '不同意' }),
      rationale: '样本只有 2 人',
      linkedAssumptionIds: [high.id],
      linkedExperimentIds: [],
    })
    const experimentRow = rows.find((row) => row.statement.includes('E-01'))
    expect(experimentRow).toMatchObject({
      statement: translate('package.feedbackStatement', { code: 'E-01', judgment: '补充' }),
      rationale: '先做假门测试',
      linkedAssumptionIds: [],
      linkedExperimentIds: [experiment.id],
    })

    // 改文本后清空已应用状态与提示
    fireEvent.change(textarea, { target: { value: 'A-01 | 同意 | 新意见' } })
    await waitFor(() => expect(screen.queryByText('已写入')).not.toBeInTheDocument())
    expect(screen.queryByText('已写入 2 条决策')).not.toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: '选择 A-01 写入决策' })).toBeEnabled()
  })

  it('同一组输入应用两次只多一条决策，已存在条目跳过并在界面提示', async () => {
    const { project, reviewHtml } = await seed()
    render(<ProjectPackageDialog projectId={project.id} open onClose={() => undefined} />)
    await uploadHtml(reviewHtml)
    await screen.findByText(/已识别评审包/)
    const textarea = screen.getByLabelText('评审者回填的文本')
    const repeatedValue = ['A-01 | 同意 | 样本可以保留', 'E-01 | 补充 | 加一组对照'].join('\n')

    // 第一次：两条都是新决策
    fireEvent.change(textarea, { target: { value: repeatedValue } })
    await screen.findByRole('checkbox', { name: '选择 A-01 写入决策' })
    await userEvent.click(screen.getByRole('button', { name: '写入决策日志' }))
    expect(await screen.findByText('已写入 2 条决策')).toBeInTheDocument()
    expect(await listDecisionsByProject(project.id)).toHaveLength(2)

    // 改文本再切回同一组输入：清空应用态但不产生新决策
    fireEvent.change(textarea, { target: { value: 'A-02 |  | ' } })
    await waitFor(() => expect(screen.queryByText('已写入 2 条决策')).not.toBeInTheDocument())
    fireEvent.change(textarea, { target: { value: repeatedValue } })
    const retryA = await screen.findByRole('checkbox', { name: '选择 A-01 写入决策' })
    await waitFor(() => expect(retryA).toBeEnabled())
    await userEvent.click(screen.getByRole('button', { name: '写入决策日志' }))
    expect(await screen.findByText('已跳过 2 条已存在决策，未重复写入')).toBeInTheDocument()
    expect(await listDecisionsByProject(project.id)).toHaveLength(2)
    expect(retryA).toBeDisabled()

    // 混合：A-01 已存在跳过，A-02 新写入
    fireEvent.change(textarea, {
      target: { value: ['A-01 | 同意 | 样本可以保留', 'A-02 | 补充 | 新增一条意见'].join('\n') },
    })
    await screen.findAllByRole('checkbox')
    await userEvent.click(screen.getByRole('button', { name: '写入决策日志' }))
    expect(await screen.findByText('已写入 1 条决策，跳过 1 条已存在')).toBeInTheDocument()
    const rows = await listDecisionsByProject(project.id)
    expect(rows).toHaveLength(3)
    expect(rows.filter((row) => row.statement.includes('A-01'))).toHaveLength(1)
    expect(rows.filter((row) => row.statement.includes('A-02'))).toHaveLength(1)
  })

  it('选错文件（非评审包）给出明确错误且不出现匹配结果', async () => {
    const { project, standardHtml } = await seed()
    render(<ProjectPackageDialog projectId={project.id} open onClose={() => undefined} />)
    await uploadHtml(standardHtml, 'demo-package.html')
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('未在该 HTML 中找到评审清单')
    expect(screen.queryByText(/已识别评审包/)).not.toBeInTheDocument()
  })

  it('有回填文本但尚未识别评审包时：条目显示无法匹配，写入按钮禁用', async () => {
    const { project } = await seed()
    render(<ProjectPackageDialog projectId={project.id} open onClose={() => undefined} />)
    fireEvent.change(screen.getByLabelText('评审者回填的文本'), {
      target: { value: 'A-01 | 同意 | 依据' },
    })
    expect(await screen.findByText('尚未识别评审包，无法匹配编号')).toBeInTheDocument()
    const checkbox = screen.getByRole('checkbox', { name: '选择 A-01 写入决策' })
    expect(checkbox).toBeDisabled()
    expect(screen.getByRole('button', { name: '写入决策日志' })).toBeDisabled()
  })

  it('只有空模板行（判断与依据都空）时默认不勾、写入按钮禁用，手动勾选后可写入', async () => {
    const { project, reviewHtml } = await seed()
    render(<ProjectPackageDialog projectId={project.id} open onClose={() => undefined} />)
    await uploadHtml(reviewHtml)
    await screen.findByText(/已识别评审包/)

    const textarea = screen.getByLabelText('评审者回填的文本')
    fireEvent.change(textarea, { target: { value: 'A-01 |  | ' } })
    const checkbox = (await screen.findByRole('checkbox', { name: '选择 A-01 写入决策' })) as HTMLInputElement
    expect(checkbox).not.toBeChecked()
    expect(screen.getByRole('button', { name: '写入决策日志' })).toBeDisabled()
    await userEvent.click(checkbox)
    expect(screen.getByRole('button', { name: '写入决策日志' })).toBeEnabled()
  })

  it('目标在导出后被删除：显示「目标已不存在」并禁用该条', async () => {
    const project = await createProject({ name: '已删目标' })
    const assumption = await createAssumption(project.id, {
      type: 'value',
      statement: '导出后会被删除的假设',
      impact: 4,
      risk: 3,
    })
    const review = await buildProjectPackage(project.id, 'review')
    if (!review.ok) throw new Error('package build failed')
    const { deleteAssumption } = await import('@/services/assumptions')
    await deleteAssumption(assumption.id)

    render(<ProjectPackageDialog projectId={project.id} open onClose={() => undefined} />)
    await uploadHtml(review.html)
    await screen.findByText(/已识别评审包/)
    fireEvent.change(screen.getByLabelText('评审者回填的文本'), {
      target: { value: 'A-01 | 同意 | 依据' },
    })
    expect(await screen.findByText('目标已不存在')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: '选择 A-01 写入决策' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '写入决策日志' })).toBeDisabled()
  })
})
