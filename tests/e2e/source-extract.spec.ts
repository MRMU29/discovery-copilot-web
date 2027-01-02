import { expect, test } from '@playwright/test'
import { bootApp } from './helpers'

const EXISTING_STATEMENT = '自制鲜食的时间成本是目标用户放弃鲜食的首要原因'
const EXISTING_OPPORTUNITY = '养宠家庭想喂鲜食，但被制作时间劝退'
const NEW_ASSUMPTION = '按周配送的鲜食订阅能显著降低养宠家庭的备餐时间'
const NEW_OPPORTUNITY = '宠物主希望按周配送鲜食并清楚每餐分量'

test('extracts opportunities and assumptions from a source through review and dedupe', async ({ page }) => {
  await bootApp(page)
  await page.getByRole('button', { name: '加载示例项目' }).click()
  await page.waitForURL(/\/project\/[^/]+/, { timeout: 20_000 })

  const projectUrl = page.url().replace(/\/overview\/?$/, '')
  await page.goto(projectUrl.replace(/\/$/, '') + '/assumptions')
  await page.waitForTimeout(600)

  const sourceCard = page.locator('article').filter({ hasText: EXISTING_STATEMENT }).first()
  await expect(sourceCard).toBeVisible()
  await sourceCard.getByRole('button', { name: '参考资料（1）' }).click()
  await expect(sourceCard.getByText('用户访谈 01：为什么不自己做饭')).toBeVisible()

  // A source without an excerpt keeps extraction disabled with an explicit hint.
  await sourceCard.getByRole('button', { name: '添加资料' }).click()
  await sourceCard.getByLabel('标题').fill('无原文素材')
  await sourceCard.getByRole('button', { name: '保存' }).click()
  await expect(sourceCard.getByText('无原文素材')).toBeVisible()
  await expect(sourceCard.getByRole('button', { name: '提炼为机会/假设' }).nth(1)).toBeDisabled()
  await expect(sourceCard.getByText('没有原文，无法提炼')).toBeVisible()

  await sourceCard.getByRole('button', { name: '提炼为机会/假设' }).first().click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('heading', { name: '从素材提炼机会与假设' })).toBeVisible()

  // Default AI mode is Prompt Relay: generate the prompt, paste a deterministic
  // mock reply (no real provider/network), then review its candidates.
  await dialog.getByRole('button', { name: '生成 Prompt' }).click()
  await expect(dialog.getByRole('button', { name: '下一步：粘贴结果' })).toBeVisible()
  await dialog.getByRole('button', { name: '下一步：粘贴结果' }).click()
  const reply = JSON.stringify({
    opportunities: [{ title: EXISTING_OPPORTUNITY }, { title: NEW_OPPORTUNITY }],
    assumptions: [
      { statement: EXISTING_STATEMENT, type: 'value', impact: 4, risk: 4 },
      { statement: NEW_ASSUMPTION, type: 'value', impact: 4, risk: 3 },
    ],
  })
  await dialog.getByLabel('粘贴 AI 回复结果').fill(reply)
  await dialog.getByRole('button', { name: '解析结果' }).click()

  await expect(dialog.getByRole('heading', { name: '候选机会' })).toBeVisible()
  await expect(dialog.getByRole('heading', { name: '候选假设' })).toBeVisible()

  const oppItem = (n: number) => dialog.getByLabel(`第 ${n} 条机会标题`).locator('xpath=ancestor::li')
  const assumptionItem = (n: number) =>
    dialog.getByLabel(`第 ${n} 条假设陈述`).locator('xpath=ancestor::li')

  // Duplicate candidates are flagged "可能已存在" and start unchecked.
  await expect(oppItem(1).getByRole('checkbox')).toHaveAccessibleName(/可能已存在/)
  await expect(oppItem(1).getByRole('checkbox')).not.toBeChecked()
  await expect(oppItem(2).getByRole('checkbox')).toBeChecked()
  await expect(assumptionItem(1).getByRole('checkbox')).toHaveAccessibleName(/可能已存在/)
  await expect(assumptionItem(1).getByRole('checkbox')).not.toBeChecked()
  await expect(assumptionItem(2).getByRole('checkbox')).toBeChecked()
  await expect(dialog.getByText('（已选 2/4）')).toBeVisible()

  await dialog.getByRole('button', { name: /应用选中的 2 条/ }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText('已应用：新建 1 个机会、1 条假设。')).toBeVisible()

  // New assumption is persisted with the source attached.
  const createdAssumption = page.locator('article').filter({ hasText: NEW_ASSUMPTION }).first()
  await expect(createdAssumption).toBeVisible()
  await expect(createdAssumption.getByRole('button', { name: '参考资料（1）' })).toBeVisible()

  // New opportunity is persisted under the outcome with the same source attached.
  await page.goto(projectUrl.replace(/\/$/, '') + '/ost')
  await page.waitForTimeout(600)
  const createdOpportunity = page.getByRole('group', { name: new RegExp(NEW_OPPORTUNITY) }).first()
  await expect(createdOpportunity).toBeVisible()
  await expect(createdOpportunity.locator('[title="参考资料（1）"]')).toHaveCount(1)
})
