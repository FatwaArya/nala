const BASE = import.meta.env.VITE_API_BASE_URL

export const TOKEN_KEY = 'nala_token'
export const REFRESH_TOKEN_KEY = 'nala_refresh_token'

export class ApiError extends Error {
  constructor(
    public status: number,
    public body: {
      error: {
        _tag: string
        reason?: string
        message?: string
        field?: string
        redirect?: string
      }
    },
  ) {
    super(body.error.message ?? body.error.reason ?? 'Unknown error')
  }
}

let onAuthFailure: (() => void) | null = null

export function setOnAuthFailure(fn: () => void) {
  onAuthFailure = fn
}

export function triggerAuthFailure() {
  if (onAuthFailure) {
    onAuthFailure()
  } else if (typeof window !== 'undefined') {
    clearTokens()
    window.location.href = '/signup'
  }
}

export function setTokens(accessToken: string, refreshToken?: string) {
  if (typeof window === 'undefined') return
  localStorage.setItem(TOKEN_KEY, accessToken)
  if (refreshToken) {
    localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken)
  }
}

export function clearTokens() {
  if (typeof window === 'undefined') return
  localStorage.removeItem(TOKEN_KEY)
  localStorage.removeItem(REFRESH_TOKEN_KEY)
}

let refreshPromise: Promise<{ access_token: string; refresh_token: string }> | null = null

async function doRefresh(): Promise<{ access_token: string; refresh_token: string }> {
  const refreshToken = typeof window !== 'undefined' ? localStorage.getItem(REFRESH_TOKEN_KEY) : null
  if (!refreshToken) {
    clearTokens()
    triggerAuthFailure()
    throw new ApiError(401, { error: { _tag: 'AuthError', reason: 'invalid_token' } })
  }

  const res = await fetch(`${BASE}/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: refreshToken }),
  })

  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: { _tag: 'Unknown' } }))
    clearTokens()
    triggerAuthFailure()
    throw new ApiError(res.status, body)
  }

  const data = await res.json()
  setTokens(data.access_token, data.refresh_token)
  return data
}

async function refreshTokens(): Promise<{ access_token: string; refresh_token: string }> {
  if (refreshPromise) return refreshPromise
  refreshPromise = doRefresh()
  try {
    const result = await refreshPromise
    return result
  } finally {
    refreshPromise = null
  }
}

function isRefreshable401(body: ApiError['body']): boolean {
  const reason = body?.error?.reason
  return reason === 'expired' || reason === 'invalid_token'
}

export async function api<T>(
  path: string,
  opts: RequestInit & { token?: string | null } = {},
): Promise<T> {
  const { token, ...init } = opts

  const doRequest = (accessToken: string | null) =>
    fetch(`${BASE}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        ...init.headers,
      },
    })

  const currentToken = token ?? (typeof window !== 'undefined' ? localStorage.getItem(TOKEN_KEY) : null)
  let res = await doRequest(currentToken)

  if (res.status === 401 && typeof window !== 'undefined') {
    const body = await res.json().catch(() => ({ error: { _tag: 'Unknown' } }))
    if (isRefreshable401(body)) {
      const refreshToken = localStorage.getItem(REFRESH_TOKEN_KEY)
      if (refreshToken) {
        try {
          const { access_token } = await refreshTokens()
          res = await doRequest(access_token)
          if (!res.ok) {
            const errBody = await res.json().catch(() => ({ error: { _tag: 'Unknown' } }))
            throw new ApiError(res.status, errBody)
          }
          return res.json()
        } catch (e) {
          if (e instanceof ApiError) throw e
          clearTokens()
          triggerAuthFailure()
          throw e
        }
      }
    }
    clearTokens()
    triggerAuthFailure()
    throw new ApiError(res.status, body)
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: { _tag: 'Unknown' } }))
    throw new ApiError(res.status, body)
  }

  return res.json()
}

export function useToken(): string | null {
  if (typeof window === 'undefined') return null
  return localStorage.getItem(TOKEN_KEY)
}

export function useRefreshToken(): string | null {
  if (typeof window === 'undefined') return null
  return localStorage.getItem(REFRESH_TOKEN_KEY)
}

