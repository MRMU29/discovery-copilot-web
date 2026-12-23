#!/usr/bin/env node
/**
 * 静态扫描 examples/plugins/*.dcplugin，生成 public/plugins/catalog.json。
 * 只做 JSON.parse 读取元数据 + SHA-256 计算，绝不执行插件代码；不联网。
 * 用法：node scripts/build-plugin-catalog.mjs
 */
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
const sourceDir = join(root, 'examples', 'plugins')
const samplesDir = join(root, 'public', 'plugins', 'samples')
const outFile = join(root, 'public', 'plugins', 'catalog.json')

const files = readdirSync(sourceDir)
  .filter((name) => name.endsWith('.dcplugin'))
  .sort()

const plugins = []
for (const name of files) {
  const raw = readFileSync(join(sourceDir, name))
  let manifest
  try {
    manifest = JSON.parse(raw.toString('utf8').replace(/^\uFEFF/, ''))
  } catch (error) {
    console.error(`跳过 ${name}：JSON 解析失败（${error.message}）`)
    continue
  }
  if (typeof manifest.id !== 'string' || typeof manifest.version !== 'string') {
    console.error(`跳过 ${name}：缺少 id/version`)
    continue
  }
  const sample = readFileSync(join(samplesDir, name))
  if (!sample.equals(raw)) {
    console.error(`跳过 ${name}：public/plugins/samples 副本与 examples 不一致`)
    continue
  }
  const integrity = `sha256-${createHash('sha256').update(raw).digest('base64')}`
  plugins.push({
    id: manifest.id,
    name: typeof manifest.name === 'string' ? manifest.name : manifest.id,
    version: manifest.version,
    description: typeof manifest.description === 'string' ? manifest.description : '',
    file: `/plugins/samples/${name}`,
    integrity,
    size: raw.byteLength,
  })
}

plugins.sort((a, b) => a.id.localeCompare(b.id))
const catalog = { schemaVersion: 1, plugins }
writeFileSync(outFile, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8')
console.log(`catalog.json 已生成：${plugins.length} 个插件 → ${outFile}`)
for (const plugin of plugins) console.log(`  ${plugin.id}@${plugin.version} ${plugin.integrity}`)
