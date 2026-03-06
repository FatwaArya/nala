import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api, useToken } from '../lib/api'
import { queryKeys } from '../lib/query-keys'

type Provider = {
  id: string
  organisation_id: string
  display_name: string
  specialty: string | null
  str_number: string | null
  language: 'id' | 'en'
  role: string
  onboarded_at: string | null
  created_at: string
  organisations: {
    id: string
    name: string
    slug: string
    plan: string
    settings: Record<string, unknown>
    address: string | null
    phone: string | null
    clinic_type: string | null
    bpjs_code: string | null
  }
}

type UpdateProfileInput = {
  displayName: string
  specialty?: string
  strNumber?: string
  language?: 'id' | 'en'
}

export const useProvider = () => {
  const token = useToken()
  return useQuery({
    queryKey: queryKeys.provider,
    queryFn: () => api<Provider>('/providers/me', { token }),
    enabled: !!token,
  })
}

export const useUpdateProfile = () => {
  const token = useToken()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (data: UpdateProfileInput) =>
      api<Provider>('/providers/profile', {
        method: 'POST',
        token,
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.provider })
    },
  })
}

