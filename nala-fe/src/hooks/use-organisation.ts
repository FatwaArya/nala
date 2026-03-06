import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api, useToken } from '../lib/api'
import { queryKeys } from '../lib/query-keys'

export type Organisation = {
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

export type UpdateOrganisationInput = {
  orgId: string
  name: string
  address: string
  phone: string
  clinicType: 'gp' | 'specialist' | 'hospital' | 'puskesmas'
  bpjsCode?: string
}

export const useUpdateOrganisation = () => {
  const token = useToken()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ orgId, ...payload }: UpdateOrganisationInput) =>
      api<Organisation>(`/organisations/${orgId}`, {
        method: 'PATCH',
        token,
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.provider })
    },
  })
}

