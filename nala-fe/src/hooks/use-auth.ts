import { useMutation } from '@tanstack/react-query'
import { api, setTokens } from '../lib/api'

type RegisterInput = {
  email: string
  password: string
  orgName: string
}

type LoginInput = {
  email: string
  password: string
}

type AuthResponse = {
  access_token: string
  refresh_token?: string
  org_id?: string
}

export const useRegister = () => {
  return useMutation({
    mutationFn: (data: RegisterInput) =>
      api<AuthResponse>('/auth/register', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    onSuccess: (data) => {
      setTokens(data.access_token, data.refresh_token)
    },
  })
}

export const useLogin = () => {
  return useMutation({
    mutationFn: (data: LoginInput) =>
      api<AuthResponse>('/auth/login', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    onSuccess: (data) => {
      setTokens(data.access_token, data.refresh_token)
    },
  })
}


