import { useEffect, useRef, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { ChevronDown, ChevronUp, ExternalLink, Radio } from 'lucide-react'
import { Button } from '#/components/ui/button'
import { OnboardingGuard, Protected } from '../hooks/use-auth-guard'
import { ClinicalHeader } from '../components/ClinicalHeader'
import { IntelligencePane } from '../components/IntelligencePane'
import { ClinicalNoteEditor } from '../components/ClinicalNoteEditor'
import {
  useCreateSession,
  useExportSession,
  usePauseSession,
  useProcessSession,
  useTranscribeSessionAsync,
  useResumeSession,
  useSessionPolling,
  useUploadAudio,
  useAudioUrl,
  type DeepgramTokenResponse,
} from '../hooks/use-sessions'
import { api, useToken } from '../lib/api'
import { useQueryClient } from '@tanstack/react-query'
import { queryKeys } from '../lib/query-keys'
import { useUpdateNote, useSoapSuggestion } from '../hooks/use-notes'
import { useCheckAlerts } from '../hooks/use-clinical'
import { useTemplates } from '../hooks/use-templates'
import { useDebouncedCallback } from '../lib/utils'
import { useAudioRecorder } from '../hooks/use-audio-recorder'
import { useDeepgram } from '../hooks/use-deepgram'
import { useLiveClinicalAnalysis } from '@/hooks/useLiveClinicalAnalysis'
import { Sidebar } from '@/components/Sidebar'

const BASE = import.meta.env.VITE_API_BASE_URL ?? ''

export const Route = createFileRoute('/')({
  component: IndexRoute,
})

function IndexRoute() {
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null)
  const [isRecording, setIsRecording] = useState(false)

  const handleSelectSession = (id: string | null) => {
    if (isRecording) return
    setActiveSessionId(id)
  }

  return (
    <Protected>
      <OnboardingGuard>
        <div className="flex flex-1 min-w-0 min-h-0">
          <Sidebar
            activeSessionId={activeSessionId}
            onSelectSession={handleSelectSession}
            isRecording={isRecording}
          />
          <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
            <Workspace
              activeSessionId={activeSessionId}
              onSelectSession={handleSelectSession}
              onRecordingChange={setIsRecording}
              isRecording={isRecording}
            />
          </div>
        </div>
      </OnboardingGuard>
    </Protected>
  )
}

const SectionHeader = ({ title, color }: { title: string; color: string }) => (
  <div className="flex items-center gap-2 mb-3">
    <div className={`w-1 h-4 rounded-full ${color}`}></div>
    <h3 className="text-[10px] font-bold uppercase tracking-[0.2em] text-gray-400">
      {title}
    </h3>
  </div>
)

function Workspace({
  activeSessionId,
  onSelectSession,
  onRecordingChange,
  isRecording: _isRecordingFromParent,
}: {
  activeSessionId: string | null
  onSelectSession: (id: string | null) => void
  onRecordingChange: (recording: boolean) => void
  isRecording: boolean
}) {
  const [sessionError, setSessionError] = useState<string | null>(null)
  const [ghostText, setGhostText] = useState<Record<string, string | undefined>>({})

  const queryClient = useQueryClient()
  const apiToken = useToken()
  const createSession = useCreateSession()
  const exportSession = useExportSession()
  const uploadAudio = useUploadAudio()
  const processSession = useProcessSession()
  const transcribeAsync = useTranscribeSessionAsync()
  const pauseSession = usePauseSession()
  const resumeSession = useResumeSession()

  const sessionQuery = useSessionPolling(activeSessionId ?? '', {
    isProcessMutationPending: processSession.isPending,
  })
  const session = activeSessionId ? sessionQuery.data : undefined

  const { data: templates = [] } = useTemplates()
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null)
  const defaultTemplate = templates.find((t) => t.is_default)
  useEffect(() => {
    if (defaultTemplate && selectedTemplateId === null) {
      setSelectedTemplateId(defaultTemplate.id)
    }
  }, [defaultTemplate?.id])
  const isLoading = activeSessionId ? sessionQuery.isLoading : false
  const isError = activeSessionId ? sessionQuery.isError : false

  const note = session?.clinical_notes

  const updateNote = useUpdateNote()
  const { mutateAsync: getSuggestion } = useSoapSuggestion()
  const checkAlerts = useCheckAlerts()

  const recorder = useAudioRecorder({ targetSampleRate: 16000 })
  useEffect(() => {
    onRecordingChange(recorder.isRecording)
  }, [recorder.isRecording, onRecordingChange])
  const sessionIsRecording = session?.status === 'recording'
  const liveAnalysis = useLiveClinicalAnalysis({
    sessionId: activeSessionId ?? '',
    isRecording: !!sessionIsRecording,
  })
  const deepgram = useDeepgram({
    sessionId: activeSessionId ?? '',
    enabled: recorder.isRecording,
    onFinalSegment: (segment, index) => {
      if (!activeSessionId) return
      liveAnalysis.onFinalSegment(segment, index)
    },
    onUtteranceEnd: () => {
      if (!activeSessionId) return
      liveAnalysis.onUtteranceEnd()
    },
  })

  const isReviewable = session?.status === 'review'
  const isComplete = session?.status === 'complete'
  const isPaused = session?.status === 'paused'
  const isRecording = sessionIsRecording
  const isErrorState = session?.status === 'error' || isError || !!sessionError

  const editorReadOnly = !isReviewable || isComplete

  const clearGhost = (section: 'subjective' | 'objective' | 'assessment' | 'plan') => {
    setGhostText((prev) => ({ ...prev, [section]: undefined }))
  }

  const handleChange = useDebouncedCallback(
    (
      section: 'subjective' | 'objective' | 'assessment' | 'plan',
      html: string,
    ) => {
      if (!note || editorReadOnly) return
      updateNote.mutate(
        { noteId: note.id, [section]: html },
        {
          onSuccess: () => {
            if (activeSessionId) {
              checkAlerts.mutate(activeSessionId)
            }
          },
        }
      )
    },
    1500,
  )

  const handleBlur = useDebouncedCallback(
    async (
      section: 'subjective' | 'objective' | 'assessment' | 'plan',
      text: string,
    ) => {
      if (!activeSessionId || !isReviewable || !text || text.length < 20) return
      try {
        const result = await getSuggestion({
          sessionId: activeSessionId,
          section,
          currentText: text,
        })
        if (result?.suggestion) {
          setGhostText((prev) => ({ ...prev, [section]: result.suggestion }))
        }
      } catch {
        // AI suggestion is best-effort
      }
    },
    800,
  )

  const busy =
    createSession.isPending ||
    uploadAudio.isPending ||
    transcribeAsync.isPending ||
    processSession.isPending ||
    pauseSession.isPending ||
    resumeSession.isPending

  const handleStartNewSession = async () => {
    setSessionError(null)
    try {
      const newSession = await createSession.mutateAsync({
        noteFormat: 'SOAP',
        templateId: selectedTemplateId ?? undefined,
      })
      onSelectSession(newSession.id)
      deepgram.reset()
      recorder.setOnAudioFrame(deepgram.sendAudioFrame)
      // Prefetch Deepgram token so WebSocket connects before first audio frames
      await queryClient.prefetchQuery({
        queryKey: queryKeys.deepgramToken(newSession.id),
        queryFn: () =>
          api<DeepgramTokenResponse>(
            `/sessions/${newSession.id}/deepgram-token`,
          ),
      })
      await recorder.startRecording()
    } catch (err) {
      setSessionError(err instanceof Error ? err.message : 'Gagal memulai sesi')
    }
  }

  const pauseRecording = async () => {
    if (!activeSessionId || !isRecording) return
    setSessionError(null)
    try {
      await pauseSession.mutateAsync(activeSessionId)
      recorder.setOnAudioFrame(null)
      await recorder.pauseRecording()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menjeda sesi'
      setSessionError(msg)
      queryClient.invalidateQueries({ queryKey: queryKeys.session(activeSessionId) })
    }
  }

  const resumeRecording = async () => {
    if (!activeSessionId || !isPaused) return
    setSessionError(null)
    try {
      await resumeSession.mutateAsync(activeSessionId)
      recorder.setOnAudioFrame(deepgram.sendAudioFrame)
      await recorder.resumeRecording()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal melanjutkan sesi'
      setSessionError(msg)
      queryClient.invalidateQueries({ queryKey: queryKeys.session(activeSessionId) })
    }
  }

  const stopRecording = async () => {
    if (!activeSessionId) return
    setSessionError(null)
    recorder.setOnAudioFrame(null)
    const wav = await recorder.stopRecording()
    if (!wav) return

    try {
      await uploadAudio.mutateAsync({
        sessionId: activeSessionId,
        audioBlob: wav,
      })
      // Fire off asynchronous Deepgram transcription using the callback API.
      // This will populate sessions.transcript when Deepgram completes.
      await transcribeAsync.mutateAsync(activeSessionId)
      const pipelinePayload = liveAnalysis.getPipelinePayload()
      await processSession.mutateAsync({
        sessionId: activeSessionId,
        ...pipelinePayload,
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengunggah atau memproses audio'
      setSessionError(msg)
      queryClient.invalidateQueries({ queryKey: queryKeys.session(activeSessionId) })
    }
  }

  const hasSession = !!activeSessionId && !!session

  // Unified SSE stream: live questions + question lifecycle + pipeline progress/error events
  useEffect(() => {
    if (!activeSessionId || !apiToken) return

    const controller = new AbortController()

    const connect = async () => {
      try {
        const res = await fetch(`${BASE}/sessions/${activeSessionId}/stream`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${apiToken}` },
          signal: controller.signal,
        })
        if (!res.ok || !res.body) return

        const reader = res.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        let lastEvent: string | null = null

        // eslint-disable-next-line no-constant-condition
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          const lines = buffer.split('\n')
          buffer = lines.pop() ?? ''
          for (const line of lines) {
            if (line.startsWith('event:')) {
              lastEvent = line.slice(6).trim()
              continue
            }
            if (!line.startsWith('data:')) continue
            const json = line.slice(5).trimStart()
            if (!json) continue
            const eventName = lastEvent || 'message'
            lastEvent = null
            try {
              const payload = JSON.parse(json) as {
                stage?: string
                message?: string
                question?: string
                id?: string
                questionId?: string
                answerSummary?: string
                answerRaw?: string
              }

              if (eventName === 'live-question') {
                if (typeof payload.question === 'string' && payload.question.trim()) {
                  liveAnalysis.onLiveQuestionReceived(
                    payload.question.trim(),
                    payload.id,
                  )
                }
              } else if (eventName === 'question-answered' && payload.questionId) {
                if (payload.answerSummary && payload.answerRaw) {
                  liveAnalysis.onQuestionAnsweredSSE(
                    payload.questionId,
                    payload.answerSummary,
                    payload.answerRaw,
                  )
                }
              } else if (eventName === 'question-unanswered' && payload.questionId) {
                liveAnalysis.onQuestionUnansweredSSE(payload.questionId)
              } else {
                if (payload.stage === 'error') {
                  setSessionError(
                    payload.message ?? 'Pipeline failed. Session can be retried.',
                  )
                }
              }
            } catch {
              // ignore malformed events
            }
          }
        }
      } catch (err) {
        if (!(err instanceof DOMException && err.name === 'AbortError')) {
          // Network or parsing error – non-fatal for UI
        }
      }
    }

    void connect()

    return () => {
      controller.abort()
    }
  }, [activeSessionId, apiToken, liveAnalysis, queryClient])

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <ClinicalHeader
        session={session ?? null}
        isMicRecording={recorder.isRecording}
        isMicPaused={recorder.isPaused}
        durationMs={recorder.durationMs}
        onStopRecording={stopRecording}
        onPauseRecording={pauseRecording}
        onResumeRecording={resumeRecording}
        onStartNewSession={handleStartNewSession}
        busy={busy}
        templates={templates}
        selectedTemplateId={selectedTemplateId}
        onTemplateChange={setSelectedTemplateId}
      />

      <div className="flex-1 flex overflow-hidden p-6 gap-6 min-w-0">
          {/* Left Pane: Intelligence */}
          {hasSession ? (
            <IntelligencePane
              sessionId={activeSessionId}
              assessmentText={note?.assessment ?? ''}
              questions={liveAnalysis.state.questions}
              entities={liveAnalysis.state.entities}
              sessionStatus={session?.status}
              onAskQuestion={liveAnalysis.markQuestionAsked}
              onDismissQuestion={liveAnalysis.markQuestionDismissed}
            />
          ) : (
            <section className="w-5/12 flex flex-col gap-5">
              <div className="flex-1 bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden flex items-center justify-center">
                <div className="text-sm text-gray-500 text-center px-8">
                  Tekan &ldquo;Mulai Rekaman&rdquo; untuk memulai sesi baru.
                </div>
              </div>
            </section>
          )}

          {/* Right Pane: Clinical Record */}
          <section className="w-7/12 flex flex-col gap-6 overflow-hidden">
            <div className="flex items-center justify-between shrink-0">
              {/* <h2 className="text-2xl font-normal tracking-tight text-gray-900">
                Catatan Klinis
              </h2> */}
              {hasSession && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={!isComplete || exportSession.isPending}
                  onClick={() => exportSession.mutate(activeSessionId)}
                  className="text-nala-teal bg-nala-teal/5 hover:bg-nala-teal/10 rounded-xl disabled:bg-gray-100 disabled:text-gray-400"
                  title={
                    isComplete
                      ? 'Ekspor tersedia'
                      : 'Selesaikan sesi untuk ekspor'
                  }
                >
                  <ExternalLink strokeWidth={1.5} className="w-4 h-4" />
                  {exportSession.isPending ? 'Mengekspor...' : 'Ekspor ke EMR'}
                </Button>
              )}
            </div>

            <div
              className="flex-1 bg-white rounded-[2.5rem] border border-gray-100 shadow-sm overflow-y-auto p-10 space-y-10"
              style={{
                scrollbarWidth: 'thin',
                scrollbarColor: '#E5E7EB transparent',
              }}
            >
              {!activeSessionId ? (
                <EmptySOAPSections />
              ) : isLoading ? (
                <div className="text-sm text-gray-500">Memuat sesi…</div>
              ) : isErrorState ? (
                <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                  {sessionError ?? 'Sesi gagal dimuat atau terjadi kesalahan.'}
                  <div className="mt-2">
                    <Button
                      type="button"
                      variant="link"
                      onClick={() => {
                        if (!activeSessionId) {
                          onSelectSession(null)
                          return
                        }
                        setSessionError(null)
                        // If the pipeline failed but the session is still valid, allow retry.
                        if (session?.status === 'error' || sessionError) {
                          const pipelinePayload = liveAnalysis.getPipelinePayload()
                          processSession
                            .mutateAsync({
                              sessionId: activeSessionId,
                              ...pipelinePayload,
                            })
                            .catch((err) => {
                              const msg =
                                err instanceof Error
                                  ? err.message
                                  : 'Gagal memproses ulang sesi'
                              setSessionError(msg)
                            })
                        } else {
                          queryClient.invalidateQueries({
                            queryKey: queryKeys.session(activeSessionId),
                          })
                        }
                      }}
                      className="text-nala-teal p-0 h-auto"
                    >
                      {sessionError || session?.status === 'error' ? 'Coba lagi' : 'Kembali'}
                    </Button>
                  </div>
                </div>
              ) : !session ? (
                <div className="text-sm text-gray-500">
                  Sesi tidak ditemukan.
                </div>
              ) : session.status === 'processing' ? (
                <div className="space-y-3">
                  <div className="text-sm text-gray-500">
                    Memproses audio dan menghasilkan catatan…
                  </div>
                  <div className="h-3 rounded-full bg-gray-100 overflow-hidden">
                    <div className="h-full w-1/2 bg-nala-teal/30 animate-pulse" />
                  </div>
                </div>
              ) : session.status === 'recording' ||
                session.status === 'paused' ? (
                <div className="rounded-2xl border border-gray-200 bg-gray-50 px-5 py-4 text-sm text-gray-700">
                  {session.status === 'recording'
                    ? 'Sedang merekam. Akhiri sesi untuk memproses dan menampilkan catatan.'
                    : 'Sesi dijeda. Lanjutkan atau akhiri sesi untuk memproses.'}
                </div>
              ) : (
                <>
                  {session.audio_path && (
                    <SessionAudioPlayer sessionId={activeSessionId} />
                  )}
                  <section>
                    <SectionHeader title="Subjective" color="bg-nala-mint" />
                    <ClinicalNoteEditor
                      placeholder="Tulis keluhan pasien di sini..."
                      content={note?.subjective ?? ''}
                      readOnly={editorReadOnly}
                      ghostText={ghostText.subjective}
                      onChangeHtml={(html) => {
                        clearGhost('subjective')
                        handleChange('subjective', html)
                      }}
                      onBlurText={(text) => handleBlur('subjective', text)}
                      onAcceptGhost={() => setGhostText((p) => ({ ...p, subjective: undefined }))}
                      onDismissGhost={() => setGhostText((p) => ({ ...p, subjective: undefined }))}
                    />
                  </section>

                  <section>
                    <SectionHeader title="Objective" color="bg-gray-300" />
                    <ClinicalNoteEditor
                      placeholder="Tulis hasil pemeriksaan fisik dan vital sign..."
                      content={note?.objective ?? ''}
                      readOnly={editorReadOnly}
                      ghostText={ghostText.objective}
                      onChangeHtml={(html) => {
                        clearGhost('objective')
                        handleChange('objective', html)
                      }}
                      onBlurText={(text) => handleBlur('objective', text)}
                      onAcceptGhost={() => setGhostText((p) => ({ ...p, objective: undefined }))}
                      onDismissGhost={() => setGhostText((p) => ({ ...p, objective: undefined }))}
                    />
                  </section>

                  <section>
                    <SectionHeader title="Assessment" color="bg-nala-teal" />
                    <ClinicalNoteEditor
                      placeholder="Tulis diagnosa dan analisis klinis..."
                      content={note?.assessment ?? ''}
                      readOnly={editorReadOnly}
                      ghostText={ghostText.assessment}
                      onChangeHtml={(html) => {
                        clearGhost('assessment')
                        handleChange('assessment', html)
                      }}
                      onBlurText={(text) => handleBlur('assessment', text)}
                      onAcceptGhost={() => setGhostText((p) => ({ ...p, assessment: undefined }))}
                      onDismissGhost={() => setGhostText((p) => ({ ...p, assessment: undefined }))}
                    />
                  </section>

                  <section>
                    <SectionHeader title="Plan" color="bg-nala-apricot" />
                    <ClinicalNoteEditor
                      placeholder="Tulis rencana tatalaksana, obat, dan edukasi..."
                      content={note?.plan ?? ''}
                      readOnly={editorReadOnly}
                      ghostText={ghostText.plan}
                      onChangeHtml={(html) => {
                        clearGhost('plan')
                        handleChange('plan', html)
                      }}
                      onBlurText={(text) => handleBlur('plan', text)}
                      onAcceptGhost={() => setGhostText((p) => ({ ...p, plan: undefined }))}
                      onDismissGhost={() => setGhostText((p) => ({ ...p, plan: undefined }))}
                    />
                  </section>
                </>
              )}
            </div>
          </section>
      </div>

      {/* Floating live transcript widget */}
      {(isRecording || isPaused) && (
        <LiveTranscriptWidget
          finalTranscript={deepgram.finalTranscript}
          interimTranscript={deepgram.interimTranscript}
          isConnected={deepgram.isConnected}
          isPaused={!!isPaused}
          error={deepgram.error}
        />
      )}
    </div>
  )
}

function SessionAudioPlayer({ sessionId }: { sessionId: string }) {
  const { data, isLoading, isError } = useAudioUrl(sessionId)

  if (isLoading || isError || !data?.url) return null

  return (
    <div className="rounded-2xl border border-gray-200 bg-gray-50 px-5 py-4">
      <div className="flex items-center gap-3">
        <span className="text-xs font-medium uppercase tracking-widest text-gray-500">
          Rekaman
        </span>
        <audio
          controls
          src={data.url}
          className="flex-1 h-10 max-w-full"
          preload="metadata"
        />
      </div>
    </div>
  )
}

function LiveTranscriptWidget({
  finalTranscript,
  interimTranscript,
  isConnected,
  isPaused,
  error,
}: {
  finalTranscript: string
  interimTranscript: string
  isConnected: boolean
  isPaused: boolean
  error: string | null
}) {
  const [collapsed, setCollapsed] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = scrollRef.current
    if (el && !collapsed) {
      el.scrollTop = el.scrollHeight
    }
  }, [finalTranscript, interimTranscript, collapsed])

  const hasContent = !!finalTranscript || !!interimTranscript

  return (
    <div className="absolute bottom-6 right-6 z-20 w-80 rounded-2xl bg-white/95 backdrop-blur-md border border-gray-200/80 shadow-lg overflow-hidden transition-all duration-200">
      {/* Header — always visible, acts as toggle */}
      <Button
        type="button"
        variant="ghost"
        onClick={() => setCollapsed((v) => !v)}
        className="w-full flex items-center justify-between px-4 py-2.5 hover:bg-gray-50/60 h-auto rounded-none"
      >
        <div className="flex items-center gap-2">
          <Radio
            strokeWidth={1.5}
            className={`w-3.5 h-3.5 ${isConnected ? 'text-emerald-500' : isPaused ? 'text-amber-400' : 'text-gray-300'}`}
          />
          <span className="text-[10px] font-bold uppercase tracking-[0.15em] text-gray-400">
            Transkrip Live
          </span>
          {isPaused && (
            <span className="text-[9px] font-semibold uppercase tracking-widest text-amber-500 bg-amber-50 px-1.5 py-0.5 rounded">
              Dijeda
            </span>
          )}
        </div>
        {collapsed ? (
          <ChevronUp className="w-3.5 h-3.5 text-gray-400" />
        ) : (
          <ChevronDown className="w-3.5 h-3.5 text-gray-400" />
        )}
      </Button>

      {/* Body — collapsible */}
      {!collapsed && (
        <div
          ref={scrollRef}
          className="max-h-48 overflow-y-auto px-4 pb-3 border-t border-gray-100"
          style={{ scrollbarWidth: 'thin', scrollbarColor: '#E5E7EB transparent' }}
        >
          {hasContent ? (
            <p className="text-sm text-gray-700 leading-relaxed whitespace-pre-wrap pt-2.5">
              {finalTranscript}
              {interimTranscript ? (
                <span className="text-gray-400"> {interimTranscript}</span>
              ) : null}
            </p>
          ) : (
            <p className="text-xs text-gray-400 italic pt-2.5">
              Menunggu audio…
            </p>
          )}
          {error && (
            <div className="mt-2 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs text-red-600">
              {error}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function EmptySOAPSections() {
  const sections = [
    { title: 'Subjective', color: 'bg-nala-mint' },
    { title: 'Objective', color: 'bg-gray-300' },
    { title: 'Assessment', color: 'bg-nala-teal' },
    { title: 'Plan', color: 'bg-nala-apricot' },
  ]

  return (
    <>
      {sections.map((s) => (
        <section key={s.title}>
          <div className="flex items-center gap-2 mb-3">
            <div className={`w-1 h-4 rounded-full ${s.color}`}></div>
            <h3 className="text-[10px] font-bold uppercase tracking-[0.2em] text-gray-400">
              {s.title}
            </h3>
          </div>
          <div className="text-sm text-gray-300 italic leading-relaxed min-h-[60px]">
            Mulai sesi rekaman untuk mengisi bagian ini...
          </div>
        </section>
      ))}
    </>
  )
}
