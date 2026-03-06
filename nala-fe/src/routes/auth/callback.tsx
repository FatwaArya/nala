import { useEffect } from 'react'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { setTokens } from '../../lib/api'
import { Button } from '#/components/ui/button'

export const Route = createFileRoute('/auth/callback')({
  component: CallbackPage,
})

function CallbackPage() {
  const router = useRouter()
  const search = Route.useSearch()
  const accessToken = search.access_token ?? null
  const refreshToken = search.refresh_token ?? null

  useEffect(() => {
    if (!accessToken) return

    if (typeof window !== 'undefined') {
      setTokens(accessToken, refreshToken || undefined)
    }

    router.navigate({ to: '/' })
  }, [accessToken, refreshToken, router])

  if (!accessToken) {
    return (
      <div className="flex-1 flex items-center justify-center p-8">
        <div className="w-full max-w-md bg-white/90 backdrop-blur-sm rounded-3xl shadow-sm border border-gray-100 px-8 py-10 space-y-6 text-center">
          <h1 className="text-xl font-semibold text-gray-900">
            Link tidak valid
          </h1>
          <p className="text-sm text-gray-600">
            Kami tidak menemukan token akses di link ini. Silakan minta magic
            link baru dan coba lagi.
          </p>
          <Button asChild className="rounded-full">
            <Link to="/signup">Kembali ke halaman masuk</Link>
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex-1 flex items-center justify-center p-8">
      <div className="w-full max-w-md bg-white/90 backdrop-blur-sm rounded-3xl shadow-sm border border-gray-100 px-8 py-10 space-y-4 text-center">
        <h1 className="text-xl font-semibold text-gray-900">
          Mengonfirmasi sesi Anda...
        </h1>
        <p className="text-sm text-gray-600">
          Anda akan segera diarahkan ke dashboard klinis.
        </p>
      </div>
    </div>
  )
}

