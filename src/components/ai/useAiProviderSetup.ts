import { useEffect, useState } from 'react'
import { createProvider as createAiAdapter, getSessionKey, setSessionKey } from '@/ai'
import type { AiMode } from '@/lib/ai-mode'
import { requestCustomEndpointConfirm } from '@/lib/endpoint-guard'
import { useT } from '@/lib/i18n'
import type { ProviderConfigRow } from '@/schemas/entities'
import {
  createProvider,
  listProviders,
  resolveDefaultProvider,
  setDefaultProvider,
} from '@/services/ai-providers'
import { getSettings } from '@/services/settings'

export type ProviderKind = 'openai-compatible' | 'gemini'
export type ProviderTestState = 'idle' | 'ok' | 'fail'

export interface NewProviderDraft {
  label: string
  kind: ProviderKind
  baseUrl: string
  model: string
}

export interface AiProviderSetup {
  providers: ProviderConfigRow[]
  selected: ProviderConfigRow | null
  selectedId: string
  select: (id: string) => void
  apiKey: string
  updateApiKey: (value: string) => void
  testState: ProviderTestState
  testBusy: boolean
  testConnection: () => Promise<void>
  /** settings.aiMode 的快照（对话框只在挂载时读一次）。 */
  aiMode: AiMode
  /** 返回可用 Key（回落到会话内存里的），没有则报错并返回 null。 */
  ensureKey: () => string | null
  /** 新建并设为默认；成功返回 true，取消确认或失败返回 false。 */
  addProvider: (draft: NewProviderDraft) => Promise<boolean>
  /** 「就地新建 Provider」表单是否展开——对话框据此禁用主按钮。 */
  newProviderOpen: boolean
  setNewProviderOpen: (open: boolean) => void
}

/**
 * 三个 AI 对话框共用的 Provider 装配：列表、默认选中、会话 Key、连接测试、
 * 新建 Provider、aiMode 快照。写库/写会话都收在这里，对话框只剩展示。
 *
 * `onError` 传入 useAiRunFlow 的 setError —— Key 缺失、测试失败、建 Provider
 * 失败都落到同一条错误栏。
 */
export function useAiProviderSetup({ onError }: { onError: (message: string | null) => void }): AiProviderSetup {
  const t = useT()
  const [providers, setProviders] = useState<ProviderConfigRow[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [testState, setTestState] = useState<ProviderTestState>('idle')
  const [testBusy, setTestBusy] = useState(false)
  const [aiMode, setAiMode] = useState<AiMode>('relay')
  const [newProviderOpen, setNewProviderOpen] = useState(false)

  useEffect(() => {
    let alive = true
    // settings 单独兜底：读设置失败不该连带丢掉 Provider 列表。
    Promise.all([listProviders(), resolveDefaultProvider(), getSettings().catch(() => null)])
      .then(([rows, fallback, settings]) => {
        if (!alive) return
        setProviders(rows)
        setSelectedId(fallback?.id ?? rows[0]?.id ?? '')
        if (settings) setAiMode(settings.aiMode)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])

  const selected = providers.find((p) => p.id === selectedId) ?? null

  // 换 Provider / 改 Key 都让上一次的连接测试结论失效。
  const select = (id: string) => {
    setSelectedId(id)
    setTestState('idle')
  }
  const updateApiKey = (value: string) => {
    setApiKey(value)
    setTestState('idle')
  }

  function ensureKey(): string | null {
    const key = apiKey.trim() || (selected ? getSessionKey(selected.id) : '')
    if (!key) {
      onError(t('ai.dialog.keyRequired'))
      return null
    }
    if (selected) setSessionKey(selected.id, key)
    return key
  }

  async function testConnection(): Promise<void> {
    if (!selected || !ensureKey()) return
    setTestBusy(true)
    onError(null)
    setTestState('idle')
    try {
      await createAiAdapter(selected, { getApiKey: () => getSessionKey(selected.id) }).testConnection()
      setTestState('ok')
    } catch (err) {
      setTestState('fail')
      onError(err instanceof Error ? err.message : String(err))
    } finally {
      setTestBusy(false)
    }
  }

  async function addProvider(draft: NewProviderDraft): Promise<boolean> {
    if (!(await requestCustomEndpointConfirm(draft.baseUrl))) return false
    onError(null)
    try {
      const row = await createProvider(draft)
      await setDefaultProvider(row.id)
      const [rows, fallback] = await Promise.all([listProviders(), resolveDefaultProvider()])
      setProviders(rows)
      setSelectedId(fallback?.id ?? rows[0]?.id ?? '')
      setNewProviderOpen(false)
      return true
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err))
      return false
    }
  }

  return {
    providers,
    selected,
    selectedId,
    select,
    apiKey,
    updateApiKey,
    testState,
    testBusy,
    testConnection,
    aiMode,
    ensureKey,
    addProvider,
    newProviderOpen,
    setNewProviderOpen,
  }
}
