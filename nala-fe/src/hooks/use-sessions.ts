import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, useToken } from '../lib/api'
import { queryKeys } from '../lib/query-keys'
import type { LiveClinicalEntities, TrackedQuestion } from '@/types/liveAnalysis'

const BASE = import.meta.env.VITE_API_BASE_URL ?? ''

export type ClinicalNotes = {
  id: string
  subjective: string | null
  objective: string | null
  assessment: string | null
  plan: string | null
  provider_edited: boolean
  locked: boolean
}

export type CodeSuggestion = {
  id: string
  code: string
  description: string
  probability: number
  status: 'pending' | 'accepted' | 'rejected'
  source: 'ai' | 'provider'
}

export type ClinicalAlert = {
  id: string
  severity: 'critical' | 'high' | 'medium' | 'low'
  category: string
  message: string
  acknowledged: boolean
}

export type SessionReference = {
  id: string
  pmid: string
  title: string | null
  abstract: string | null
  url: string
  published_date: string | null
}

export type Session = {
  id: string
  provider_id: string
  organisation_id: string
  patient_ref: string | null
  status: 'recording' | 'paused' | 'processing' | 'review' | 'complete' | 'error'
  note_format: 'SOAP' | 'DAP' | 'BIRP'
  audio_path: string | null
  transcript?: string | null
  error_message?: string | null
  created_at: string
  clinical_notes?: ClinicalNotes | null
  code_suggestions?: CodeSuggestion[]
  clinical_alerts?: ClinicalAlert[]
  session_references?: SessionReference[]
}

type CreateSessionInput = {
  patientRef?: string
  noteFormat?: 'SOAP' | 'DAP' | 'BIRP'
  templateId?: string
}

export const useCreateSession = () => {
  const token = useToken()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (data: CreateSessionInput) =>
      api<Session>('/sessions', {
        method: 'POST',
        token,
        body: JSON.stringify(data),
      }),
    onSuccess: (newSession) => {
      queryClient.setQueryData(queryKeys.session(newSession.id), newSession)
      queryClient.invalidateQueries({ queryKey: queryKeys.sessions })
    },
  })
}

export const useSessions = () => {
  const token = useToken()

  return useQuery({
    queryKey: queryKeys.sessions,
    queryFn: () => api<Session[]>('/sessions', { token }),
    enabled: !!token,
  })
}

export const useSession = (sessionId: string) => {
  const token = useToken()

  return useQuery({
    queryKey: queryKeys.session(sessionId),
    queryFn: () => api<Session>(`/sessions/${sessionId}`, { token }),
    enabled: !!token && !!sessionId,
  })
}

type UploadAudioInput = {
  sessionId: string
  audioBlob: Blob
}

type UploadAudioResponse = {
  path: string
}

export const useUploadAudio = () => {
  const token = useToken()

  return useMutation({
    mutationFn: async ({
      sessionId,
      audioBlob,
    }: UploadAudioInput): Promise<UploadAudioResponse> => {
      const form = new FormData()
      form.append('file', audioBlob, `chunk-${Date.now()}.wav`)

      const res = await fetch(
        `${import.meta.env.VITE_API_BASE_URL}/sessions/${sessionId}/audio`,
        {
          method: 'POST',
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          body: form,
        },
      )

      if (!res.ok) {
        const body = await res.json()
        throw new Error(body?.error?.message ?? 'Failed to upload audio')
      }

      return res.json()
    },
  })
}

export type DeepgramTokenResponse = {
  token: string
  wsUrl: string
}

export const useDeepgramToken = (
  sessionId: string,
  opts?: { enabled?: boolean },
) => {
  const token = useToken()

  return useQuery({
    queryKey: queryKeys.deepgramToken(sessionId),
    queryFn: () =>
      api<DeepgramTokenResponse>(`/sessions/${sessionId}/deepgram-token`, {
        token,
      }),
    enabled: (opts?.enabled ?? true) && !!token && !!sessionId,
    staleTime: 1000 * 60 * 5,
  })
}

export const useTranscribeSessionAsync = () => {
  const token = useToken()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (sessionId: string) => {
      const res = await fetch(`${BASE}/sessions/${sessionId}/transcribe-async`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      if (!res.ok) {
        const body = await res
          .json()
          .catch(() => ({ error: { message: 'Async transcription failed' } }))
        throw new Error(
          body.error?.message ?? `Async transcription failed: ${res.status}`,
        )
      }
      return res.json() as Promise<{ requestId: string }>
    },
    onSuccess: (_, sessionId) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.session(sessionId) })
    },
  })
}

export const useProcessSession = () => {
  const token = useToken()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (input: {
      sessionId: string
      capturedEntities?: LiveClinicalEntities
      trackedQuestions?: TrackedQuestion[]
      liveQuestionsShown?: string[]
    }) => {
      const {
        sessionId,
        capturedEntities,
        trackedQuestions,
        liveQuestionsShown,
      } = input
      const res = await fetch(`${BASE}/sessions/${sessionId}/process`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          capturedEntities: capturedEntities ?? undefined,
          trackedQuestions: trackedQuestions ?? undefined,
          liveQuestionsShown: liveQuestionsShown ?? [],
        }),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({ error: { message: 'Process failed' } }))
        throw new Error(body.error?.message ?? `Process failed: ${res.status}`)
      }
      queryClient.invalidateQueries({ queryKey: queryKeys.session(sessionId) })
      // Status transitions are observed via useSessionPolling and SSE stream.
      return { status: 'processing' as const }
    },
    onSuccess: (_, { sessionId }) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.session(sessionId) })
    },
  })
}

export const usePauseSession = () => {
  const token = useToken()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (sessionId: string) =>
      api<{ status: 'paused' }>(`/sessions/${sessionId}/pause`, {
        method: 'PATCH',
        token,
      }),
    onSuccess: (_, sessionId) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.session(sessionId) })
    },
  })
}

export const useResumeSession = () => {
  const token = useToken()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (sessionId: string) =>
      api<{ status: 'recording' }>(`/sessions/${sessionId}/resume`, {
        method: 'PATCH',
        token,
      }),
    onSuccess: (_, sessionId) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.session(sessionId) })
    },
  })
}

export const useAudioUrl = (sessionId: string, opts?: { enabled?: boolean }) => {
  const token = useToken()

  return useQuery({
    queryKey: [...queryKeys.session(sessionId), 'audio-url'],
    queryFn: () =>
      api<{ url: string }>(`/sessions/${sessionId}/audio-url`, { token }),
    enabled: (opts?.enabled ?? true) && !!token && !!sessionId,
    staleTime: 1000 * 55, // signed URL expires in 1h, refresh before
  })
}

export const useUpdateSession = () => {
  const token = useToken()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({
      sessionId,
      patient_ref,
    }: {
      sessionId: string
      patient_ref?: string
    }) =>
      api<Session>(`/sessions/${sessionId}`, {
        method: 'PATCH',
        token,
        body: JSON.stringify({ patient_ref }),
      }),
    onSuccess: (_, { sessionId }) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.session(sessionId) })
      queryClient.invalidateQueries({ queryKey: queryKeys.sessions })
    },
  })
}

export const useSessionPolling = (
  sessionId: string,
  opts?: { isProcessMutationPending?: boolean }
) => {
  const token = useToken()

  return useQuery({
    queryKey: queryKeys.session(sessionId),
    queryFn: () => api<Session>(`/sessions/${sessionId}`, { token }),
    refetchInterval: (query) => {
      if (opts?.isProcessMutationPending) return false
      const status = query.state.data?.status
      return status === 'processing' ? 3000 : false
    },
    enabled: !!token && !!sessionId,
  })
}

export type PipelineProgressEvent = {
  stage?: string
  subjective?: string
  objective?: string
  assessment?: string
  plan?: string
  codes?: Array<{ code: string; description: string; probability: number }>
  alerts?: Array<{ category: string; severity: string; message: string }>
}

export const useFinalizeSession = () => {
  const token = useToken()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (sessionId: string) =>
      api(`/sessions/${sessionId}/finalize`, {
        method: 'PATCH',
        token,
      }),
    onSuccess: (_, sessionId) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.session(sessionId) })
    },
  })
}

export const useExportSession = () => {
  const token = useToken()

  return useMutation({
    mutationFn: async (sessionId: string) => {
      const bundle = await api(`/sessions/${sessionId}/export`, { token })
      const blob = new Blob([JSON.stringify(bundle, null, 2)], {
        type: 'application/json',
      })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `nala-session-${sessionId}.fhir.json`
      a.click()
      URL.revokeObjectURL(url)
      return bundle
    },
  })
}

