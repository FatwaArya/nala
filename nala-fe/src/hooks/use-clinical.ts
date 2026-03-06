import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, useToken } from '../lib/api'
import type { ClinicalAlert } from './use-sessions'
import { queryKeys } from '../lib/query-keys'

export type DiagnoseResponseItem = {
  id?: string
  code: string
  description: string
  probability: number
  is_billable: boolean
  status?: 'pending' | 'accepted' | 'rejected'
}

type DiagnoseInput = {
  sessionId: string
  assessmentText: string
}

export const useDiagnose = () => {
  const token = useToken()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ sessionId, assessmentText }: DiagnoseInput) =>
      api<DiagnoseResponseItem[]>('/clinical/diagnose', {
        method: 'POST',
        token,
        body: JSON.stringify({ sessionId, assessmentText }),
      }),
    onSuccess: (_, { sessionId }) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.session(sessionId) })
      queryClient.invalidateQueries({ queryKey: queryKeys.sessions })
    },
  })
}

export const useCheckAlerts = () => {
  const token = useToken()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (sessionId: string) =>
      api<ClinicalAlert[]>('/clinical/alerts', {
        method: 'POST',
        token,
        body: JSON.stringify({ sessionId }),
      }),
    onSuccess: (_, sessionId) => {
      queryClient.invalidateQueries({ queryKey: ['sessions', sessionId] })
    },
  })
}

type AcknowledgeAlertInput = {
  alertId: string
  acknowledged: boolean
}

export const useAcknowledgeAlert = () => {
  const token = useToken()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ alertId, acknowledged }: AcknowledgeAlertInput) =>
      api(`/clinical/alerts/${alertId}`, {
        method: 'PATCH',
        token,
        body: JSON.stringify({ acknowledged }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.sessions })
    },
  })
}

type UpdateCodeSuggestionInput = {
  codeSuggestionId: string
  status: 'accepted' | 'rejected'
}

export const useUpdateCodeSuggestion = () => {
  const token = useToken()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ codeSuggestionId, status }: UpdateCodeSuggestionInput) =>
      api(`/code_suggestions/${codeSuggestionId}`, {
        method: 'PATCH',
        token,
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.sessions })
    },
  })
}

