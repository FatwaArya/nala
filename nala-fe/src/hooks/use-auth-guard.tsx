import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useRouter } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { TOKEN_KEY, clearTokens } from '../lib/api'

export function useIsAuthenticated() {
  const [isReady, setIsReady] = useState(false)
  const [isAuthenticated, setIsAuthenticated] = useState(false)

  useEffect(() => {
    if (typeof window === 'undefined') return
    const token = localStorage.getItem(TOKEN_KEY)
    setIsAuthenticated(!!token)
    setIsReady(true)
  }, [])

  return { isReady, isAuthenticated }
}

export function useLogout() {
  const router = useRouter()
  const queryClient = useQueryClient()

  return () => {
    clearTokens()
    queryClient.clear()
    router.navigate({ to: '/signup' })
  }
}

interface ProtectedProps {
  children: ReactNode
}

export function Protected({ children }: ProtectedProps) {
  const router = useRouter()
  const { isReady, isAuthenticated } = useIsAuthenticated()

  useEffect(() => {
    if (!isReady) return
    if (!isAuthenticated) {
      router.navigate({ to: '/signup' })
    }
  }, [isReady, isAuthenticated, router])

  if (!isReady || !isAuthenticated) {
    return (
      <div className="flex-1 flex items-center justify-center text-sm text-gray-500">
        Memeriksa sesi Anda...
      </div>
    )
  }

  return <>{children}</>
}

interface OnboardingGuardProps {
  children: ReactNode
}

export function OnboardingGuard({ children }: OnboardingGuardProps) {
  return <>{children}</>
}


