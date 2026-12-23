import { z } from 'zod'
import { db } from '@/db/db'
import { storageEstimate } from '@/lib/storage-quota'
import { aiRequestsRepo } from '@/db/repositories'
import { nowIso } from '@/lib/clock'
import { DCOPILT_FORMAT_VERSION } from './backup'
import { ensurePluginsReady, getPluginRegistry } from './plugins'

/**
 * §6.4 本地诊断包（可观测性）：无服务端日志，用户可导出一份脱敏元数据
 * 包用于问题反馈。内容白名单 = 应用/格式版本 + 浏览器环境 + 存储概况 +
 * 最近 50 条 AI 请求元数据（aiRequestSchema 本就不含 Key、Prompt 正文或
 * 任何业务数据）+ 已配置 Provider 的主机名（只取 hostname，不含路径 /
 * query / Key）。实现上只读 ai_requests 与 ai_providers，产品六表零接触。
 */

const diagnosticAiRequestSchema = z.object({
  id: z.number().int().optional(),
  providerId: z.string(),
  projectId: z.string().nullable(),
  model: z.string(),
  kind: z.enum(['text', 'json']),
  promptId: z.string(),
  promptVersion: z.string(),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  estimatedUsd: z.number().nullable(),
  status: z.enum(['ok', 'error']),
  errorCode: z.string().nullable(),
  durationMs: z.number().int().nonnegative(),
  createdAt: z.string(),
})

const diagnosticPluginSchema = z.object({
  id: z.string(),
  version: z.string(),
  status: z.enum(['active', 'disabled', 'incompatible']),
  integrity: z.string(),
  contributions: z.object({
    prompts: z.number().int().nonnegative(),
    commands: z.number().int().nonnegative(),
    reportTemplates: z.number().int().nonnegative(),
    panelWidgets: z.number().int().nonnegative(),
    i18nKeys: z.number().int().nonnegative(),
  }),
})

export const diagnosticReportSchema = z.object({
  kind: z.literal('discovery-copilot-diagnostics'),
  appVersion: z.string(),
  formatVersion: z.number().int(),
  generatedAt: z.string(),
  userAgent: z.string(),
  language: z.string(),
  storage: z.object({
    usageBytes: z.number().nullable(),
    quotaBytes: z.number().nullable(),
  }),
  providerHosts: z.array(z.string()),
  aiRequests: z.array(diagnosticAiRequestSchema),
  plugins: z.array(diagnosticPluginSchema),
})

export type DiagnosticReport = z.infer<typeof diagnosticReportSchema>

const AI_REQUEST_WINDOW = 50

export async function buildDiagnosticReport(): Promise<DiagnosticReport> {
  await ensurePluginsReady()
  const [requests, providers, quota] = await Promise.all([
    aiRequestsRepo.recent(AI_REQUEST_WINDOW),
    db.ai_providers.toArray(),
    storageEstimate(),
  ])
  const plugins = getPluginRegistry()
    .getSnapshot()
    .plugins.map((plugin) => ({
      id: plugin.id,
      version: plugin.version,
      status: plugin.status,
      integrity: plugin.integrity,
      contributions: plugin.contributionCounts,
    }))
  // 只取 hostname：不暴露路径、query 或 Key；损坏的配置行不会阻断诊断包导出。
  const providerHosts = [
    ...new Set(
      providers.flatMap((p) => {
        try {
          return [new URL(p.baseUrl).hostname]
        } catch {
          return []
        }
      }),
    ),
  ].sort()
  return diagnosticReportSchema.parse({
    kind: 'discovery-copilot-diagnostics',
    appVersion: __APP_VERSION__,
    formatVersion: DCOPILT_FORMAT_VERSION,
    generatedAt: nowIso(),
    userAgent: navigator.userAgent,
    language: navigator.language ?? 'unknown',
    storage: {
      usageBytes: quota.usage,
      quotaBytes: quota.quota,
    },
    providerHosts,
    aiRequests: requests,
    plugins,
  })
}

export function diagnosticsFileName(now = new Date()): string {
  const stamp = now.toISOString().slice(0, 10).replaceAll('-', '')
  return `diagnostics-${stamp}.json`
}
