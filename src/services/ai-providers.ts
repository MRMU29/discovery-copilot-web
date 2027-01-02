import type { z } from 'zod'
import { createProvider as createAiAdapter } from '@/ai'
import {
  clearSessionKeys,
  deleteSessionKey,
  getSessionKey,
  hasSessionKey,
  setSessionKey,
} from '@/ai/session'
import { db } from '@/db/db'
import { nowIso } from '@/lib/clock'
import { DomainError } from '@/lib/errors'
import { providerConfigSchema, providerConfigWriteSchema, settingsRowSchema, type ProviderConfigRow } from '@/schemas/entities'
import { getSettings, updateSettings } from './settings'
import { readRow, readRows } from './row-codec'

/**
 * CRUD for persisted provider configs (§6.1). API keys never pass through
 * here — the dialog feeds them straight into the session store; this layer
 * only owns the non-secret rows and the defaultProviderId pointer.
 */

type ProviderInput = Omit<z.input<typeof providerConfigWriteSchema>, 'id' | 'createdAt'>

/** Oldest first — stable ordering for the picker as providers accumulate. */
export async function listProviders(): Promise<ProviderConfigRow[]> {
  const rows = await db.ai_providers.toArray()
  return readRows(providerConfigSchema, 'errors.rowCodec.corruptRow.provider', rows).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

export async function createProvider(input: ProviderInput): Promise<ProviderConfigRow> {
  const row = providerConfigWriteSchema.parse({
    ...input,
    id: crypto.randomUUID(),
    baseUrl: input.baseUrl.trim().replace(/\/+$/, ''),
    createdAt: nowIso(),
  })
  await db.ai_providers.put(row)
  return row
}

export async function deleteProvider(id: string): Promise<void> {
  await db.transaction('rw', [db.ai_providers, db.settings], async () => {
    const existing = await db.ai_providers.get(id)
    if (!existing) {
      throw new DomainError('NOT_FOUND', `Provider 不存在: ${id}`, {
        key: 'errors.aiProvider.notFound',
        params: { id },
      })
    }
    await db.ai_providers.delete(id)
    const settings = await db.settings.get('app')
    if (settings && settings.defaultProviderId === id) {
      await db.settings.put(
        settingsRowSchema.parse({ ...settings, defaultProviderId: null, updatedAt: nowIso() }),
      )
    }
  })
  // Session key of a deleted provider is dead weight; drop it eagerly.
  deleteSessionKey(id)
}

export async function setDefaultProvider(id: string | null): Promise<void> {
  if (id !== null && !(await db.ai_providers.get(id))) {
    throw new DomainError('NOT_FOUND', `Provider 不存在: ${id}`, {
      key: 'errors.aiProvider.notFound',
      params: { id },
    })
  }
  await updateSettings({ defaultProviderId: id })
}

/** The provider new AI features preselect, or null when none configured. */
export async function resolveDefaultProvider(): Promise<ProviderConfigRow | null> {
  const { defaultProviderId } = await getSettings()
  if (!defaultProviderId) return null
  const row = await db.ai_providers.get(defaultProviderId)
  return row ? readRow(providerConfigSchema, 'errors.rowCodec.corruptRow.provider', row) : null
}

/* ------------------------------------------------------------------ */
/* UI-facing session-key + adapter facades (session memory only; keys  */
/* never touch disk, logs or URLs).                                    */
/* ------------------------------------------------------------------ */

export function getProviderSessionKey(id: string): string | null {
  return getSessionKey(id)
}

export function setProviderSessionKey(id: string, key: string): void {
  setSessionKey(id, key)
}

export function clearProviderSessionKeys(): void {
  clearSessionKeys()
}

export function hasProviderSessionKey(id: string): boolean {
  return hasSessionKey(id)
}

/** Builds an adapter for a persisted provider row; falls back to the session key. */
export function createProviderForRow(row: ProviderConfigRow, apiKey?: string) {
  return createAiAdapter(row, { getApiKey: () => apiKey ?? getSessionKey(row.id) })
}

/** Adapter connection probe; errors propagate unchanged. */
export async function testProviderConnection(row: ProviderConfigRow, apiKey?: string): Promise<void> {
  await createProviderForRow(row, apiKey).testConnection()
}
