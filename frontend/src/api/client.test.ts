import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, buildQuery, request, setUnauthorizedHandler, tokenStore } from './client'

afterEach(() => {
  vi.unstubAllGlobals()
  setUnauthorizedHandler(null)
})

describe('buildQuery', () => {
  it('skips empty values', () => {
    expect(buildQuery({ q: 'dune', genre: '', page: 0, available: undefined, x: null })).toBe('?q=dune&page=0')
    expect(buildQuery({})).toBe('')
  })
})

describe('request', () => {
  it('sends the bearer token and parses JSON', async () => {
    tokenStore.set('abc')
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(request('/things', { query: { page: 1 } })).resolves.toEqual({ ok: true })
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/things?page=1')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer abc')
  })

  it('passes the abort signal to fetch, and lets a called-off search fail as aborted, not as a network problem', async () => {
    const fetchMock = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))),
    )
    vi.stubGlobal('fetch', fetchMock)
    const controller = new AbortController()
    const pending = request('/books', { query: { q: 'du' }, signal: controller.signal })
    controller.abort()
    const err = await pending.catch((e: unknown) => e)
    expect(err).not.toBeInstanceOf(ApiError)
    expect((err as DOMException).name).toBe('AbortError')
    expect((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].signal).toBe(controller.signal)

    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))))
    const offline = await request('/books').catch((e: unknown) => e)
    expect(offline).toBeInstanceOf(ApiError)
    expect((offline as ApiError).status).toBe(0)
  })

  it('turns API errors into ApiError with the server message and field errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ status: 409, error: 'Conflict', message: 'Copy is already on loan', fieldErrors: { barcode: 'taken' } }), { status: 409 }),
      ),
    )
    const err = await request('/loans/checkout', { method: 'POST', body: {} }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).status).toBe(409)
    expect((err as ApiError).message).toBe('Copy is already on loan')
    expect((err as ApiError).fieldErrors).toEqual({ barcode: 'taken' })
  })

  it('calls the unauthorized handler when a signed-in request gets 401', async () => {
    tokenStore.set('expired')
    const handler = vi.fn()
    setUnauthorizedHandler(handler)
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 })))
    await expect(request('/auth/me')).rejects.toBeInstanceOf(ApiError)
    expect(handler).toHaveBeenCalledOnce()
  })

  it('returns undefined for 204 responses', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 204 })))
    await expect(request('/notifications/read-all', { method: 'POST' })).resolves.toBeUndefined()
  })
})
