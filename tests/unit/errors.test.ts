import { describe, expect, it } from 'vitest'
import { AIError, classifyAIError, userMessage } from '@/ai/errors'
import { requestJson } from '@/ai/providers/http'
import { DomainError, describeError } from '@/lib/errors'
import { setLocale, translate } from '@/lib/i18n'

function abortWithReason(name: string): DOMException {
  const err = new DOMException('aborted', 'AbortError')
  Object.assign(err, { reason: new DOMException('timeout', name) })
  return err
}

describe('AI error taxonomy (§6.2)', () => {
  it('maps 401/403 to UNAUTHORIZED with the status attached', () => {
    for (const status of [401, 403]) {
      const err = classifyAIError(new Error('nope'), status)
      expect(err.code).toBe('UNAUTHORIZED')
      expect(err.status).toBe(status)
    }
  })

  it('maps 429 to RATE_LIMITED', () => {
    expect(classifyAIError(new Error('slow down'), 429).code).toBe('RATE_LIMITED')
  })

  it('maps plain AbortError to ABORTED (user cancel)', () => {
    expect(classifyAIError(new DOMException('x', 'AbortError')).code).toBe('ABORTED')
  })

  it('maps AbortError carrying a TimeoutError reason to TIMEOUT', () => {
    expect(classifyAIError(abortWithReason('TimeoutError')).code).toBe('TIMEOUT')
  })

  it('maps fetch TypeError (network/CORS) to NETWORK with proxy guidance', () => {
    const err = classifyAIError(new TypeError('Failed to fetch'))
    expect(err.code).toBe('NETWORK')
    expect(err.message).toContain('兼容代理')
  })

  it('passes AIError through untouched', () => {
    const original = new AIError('BUDGET', '熔断')
    expect(classifyAIError(original)).toBe(original)
  })

  it('never surfaces a remote error body (it may echo the API Key)', async () => {
    const fetchImpl = (async () =>
      new Response('key=SECRET_KEY_MUST_NOT_LEAK', { status: 500 })) as unknown as typeof fetch
    let caught: unknown
    try {
      await requestJson({
        url: 'https://api.test/v1/models',
        headers: {},
        timeoutMs: 1000,
        fetchImpl,
      })
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(AIError)
    expect((caught as AIError).message).toBe('HTTP 500')
    expect((caught as AIError).message).not.toContain('SECRET_KEY_MUST_NOT_LEAK')
  })

  it('falls back to UNKNOWN and always exposes a readable Chinese message', () => {
    expect(classifyAIError(new Error('boom')).code).toBe('UNKNOWN')
    for (const code of ['NOT_CONFIGURED', 'UNAUTHORIZED', 'RATE_LIMITED', 'TIMEOUT', 'NETWORK', 'PARSE', 'ABORTED', 'BUDGET', 'UNKNOWN'] as const) {
      expect(userMessage(code).length).toBeGreaterThan(4)
    }
  })
})

describe('DomainError · describeError (batch D)', () => {
  it('translates a keyed DomainError through t with interpolated params', () => {
    const err = new DomainError('CAPACITY_LIMIT', '单项目假设数已达上限 12', {
      key: 'errors.assumption.capacity',
      params: { max: 12 },
    })
    const calls: Array<{ key: string; params?: Record<string, string | number> }> = []
    const t = ((key: string, params?: Record<string, string | number>) => {
      calls.push({ key, params })
      return 'translated'
    }) as typeof translate
    expect(describeError(err, t)).toBe('translated')
    expect(calls).toEqual([{ key: 'errors.assumption.capacity', params: { max: 12 } }])
  })

  it('interpolates against the active dictionary locale', async () => {
    const err = new DomainError('NOT_FOUND', '决策不存在: d1', {
      key: 'errors.decision.notFound',
      params: { id: 'd1' },
    })
    await setLocale('en')
    try {
      expect(describeError(err)).toBe('Decision not found: d1')
    } finally {
      await setLocale('zh-Hans')
    }
    expect(describeError(err)).toBe('决策不存在: d1')
  })

  it('falls back to the DomainError message when key is absent (even under en)', async () => {
    const err = new DomainError('NOT_FOUND', '中文兜底文案')
    expect(err.key).toBeUndefined()
    expect(err.params).toBeUndefined()
    await setLocale('en')
    try {
      expect(describeError(err, () => 'should-not-be-used')).toBe('中文兜底文案')
    } finally {
      await setLocale('zh-Hans')
    }
  })

  it('passes non-DomainError values through unchanged', () => {
    expect(describeError(new Error('plain error'))).toBe('plain error')
    expect(describeError('raw string')).toBe('raw string')
    expect(describeError(null)).toBe('null')
  })
})

describe('requestJson abort composition', () => {
  const hang = ((_url: string, init?: RequestInit) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal!.reason))
    })) as unknown as typeof fetch

  it('times out without AbortSignal.timeout (Safari 16 path)', async () => {
    const saved = AbortSignal.timeout
    // Simulate a browser that lacks the static helper entirely.
    // @ts-expect-error — deliberately remove the API
    AbortSignal.timeout = undefined
    try {
      await expect(
        requestJson({ url: 'https://api.test/v1', headers: {}, timeoutMs: 10, fetchImpl: hang }),
      ).rejects.toMatchObject({ code: 'TIMEOUT' })
    } finally {
      AbortSignal.timeout = saved
    }
  })

  it('treats a caller abort as ABORTED', async () => {
    const controller = new AbortController()
    const promise = requestJson({
      url: 'https://api.test/v1',
      headers: {},
      timeoutMs: 5000,
      signal: controller.signal,
      fetchImpl: hang,
    })
    controller.abort()
    await expect(promise).rejects.toMatchObject({ code: 'ABORTED' })
  })
})
