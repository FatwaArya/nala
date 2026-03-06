import { createFileRoute, useRouter } from '@tanstack/react-router'
import { Mail, Building2, Lock } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useLogin, useRegister } from '../hooks/use-auth'
import { Button } from '#/components/ui/button'
import { InputGroup, InputGroupAddon, InputGroupInput } from '#/components/ui/input-group'
import { Label } from '#/components/ui/label'
import { Tabs, TabsList, TabsTrigger } from '#/components/ui/tabs'

export const Route = createFileRoute('/signup')({
  component: SignupPage,
})

function SignupPage() {
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [orgName, setOrgName] = useState('')

  const register = useRegister()
  const login = useLogin()
  const router = useRouter()

  useEffect(() => {
    const data = mode === 'login' ? login.data : register.data
    if (data?.access_token) {
      if (typeof window !== 'undefined') {
        localStorage.setItem('nala_token', data.access_token)
      }
      router.navigate({ to: '/' })
    }
  }, [login.data, register.data, mode, router])

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (mode === 'login') {
      login.mutate({ email, password })
    } else {
      register.mutate({ email, password, orgName })
    }
  }

  const isSubmitting = register.isPending || login.isPending

  return (
    <div className="flex-1 flex items-center justify-center p-8">
      <div className="w-full max-w-md bg-white/90 backdrop-blur-sm rounded-3xl shadow-sm border border-gray-100 px-8 py-10 space-y-8">
        <div className="space-y-2 text-center">
          <h1 className="text-2xl font-semibold tracking-tight text-gray-900">
            {mode === 'login' ? 'Masuk ke Nala' : 'Buat akun Nala'}
          </h1>
          <p className="text-sm text-gray-500">
            Gunakan email dan kata sandi untuk mengakses dashboard klinis Anda.
          </p>
        </div>

        <Tabs value={mode} onValueChange={(v) => setMode(v as 'login' | 'register')}>
          <TabsList className="w-full rounded-full bg-gray-100 p-1 h-auto">
            <TabsTrigger value="login" className="flex-1 rounded-full data-[state=active]:bg-white data-[state=active]:shadow-sm">
              Masuk
            </TabsTrigger>
            <TabsTrigger value="register" className="flex-1 rounded-full data-[state=active]:bg-white data-[state=active]:shadow-sm">
              Daftar
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="email">Email praktik</Label>
              <InputGroup className="rounded-xl h-auto py-0">
                <InputGroupAddon align="inline-start">
                  <Mail className="w-4 h-4" strokeWidth={1.5} />
                </InputGroupAddon>
                <InputGroupInput
                  id="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="dr.ayu@klinik.id"
                  className="py-2.5"
                />
              </InputGroup>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="password">Kata sandi</Label>
              <InputGroup className="rounded-xl h-auto py-0">
                <InputGroupAddon align="inline-start">
                  <Lock className="w-4 h-4" strokeWidth={1.5} />
                </InputGroupAddon>
                <InputGroupInput
                  id="password"
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimal 6 karakter"
                  className="py-2.5"
                />
              </InputGroup>
            </div>

            {mode === 'register' && (
              <div className="space-y-1.5">
                <Label htmlFor="orgName">Nama fasilitas kesehatan</Label>
                <InputGroup className="rounded-xl h-auto py-0">
                  <InputGroupAddon align="inline-start">
                    <Building2 className="w-4 h-4" strokeWidth={1.5} />
                  </InputGroupAddon>
                  <InputGroupInput
                    id="orgName"
                    type="text"
                    required
                    minLength={2}
                    maxLength={120}
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    placeholder="Klinik Sehat"
                    className="py-2.5"
                  />
                </InputGroup>
              </div>
            )}
          </div>

          {mode === 'login' && login.isError && (
            <p className="text-sm text-red-600">
              Email atau kata sandi salah. Silakan coba lagi.
            </p>
          )}

          {mode === 'register' && register.isError && (
            <p className="text-sm text-red-600">
              Gagal membuat akun baru. Silakan periksa data dan coba lagi.
            </p>
          )}

          <Button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-full"
          >
            {isSubmitting
              ? mode === 'login'
                ? 'Memproses...'
                : 'Mendaftarkan...'
              : mode === 'login'
                ? 'Masuk'
                : 'Daftar'}
          </Button>

          <p className="text-[11px] text-gray-400 text-center">
            Dengan melanjutkan, Anda menyetujui penggunaan data Anda sesuai
            kebijakan privasi Nala.
          </p>
        </form>
      </div>
    </div>
  )
}

