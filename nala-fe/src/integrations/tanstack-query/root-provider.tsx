import { useEffect, type ReactNode } from 'react'
import {
  QueryClient,
  QueryClientProvider,
  useQueryClient,
} from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { ApiError, clearTokens, setOnAuthFailure, triggerAuthFailure } from '../../lib/api'

let context:
  | {
      queryClient: QueryClient
    }
  | undefined

export function getContext() {
  if (context) {
    return context
  }

  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: (failureCount, error) => {
          if (error instanceof ApiError) {
            if (error.status === 401 || error.status === 403) return false
          }
          return failureCount < 2
        },
      },
      mutations: {
        onError: (error) => {
          if (error instanceof ApiError) {
            if (error.status === 403) {
              const redirect = error.body.error.redirect
              if (redirect) {
                window.location.href = redirect
              }
            }
            if (error.status === 401) {
              clearTokens()
              triggerAuthFailure()
            }
          }
        },
      },
    },
  })

  context = {
    queryClient,
  }

  return context
}

function AuthFailureHandler() {
  const queryClient = useQueryClient()
  const router = useRouter()

  useEffect(() => {
    setOnAuthFailure(() => {
      clearTokens()
      queryClient.clear()
      router.navigate({ to: '/signup' })
    })
  }, [queryClient, router])

  return null
}

export default function TanStackQueryProvider({
  children,
}: {
  children: ReactNode
}) {
  const { queryClient } = getContext()

  return (
    <QueryClientProvider client={queryClient}>
      <AuthFailureHandler />
      {children}
    </QueryClientProvider>
  )
}

