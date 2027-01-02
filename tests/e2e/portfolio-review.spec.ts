import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { bootApp, createProject } from './helpers'

test('switches portfolio review windows and exports Markdown for the active window', async ({ page }) => {
  const projectUrl = await createProject(page, '烟测-阶段复盘')
  await page.goto(projectUrl.replace(/overview\/?$/, 'assumptions'))
  await page.waitForTimeout(600)
  await page.getByRole('button', { name: /录入假设|新增|添加/ }).first().click()
  const assumptionDialog = page.getByRole('dialog')
  await assumptionDialog.getByRole('textbox').first().fill('二十天前的假设用于验证时间窗口径')
  await assumptionDialog.getByRole('button', { name: /添加假设|保存|添加/ }).last().click()
  await page.waitForTimeout(500)

  // Move the page clock 20 days forward so the freshly seeded assumption sits
  // outside the 7-day window but inside 30/90 days. Timers stay real.
  await page.clock.setFixedTime(new Date(Date.now() + 20 * 24 * 60 * 60 * 1000))
  await bootApp(page)

  await page.getByRole('button', { name: '阶段复盘', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  const summary = dialog.locator('section[aria-label="总计"]')

  // Default window is 30 days: the seeded assumption counts once.
  await expect(summary).toBeVisible()
  await expect(summary.locator('div').filter({ hasText: '有活动的项目' }).locator('dd')).toHaveText('1')
  await expect(summary).toContainText('新建 1 · 已验证 0 · 已证伪 0')
  await expect(dialog.getByText('烟测-阶段复盘')).toBeVisible()

  // 7 days: nothing in window, export disabled, empty hint shown.
  await dialog.getByRole('button', { name: '近 7 天' }).click()
  await expect(dialog.getByText('该时间窗内没有任何发现活动。')).toBeVisible()
  await expect(dialog.getByRole('button', { name: '导出 Markdown' })).toBeDisabled()

  // 30 days: back in window.
  await dialog.getByRole('button', { name: '近 30 天' }).click()
  await expect(summary).toBeVisible()
  await expect(summary).toContainText('新建 1 · 已验证 0 · 已证伪 0')

  // 90 days: still in window.
  await dialog.getByRole('button', { name: '近 90 天' }).click()
  await expect(summary).toBeVisible()
  await expect(summary).toContainText('新建 1 · 已验证 0 · 已证伪 0')

  // Export Markdown from the 30-day window and check filename + content.
  await dialog.getByRole('button', { name: '近 30 天' }).click()
  await expect(dialog.getByRole('button', { name: '导出 Markdown' })).toBeEnabled()
  const downloadPromise = page.waitForEvent('download')
  await dialog.getByRole('button', { name: '导出 Markdown' }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toMatch(/^portfolio-review-30d-\d{8}\.md$/)
  const file = await download.path()
  expect(file).toBeTruthy()
  const markdown = readFileSync(file!, 'utf8')
  expect(markdown).toContain('# 跨项目阶段复盘（近 30 天）')
  expect(markdown).toContain('烟测-阶段复盘')
})
