import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { setUnauthorizedHandler, tokenStore } from '../api/client'
import { authApi } from '../api/endpoints'
import type { AuthResponse, User } from '../api/types'

interface AuthState {
  user: User | null
  /** True while the stored token is being checked on first load. */
  loading: boolean
  isStaff: boolean
  isAdmin: boolean
  login: (email: string, password: string) => Promise<User>
  register: (body: { fullName: string; email: string; password: string; phone?: string }) => Promise<User>
  /** Creates the first admin account on a new library and signs in. */
  setup: (body: { fullName: string; email: string; password: string; libraryName?: string }) => Promise<User>
  logout: () => void
  setUser: (user: User) => void
  refresh: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

export function isStaffRole(user: User | null | undefined): boolean {
  return user?.role === 'ADMIN' || user?.role === 'LIBRARIAN'
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState<boolean>(() => !!tokenStore.get())

  const logout = useCallback(() => {
    tokenStore.clear()
    setUser(null)
    queryClient.clear()
  }, [queryClient])

  const refresh = useCallback(async () => {
    if (!tokenStore.get()) {
      setLoading(false)
      return
    }
    try {
      setUser(await authApi.me())
    } catch {
      tokenStore.clear()
      setUser(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    setUnauthorizedHandler(() => {
      tokenStore.clear()
      setUser(null)
      queryClient.clear()
      // Paths are relative to the app's base (the site may be served from a sub-folder).
      const base = import.meta.env.BASE_URL.replace(/\/$/, '')
      const path = window.location.pathname.slice(base.length) || '/'
      if (!path.startsWith('/login')) {
        const next = encodeURIComponent(path + window.location.search)
        window.history.pushState({}, '', `${base}/login?next=${next}`)
        window.dispatchEvent(new PopStateEvent('popstate'))
      }
    })
    void refresh()
    return () => setUnauthorizedHandler(null)
  }, [refresh, queryClient])

  const accept = useCallback(
    (res: AuthResponse) => {
      tokenStore.set(res.token)
      queryClient.clear()
      setUser(res.user)
      return res.user
    },
    [queryClient],
  )

  const value = useMemo<AuthState>(
    () => ({
      user,
      loading,
      isStaff: isStaffRole(user),
      isAdmin: user?.role === 'ADMIN',
      login: async (email, password) => accept(await authApi.login(email, password)),
      register: async (body) => accept(await authApi.register(body)),
      setup: async (body) => accept(await authApi.setup(body)),
      logout,
      setUser,
      refresh,
    }),
    [user, loading, accept, logout, refresh],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
