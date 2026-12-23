import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { bootApp } from './helpers'

const sample = readFileSync('public/plugins/samples/ux-research-pack.dcplugin', 'utf8')

test('imports the sample plugin, exposes commands, and removes them on disable', async ({ page }) => {
  await bootApp(page)
  await page.goto('/settings/plugins')
  await page.waitForTimeout(500)

  await page.getByRole('button', { name: '导入插件' }).first().click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await dialog.getByRole('tab', { name: '粘贴 JSON' }).click()
  await dialog.getByRole('textbox').fill(sample)
  await dialog.getByRole('button', { name: '校验' }).click()
  await expect(dialog.getByText(/待安装：UX 研究扩展包/)).toBeVisible()
  await dialog.getByRole('button', { name: '确认安装' }).click()
  await expect(page.getByText('已安装 UX 研究扩展包 v1.0.0')).toBeVisible()
  await expect(page.getByText('UX 研究扩展包', { exact: true }).first()).toBeVisible()

  await page.keyboard.press('Control+k')
  const palette = page.getByRole('dialog')
  await expect(palette.getByText('复制项目简报')).toBeVisible()
  await expect(palette.getByText('打开当前项目报告')).toBeVisible()
  await page.keyboard.press('Escape')

  await page.goto('/settings/plugins')
  await page.waitForTimeout(400)
  await page.getByRole('article', { name: 'UX 研究扩展包' }).getByRole('button', { name: '停用' }).click()
  await page.waitForTimeout(300)
  await page.keyboard.press('Control+k')
  await expect(page.getByRole('dialog').getByText('复制项目简报')).toHaveCount(0)
})
