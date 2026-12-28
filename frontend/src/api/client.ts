import type { ApiErrorBody } from './types'

const TOKEN_KEY = 'shelfwise.token'

/** True in the static demo build, where an in-browser stand-in replaces the server. */
export const DEMO = import.meta.env.VITE_DEMO === 'true'

/**
 * Where the server lives when the website is hosted apart from it (for example on GitHub Pages), such as
 * the Neon function address. Empty when the server hosts the website itself.
 */
export const API_BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '')

/** Turns a server path such as /api/files/covers/x.jpg into an address the browser can load. */
export function apiUrl(url: string): string
export function apiUrl(url: string | null | undefined): string | null | undefined
export function apiUrl(url: string | null | undefined) {
  return url && !DEMO && url.startsWith('/api/') ? `${API_BASE}${url}` : url
}

export const tokenStore = {
  get: (): string | null => {
    try {
      return localStorage.getItem(TOKEN_KEY)
    } catch {
      return null
    }
  },
  set: (token: string) => localStorage.setItem(TOKEN_KEY, token),
  clear: () => localStorage.removeItem(TOKEN_KEY),
}

export class ApiError extends Error {
  status: number
  fieldErrors?: Record<string, string>

  constructor(status: number, message: string, fieldErrors?: Record<string, string>) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.fieldErrors = fieldErrors
  }
}

type UnauthorizedHandler = () => void
let onUnauthorized: UnauthorizedHandler | null = null

/** Registered by AuthProvider: called when a signed-in request comes back 401. */
export function setUnauthorizedHandler(handler: UnauthorizedHandler | null) {
  onUnauthorized = handler
}

export type Query = Record<string, string | number | boolean | null | undefined>

export function buildQuery(params?: Query): string {
  if (!params) return ''
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue
    search.set(key, String(value))
  }
  const s = search.toString()
  return s ? `?${s}` : ''
}

interface RequestOptions {
  method?: string
  body?: unknown
  query?: Query
  raw?: boolean
  /** Lets a search that has been typed over be dropped before its answer arrives. */
  signal?: AbortSignal
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, query, raw, signal } = options
  const headers: Record<string, string> = { Accept: 'application/json' }
  const token = tokenStore.get()
  if (token) headers.Authorization = `Bearer ${token}`

  let payload: BodyInit | undefined
  if (body instanceof FormData) {
    payload = body
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    payload = JSON.stringify(body)
  }

  let res: Response
  try {
    const url = `/api${path}${buildQuery(query)}`
    const init: RequestInit = { method, headers, body: payload, signal }
    res = DEMO ? await (await import('../demo/server')).demoFetch(url, init) : await fetch(apiUrl(url), init)
  } catch (err) {
    // A request that was called off isn't a connection problem; let the caller see it was aborted.
    if (signal?.aborted) throw err
    throw new ApiError(0, 'Could not reach the server. Check your connection and try again.')
  }

  if (res.status === 401 && token) {
    onUnauthorized?.()
  }

  if (!res.ok) {
    let message = res.statusText || 'Something went wrong'
    let fieldErrors: Record<string, string> | undefined
    try {
      const data = (await res.json()) as Partial<ApiErrorBody>
      if (data.message) message = data.message
      fieldErrors = data.fieldErrors
    } catch {
      /* non-JSON error body */
    }
    if (res.status === 401 && !token) message = message || 'Please sign in'
    throw new ApiError(res.status, message, fieldErrors)
  }

  if (raw) return res as unknown as T
  if (res.status === 204) return undefined as T
  const text = await res.text()
  return (text ? JSON.parse(text) : undefined) as T
}

export const http = {
  get: <T>(path: string, query?: Query, signal?: AbortSignal) => request<T>(path, { query, signal }),
  post: <T>(path: string, body?: unknown) => request<T>(path, { method: 'POST', body }),
  put: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PUT', body }),
  patch: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PATCH', body }),
  del: <T = void>(path: string) => request<T>(path, { method: 'DELETE' }),
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message
  return 'Something went wrong'
}
