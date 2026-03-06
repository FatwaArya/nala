import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api, useToken } from '../lib/api'
import { queryKeys } from '../lib/query-keys'
import type { ClinicalNotes } from './use-sessions'

type SoapSection = 'subjective' | 'objective' | 'assessment' | 'plan'

type SoapSuggestionInput = {
  sessionId: string
  section: SoapSection
  currentText: string
}

type SoapSuggestionResponse = {
  suggestion: string
}

export const useSoapSuggestion = () => {
  const token = useToken()

  return useMutation({
    mutationFn: (data: SoapSuggestionInput) =>
      api<SoapSuggestionResponse>('/notes/suggest', {
        method: 'POST',
        token,
        body: JSON.stringify(data),
      }),
  })
}

type UpdateNoteInput = {
  noteId: string
  subjective?: string
  objective?: string
  assessment?: string
  plan?: string
}

export const useUpdateNote = () => {
  const token = useToken()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ noteId, ...data }: UpdateNoteInput) =>
      api<ClinicalNotes>(`/notes/${noteId}`, {
        method: 'PATCH',
        token,
        body: JSON.stringify(data),
      }),
    onSuccess: (_, { noteId }) => {
      // Invalidate all sessions since notes are nested under sessions
      queryClient.invalidateQueries({ queryKey: queryKeys.sessions })
      // Optionally invalidate specific session detail queries if they exist
      queryClient.invalidateQueries({
        predicate: (query) =>
          Array.isArray(query.queryKey) &&
          query.queryKey[0] === queryKeys.sessions[0] &&
          typeof query.queryKey[1] === 'string' &&
          query.queryKey[1] === noteId,
      })
    },
  })
}

