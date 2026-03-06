import { useCallback, useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { extractVitalsFromSegment } from '@/lib/vitalPatterns'
import type {
  AnalyzePartialRequest,
  AnalyzePartialResponse,
  DetectAnswerRequest,
  DetectAnswerResponse,
  ExtractEntitiesRequest,
  ExtractEntitiesResponse,
  LiveAnalysisState,
  LiveClinicalEntities,
  TrackedQuestion,
} from '@/types/liveAnalysis'
import { EMPTY_ENTITIES } from '@/types/liveAnalysis'
import { api, useToken } from '@/lib/api'

const ENTITY_EXTRACTION_INTERVAL = 4 // every N new segments
const MIN_NEW_CHARS_FOR_QUESTIONS = 150
const PAUSE_DEBOUNCE_MS = 500 // ignore pauses within 500ms of each other

interface UseLiveClinicalAnalysisProps {
  sessionId: string
  isRecording: boolean
}

export function useLiveClinicalAnalysis({
  sessionId,
  isRecording,
}: UseLiveClinicalAnalysisProps) {
  const apiToken = useToken()

  const [state, setState] = useState<LiveAnalysisState>({
    entities: EMPTY_ENTITIES,
    entitySegmentCursor: 0,
    questions: [],
    questionTranscriptCursor: 0,
    questionGenerationInFlight: false,
    lastPauseTriggerAt: 0,
    lastTimerTriggerAt: 0,
  })

  const stateRef = useRef(state)
  stateRef.current = state

  const questionInFlightRef = useRef(false)
  const segmentsRef = useRef<string[]>([])
  const fullTranscriptRef = useRef('')

  const extractEntitiesMutation = useMutation({
    mutationKey: ['live-analysis', 'extract-entities', sessionId],
    mutationFn: async (payload: ExtractEntitiesRequest) => {
      return api<ExtractEntitiesResponse>(`/sessions/${sessionId}/extract-entities`, {
        method: 'POST',
        token: apiToken,
        body: JSON.stringify(payload),
      })
    },
    retry: false,
  })

  const analyzePartialMutation = useMutation({
    mutationKey: ['live-analysis', 'analyze-partial', sessionId],
    mutationFn: async (payload: AnalyzePartialRequest) => {
      return api<AnalyzePartialResponse>(`/sessions/${sessionId}/analyze-partial`, {
        method: 'POST',
        token: apiToken,
        body: JSON.stringify(payload),
      })
    },
    retry: false,
  })

  const detectAnswerMutation = useMutation({
    mutationKey: ['live-analysis', 'detect-answer', sessionId],
    mutationFn: async (payload: DetectAnswerRequest) => {
      return api<DetectAnswerResponse>(`/sessions/${sessionId}/detect-answer`, {
        method: 'POST',
        token: apiToken,
        body: JSON.stringify(payload),
      })
    },
    retry: false,
  })

  // ── Called on every Deepgram FINAL segment ──────────────────────────────────
  const onFinalSegment = useCallback(
    (segment: string, segmentIndex: number) => {
      if (!sessionId) return
      segmentsRef.current.push(segment)
      fullTranscriptRef.current += (fullTranscriptRef.current ? ' ' : '') + segment

      const vitalsDelta = extractVitalsFromSegment(
        segment,
        segmentIndex,
        stateRef.current.entities,
      )

      if (Object.keys(vitalsDelta).length > 0) {
        setState((prev) => ({
          ...prev,
          entities: {
            ...prev.entities,
            vitals: { ...prev.entities.vitals, ...vitalsDelta },
          },
        }))
      }

      const newSegmentsSinceCursor =
        segmentIndex - stateRef.current.entitySegmentCursor + 1
      if (newSegmentsSinceCursor >= ENTITY_EXTRACTION_INTERVAL) {
        void triggerEntityExtraction(segmentIndex)
      }

      const askedQuestions = stateRef.current.questions.filter(
        (q) => q.status === 'asked',
      )
      for (const question of askedQuestions) {
        void triggerAnswerDetection(question, segment, segmentIndex)
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sessionId],
  )

  // ── Called when Deepgram detects utterance_end (pause) ──────────────────────
  const onUtteranceEnd = useCallback(() => {
    const now = Date.now()
    if (now - stateRef.current.lastPauseTriggerAt < PAUSE_DEBOUNCE_MS) return
    setState((prev) => ({ ...prev, lastPauseTriggerAt: now }))
    void triggerQuestionGeneration()
  }, [])

  // ── Tier 2 entity extraction ─────────────────────────────────────────────────
  const triggerEntityExtraction = useCallback(
    async (upToSegmentIndex: number) => {
      if (!sessionId) return
      const cursor = stateRef.current.entitySegmentCursor
      const newSegments = segmentsRef.current.slice(cursor)
      if (newSegments.length === 0) return

      try {
        const { entityDelta } = await extractEntitiesMutation.mutateAsync({
          newSegments,
          currentEntities: stateRef.current.entities,
          segmentStartIndex: cursor,
        })

        setState((prev) => ({
          ...prev,
          entitySegmentCursor: upToSegmentIndex + 1,
          entities: mergeEntities(prev.entities, entityDelta),
        }))
      } catch {
        // best effort
      }
    },
    [extractEntitiesMutation, sessionId],
  )

  // ── Question generation ──────────────────────────────────────────────────────
  const triggerQuestionGeneration = useCallback(async () => {
    if (questionInFlightRef.current) return
    if (!isRecording || !sessionId) return

    const fullTranscript = fullTranscriptRef.current
    const cursor = stateRef.current.questionTranscriptCursor
    const newContent = fullTranscript.slice(cursor)

    if (newContent.trim().length < MIN_NEW_CHARS_FOR_QUESTIONS) return

    questionInFlightRef.current = true
    setState((prev) => ({ ...prev, questionGenerationInFlight: true }))

    try {
      const shownQuestions = stateRef.current.questions
        .filter((q) => q.status !== 'dismissed')
        .map((q) => q.text)

      const { newAnalyzedUpTo } = await analyzePartialMutation.mutateAsync({
        newContent,
        capturedEntities: stateRef.current.entities,
        shownQuestions,
        analyzedUpTo: cursor,
      })

      setState((prev) => ({
        ...prev,
        questionTranscriptCursor: newAnalyzedUpTo,
        questionGenerationInFlight: false,
        lastTimerTriggerAt: Date.now(),
      }))
    } catch {
      setState((prev) => ({ ...prev, questionGenerationInFlight: false }))
    } finally {
      questionInFlightRef.current = false
    }
  }, [analyzePartialMutation, isRecording, sessionId])

  // ── Answer detection ─────────────────────────────────────────────────────────
  const triggerAnswerDetection = useCallback(
    async (question: TrackedQuestion, newSegment: string, segmentIndex: number) => {
      if (!sessionId) return

      const fullTranscript = fullTranscriptRef.current
      const transcriptWindow = fullTranscript.slice(-300)

      try {
        const { answered, answerSummary, answerRaw } =
          await detectAnswerMutation.mutateAsync({
            question: {
              ...question,
              segmentsWatchedForAnswer:
                segmentIndex - (question.askedAtSegment ?? 0),
            },
            newSegmentText: newSegment,
            transcriptWindow,
          })

        if (answered) {
          setState((prev) => ({
            ...prev,
            questions: prev.questions.map((q) =>
              q.id === question.id
                ? {
                    ...q,
                    status: 'answered',
                    answerSummary,
                    answerRaw,
                    answeredAtOffset: fullTranscript.length,
                  }
                : q,
            ),
          }))
        } else {
          setState((prev) => ({
            ...prev,
            questions: prev.questions.map((q) =>
              q.id === question.id
                ? {
                    ...q,
                    segmentsWatchedForAnswer: q.segmentsWatchedForAnswer + 1,
                  }
                : q,
            ),
          }))
        }
      } catch {
        // best effort
      }
    },
    [detectAnswerMutation, sessionId],
  )

  // ── Question action handlers (called from UI) ───────────────────────────────
  const markQuestionAsked = useCallback((questionId: string) => {
    const segmentIndex = segmentsRef.current.length - 1
    const charOffset = fullTranscriptRef.current.length

    setState((prev) => ({
      ...prev,
      questions: prev.questions.map((q) =>
        q.id === questionId
          ? {
              ...q,
              status: 'asked',
              askedAtOffset: charOffset,
              askedAtSegment: segmentIndex,
            }
          : q,
      ),
    }))
  }, [])

  const markQuestionDismissed = useCallback((questionId: string) => {
    setState((prev) => ({
      ...prev,
      questions: prev.questions.map((q) =>
        q.id === questionId ? { ...q, status: 'dismissed' } : q,
      ),
    }))
  }, [])

  // ── SSE event handlers ──────────────────────────────────────────────────────
  const onLiveQuestionReceived = useCallback((question: string, id?: string) => {
    const newQuestion: TrackedQuestion = {
      id:
        id ??
        (typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2)}`),
      text: question,
      status: 'shown',
      surfacedAtOffset: fullTranscriptRef.current.length,
      surfacedAtSegment: segmentsRef.current.length - 1,
      segmentsWatchedForAnswer: 0,
    }
    setState((prev) => ({ ...prev, questions: [...prev.questions, newQuestion] }))
  }, [])

  const onQuestionAnsweredSSE = useCallback(
    (questionId: string, answerSummary: string, answerRaw: string) => {
      setState((prev) => ({
        ...prev,
        questions: prev.questions.map((q) =>
          q.id === questionId
            ? { ...q, status: 'answered', answerSummary, answerRaw }
            : q,
        ),
      }))
    },
    [],
  )

  const onQuestionUnansweredSSE = useCallback((questionId: string) => {
    setState((prev) => ({
      ...prev,
      questions: prev.questions.map((q) =>
        q.id === questionId ? { ...q, status: 'unanswered' } : q,
      ),
    }))
  }, [])

  // ── Payload for pipeline — everything captured live ─────────────────────────
  const getPipelinePayload = useCallback(() => {
    const current = stateRef.current
    return {
      capturedEntities: current.entities,
      trackedQuestions: current.questions,
      liveQuestionsShown: current.questions
        .filter((q) => q.status !== 'dismissed')
        .map((q) => q.text),
    }
  }, [])

  return {
    state,
    onFinalSegment,
    onUtteranceEnd,
    markQuestionAsked,
    markQuestionDismissed,
    onLiveQuestionReceived,
    onQuestionAnsweredSSE,
    onQuestionUnansweredSSE,
    getPipelinePayload,
    triggerQuestionGeneration,
  }
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function mergeEntities(
  current: LiveClinicalEntities,
  delta: Partial<LiveClinicalEntities>,
): LiveClinicalEntities {
  return {
    ...current,
    vitals: { ...current.vitals, ...(delta.vitals ?? {}) },
    chiefComplaint: delta.chiefComplaint ?? current.chiefComplaint,
    symptoms: [...current.symptoms, ...(delta.symptoms ?? [])],
    medications: [...current.medications, ...(delta.medications ?? [])],
    allergies: [...current.allergies, ...(delta.allergies ?? [])],
    medicalHistory: [...current.medicalHistory, ...(delta.medicalHistory ?? [])],
    socialHistory: { ...current.socialHistory, ...(delta.socialHistory ?? {}) },
  }
}

