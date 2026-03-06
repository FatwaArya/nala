import {
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { api, useToken } from '../lib/api'
import { queryKeys } from '../lib/query-keys'

export type ClinicalNoteTemplate = {
  id: string
  organisation_id: string
  provider_id: string | null
  name: string
  subjective: string
  objective: string
  assessment: string
  plan: string
  is_default: boolean
  created_at: string
  updated_at: string
}

type CreateTemplateInput = {
  name: string
  subjective?: string
  objective?: string
  assessment?: string
  plan?: string
  isOrgTemplate?: boolean
}

type UpdateTemplateInput = {
  name?: string
  subjective?: string
  objective?: string
  assessment?: string
  plan?: string
}

export const useTemplates = () => {
  const token = useToken()

  return useQuery({
    queryKey: queryKeys.templates,
    queryFn: () => api<ClinicalNoteTemplate[]>('/templates', { token }),
    enabled: !!token,
  })
}

export const useCreateTemplate = () => {
  const token = useToken()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (data: CreateTemplateInput) =>
      api<ClinicalNoteTemplate>('/templates', {
        method: 'POST',
        token,
        body: JSON.stringify({
          name: data.name,
          subjective: data.subjective ?? '',
          objective: data.objective ?? '',
          assessment: data.assessment ?? '',
          plan: data.plan ?? '',
          isOrgTemplate: data.isOrgTemplate ?? false,
        }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.templates })
    },
  })
}

export const useUpdateTemplate = () => {
  const token = useToken()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ id, ...data }: UpdateTemplateInput & { id: string }) =>
      api<ClinicalNoteTemplate>(`/templates/${id}`, {
        method: 'PATCH',
        token,
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.templates })
    },
  })
}

export const useDeleteTemplate = () => {
  const token = useToken()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (id: string) =>
      api<{ deleted: boolean }>(`/templates/${id}`, {
        method: 'DELETE',
        token,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.templates })
    },
  })
}

export const useSetDefaultTemplate = () => {
  const token = useToken()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (id: string) =>
      api<ClinicalNoteTemplate>(`/templates/${id}/default`, {
        method: 'PATCH',
        token,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.templates })
    },
  })
}
