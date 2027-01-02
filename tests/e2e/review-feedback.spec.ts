import { copyFileSync, readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { createProject } from './helpers'

test('imports review feedback into decisions with the linked assumption', async ({ page }, testInfo) => {
  const projectUrl = await createProject(page, '烟测-评审回填')

  await page.goto(projectUrl.replace(/overview\/?$/, 'assumptions'))
  await page.waitForTimeout(600)
  await page.getByRole('button', { name: /录入假设|新增|添加/ }).first().click()
  const assumptionDialog = page.getByRole('dialog')
  await assumptionDialog.getByRole('textbox').first().fill('若提供一键回填，则评审结论可追踪')
  await assumptionDialog.getByRole('button', { name: /添加假设|保存|添加/ }).last().click()
  await page.waitForTimeout(500)

  // Export the real review package (with dcp-review-manifest), then feed that
  // exact file back into the dialog's feedback section.
  await page.goto(projectUrl)
  await page.waitForTimeout(400)
  await page.getByRole('button', { name: '导出项目包' }).click()
  const exportDialog = page.getByRole('dialog')
  await expect(exportDialog).toBeVisible()
  const downloadPromise = page.waitForEvent('download')
  await exportDialog.getByRole('button', { name: '导出评审包' }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('烟测-评审回填-review.html')
  const reviewFile = await download.path()
  expect(reviewFile).toBeTruthy()
  const reviewHtml = readFileSync(reviewFile!, 'utf8')
  expect(reviewHtml).toContain('id="dcp-review-manifest"')
  expect(reviewHtml).toContain('"code":"A-01"')
  // Playwright's download temp path has no original filename; keep it for the
  // status assertion and for the file picker's displayed name.
  const namedReviewFile = testInfo.outputPath('烟测-评审回填-review.html')
  copyFileSync(reviewFile!, namedReviewFile)
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await page.getByRole('button', { name: '导出项目包' }).click()
  const feedbackDialog = page.getByRole('dialog')
  await expect(feedbackDialog).toBeVisible()
  await feedbackDialog.locator('#package-feedback-file').setInputFiles(namedReviewFile)
  await expect(feedbackDialog.getByText(/已识别评审包 烟测-评审回填-review\.html：1 条假设、0 条实验/)).toBeVisible()

  await feedbackDialog.locator('#package-feedback-text').fill('A-01 | 同意 | 样本量足够')
  const selectA01 = feedbackDialog.getByRole('checkbox', { name: '选择 A-01 写入决策' })
  await expect(selectA01).toBeEnabled()
  await expect(selectA01).toBeChecked()
  await feedbackDialog.getByRole('button', { name: '写入决策日志' }).click()
  await expect(feedbackDialog.getByText('已写入 1 条决策')).toBeVisible()
  await expect(feedbackDialog.getByText('已写入', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await page.goto(projectUrl.replace(/overview\/?$/, 'decisions'))
  await page.waitForTimeout(500)
  await expect(page.getByText('评审 A-01：同意')).toBeVisible()
  await expect(page.getByText('样本量足够')).toBeVisible()
  await expect(page.getByText('关联 1 条假设 · 0 个实验')).toBeVisible()
})
