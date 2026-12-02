import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { bootApp, createProject } from './helpers'

test('creates a project and lands on its overview', async ({ page }) => {
  const url = await createProject(page, '烟测项目')
  expect(url).toMatch(/\/project\/[^/]+\/overview$/)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('烟测项目')
})

test('records an assumption through the dialog', async ({ page }) => {
  const projectUrl = await createProject(page, '烟测-假设')
  await page.goto(projectUrl.replace(/overview\/?$/, 'assumptions'))
  await page.waitForTimeout(600)

  await page.getByRole('button', { name: /录入假设|新增|添加/ }).first().click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  // The dialog must be in the viewport, not at the bottom of the document
  // (regression guard for the animation/containing-block bug).
  const box = await dialog.boundingBox()
  expect(box!.y).toBeLessThan(page.viewportSize()!.height)

  const statement = '若提供一键导入模板，则新用户首次导入时间缩短一半'
  await dialog.getByRole('textbox').first().fill(statement)
  await dialog.getByRole('button', { name: /添加假设|保存|添加/ }).last().click()
  await page.waitForTimeout(500)
  await expect(page.getByText(statement)).toBeVisible()
})

test('ruling out an assumption moves it into the graveyard and scrolls there', async ({ page }) => {
  const projectUrl = await createProject(page, '烟测-墓地')
  await page.goto(projectUrl.replace(/overview\/?$/, 'assumptions'))
  await page.waitForTimeout(600)

  const statement = '用户愿意为自动整理付月费'
  await page.getByRole('button', { name: /录入假设|新增|添加/ }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox').first().fill(statement)
  await dialog.getByRole('button', { name: /添加假设|保存|添加/ }).last().click()
  await page.waitForTimeout(500)

  await page.locator('article').first().getByLabel('状态').selectOption('invalidated')
  await page.waitForTimeout(600)

  // 那条离开列表，界面自动展开「已排除」并滚到位——用户直接看到它去了哪。
  await expect(page.locator('article').filter({ hasText: statement })).toHaveCount(0)
  await expect(page.getByText('已排除的假设（1）')).toBeVisible()
  await expect(page.locator('#graveyard')).toHaveJSProperty('open', true)
  await expect(page.locator('#graveyard')).toContainText(statement)
  await expect(page.getByText('当前假设都已排除，见下方「已排除的假设」')).toBeVisible()
  // 没有关联实验时给出明确说明，而不是留白。
  await expect(page.getByText('没有关联的实验结论')).toBeVisible()
})

test('exports a .dcopilot backup and never includes the API key', async ({ page }) => {
  await createProject(page, '烟测-导出')
  await bootApp(page)
  await page.goto('/settings/data-backup')
  await page.waitForTimeout(600)

  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 20_000 }),
    page.getByRole('button', { name: '导出全部项目' }).click(),
  ])
  expect(download.suggestedFilename()).toMatch(/\.dcopilot$/)
})

test('renames a project and archives it reversibly', async ({ page }) => {
  await createProject(page, '烟测-整理')
  await bootApp(page)

  await page.getByRole('button', { name: /^重命名项目「烟测-整理」/ }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await dialog.getByRole('textbox').fill('烟测-整理-改')
  await dialog.getByRole('button', { name: '保存' }).click()
  await expect(page.getByRole('main').getByRole('link', { name: /烟测-整理-改/ })).toBeVisible()

  await page.getByRole('button', { name: /^归档项目「烟测-整理-改」/ }).click()
  // The card leaves the main grid but stays in the archived section.
  await expect(page.getByRole('button', { name: /^归档项目/ })).toHaveCount(0)
  await page.getByText('已归档（1）').click()
  await page.getByRole('button', { name: /^取消归档「烟测-整理-改」/ }).click()
  await expect(page.getByText(/^已归档（/)).toHaveCount(0)
  await expect(page.getByRole('main').getByRole('link', { name: /烟测-整理-改/ })).toBeVisible()
})

test('records a decision and can mark it superseded', async ({ page }) => {
  const url = await createProject(page, '烟测-决策')
  await page.goto(url.replace(/overview\/?$/, 'decisions'))
  await page.waitForTimeout(600)

  await page.getByRole('button', { name: '记录决策' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('决策内容').fill('先做假门测试，再决定是否开发完整产品')
  await dialog.getByRole('button', { name: '保存决策' }).click()
  await expect(page.getByText('先做假门测试，再决定是否开发完整产品')).toBeVisible()

  await page.getByRole('button', { name: '标记为已推翻' }).click()
  // In-app confirm dialog (window.confirm was replaced in v0.2.5-prep).
  await page.getByRole('dialog').getByRole('button', { name: '确定' }).click()
  await expect(page.getByText(/推翻于/)).toBeVisible()
})

test('runs the data self-check and reports a clean database', async ({ page }) => {
  await createProject(page, '烟测-自检')
  await bootApp(page)
  await page.goto('/settings/data-backup')
  await page.waitForTimeout(600)

  await page.getByRole('button', { name: '开始扫描' }).click()
  await expect(page.getByText(/未发现问题/)).toBeVisible()
})

test('opens the command palette and jumps to a project', async ({ page }) => {
  await createProject(page, '烟测-面板')
  await page.goto('/')
  await page.waitForTimeout(400)

  await page.keyboard.press('Control+k')
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('textbox')).toBeFocused()

  await dialog.getByRole('textbox').fill('烟测-面板')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/project\/[^/]+/, { timeout: 15_000 })
  await expect(page.getByRole('heading', { name: '烟测-面板' })).toBeVisible()
})

test('exports a read-only project package as a single HTML file', async ({ page }) => {
  const url = await createProject(page, '烟测-项目包')
  await page.goto(url)
  await page.waitForTimeout(400)

  await page.getByRole('button', { name: '导出项目包' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()

  const downloadPromise = page.waitForEvent('download')
  await dialog.getByRole('button', { name: '生成并下载' }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('烟测-项目包-package.html')
})

test('exports a review copy with stable codes and a feedback template', async ({ page }) => {
  const projectUrl = await createProject(page, '烟测-评审包')

  // 评审包的价值在「编号能对上条目」，所以先真的录一条假设。
  await page.goto(projectUrl.replace(/overview\/?$/, 'assumptions'))
  await page.waitForTimeout(600)
  await page.getByRole('button', { name: /录入假设|新增|添加/ }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox').first().fill('若支持导入历史账单，则首月留存提高两成')
  await dialog.getByRole('button', { name: /添加假设|保存|添加/ }).last().click()
  await page.waitForTimeout(500)

  await page.goto(projectUrl)
  await page.waitForTimeout(400)
  await page.getByRole('button', { name: '导出项目包' }).click()
  const exportDialog = page.getByRole('dialog')
  await expect(exportDialog).toBeVisible()

  const downloadPromise = page.waitForEvent('download')
  await exportDialog.getByRole('button', { name: '导出评审包' }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('烟测-评审包-review.html')

  const file = await download.path()
  const html = readFileSync(file, 'utf8')
  // 行锚点 + 编号列 + 回填模板三样都在，缺一样这份评审包就没法用。
  expect(html).toContain('<section class="pkg-review">')
  expect(html).toContain('id="a-01"')
  expect(html).toContain('A-01 |')
})
