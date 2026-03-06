import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useDeepgramToken } from './use-sessions'
import { useToken } from '../lib/api'

export type DeepgramSegment = {
  text: string
  isFinal: boolean
  timestampMs: number
}

type UseDeepgramOpts = {
  sessionId: string
  /** Controls the WebSocket connection. Token is always pre-fetched when sessionId is available. */
  enabled?: boolean
  onOpen?: () => void
  onClose?: () => void
  onFinalSegment?: (segmentText: string, segmentIndex: number) => void
  onUtteranceEnd?: () => void
}

export function useDeepgram(opts: UseDeepgramOpts) {
  const { sessionId, enabled = true } = opts

  const tokenQuery = useDeepgramToken(sessionId, { enabled: !!sessionId })
  const data = tokenQuery.data

  const wsRef = useRef<WebSocket | null>(null)
  const keepAliveRef = useRef<number | null>(null)
  const onOpenRef = useRef(opts.onOpen)
  const onCloseRef = useRef(opts.onClose)
  const onFinalSegmentRef = useRef(opts.onFinalSegment)
  const onUtteranceEndRef = useRef(opts.onUtteranceEnd)
  const segmentIndexRef = useRef(0)

  const [isConnected, setIsConnected] = useState(false)
  const [interimTranscript, setInterimTranscript] = useState('')
  const [finalSegments, setFinalSegments] = useState<DeepgramSegment[]>([])
  const [error, setError] = useState<string | null>(null)

  // Live analysis cursor + questions
  const [analyzedUpTo, setAnalyzedUpTo] = useState(0)
  const [shownQuestions, setShownQuestions] = useState<string[]>([])
  const analysisInFlight = useRef(false)

  const apiToken = useToken()

  const wsUrl = data?.wsUrl ?? null
  const token = data?.token ?? null

  useEffect(() => {
    onOpenRef.current = opts.onOpen
    onCloseRef.current = opts.onClose
    onFinalSegmentRef.current = opts.onFinalSegment
    onUtteranceEndRef.current = opts.onUtteranceEnd
  })

  const reset = useCallback(() => {
    setInterimTranscript('')
    setFinalSegments([])
    setError(null)
    segmentIndexRef.current = 0
  }, [])

  // Auto-connect when enabled + token available; auto-disconnect on cleanup or disabled
  useEffect(() => {
    if (!enabled || !wsUrl || !token || !sessionId) return

    setError(null)

    // Temporary JWTs from /auth/grant must use "bearer" subprotocol; API keys use "token"
    const ws = new WebSocket(wsUrl, ['bearer', token])
    ws.binaryType = 'arraybuffer'
    wsRef.current = ws

    ws.onopen = () => {
      setIsConnected(true)
      onOpenRef.current?.()

      keepAliveRef.current = window.setInterval(() => {
        try {
          ws.send(JSON.stringify({ type: 'KeepAlive' }))
        } catch {
          // noop
        }
      }, 5_000)
    }

    ws.onclose = () => {
      setIsConnected(false)
      onCloseRef.current?.()
      if (keepAliveRef.current) {
        window.clearInterval(keepAliveRef.current)
        keepAliveRef.current = null
      }
    }

    ws.onerror = () => {
      setError('Deepgram websocket error')
    }

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(typeof event.data === 'string' ? event.data : '')

        if (msg?.type === 'UtteranceEnd') {
          onUtteranceEndRef.current?.()
          return
        }

        const alt = msg?.channel?.alternatives?.[0]
        const transcript = (alt?.transcript ?? '') as string
        const isFinal = Boolean(msg?.is_final)
        const speechFinal = Boolean(msg?.speech_final)

        if (!transcript) return

        if (isFinal || speechFinal) {
          const segmentIndex = segmentIndexRef.current++
          setFinalSegments((prev) => [
            ...prev,
            { text: transcript, isFinal: true, timestampMs: Date.now() },
          ])
          onFinalSegmentRef.current?.(transcript, segmentIndex)
          setInterimTranscript('')
        } else {
          setInterimTranscript(transcript)
        }
      } catch {
        // ignore non-transcript events
      }
    }

    return () => {
      if (keepAliveRef.current) {
        window.clearInterval(keepAliveRef.current)
        keepAliveRef.current = null
      }
      wsRef.current = null
      try {
        ws.close()
      } catch {
        // noop
      }
    }
  }, [enabled, wsUrl, token, sessionId])

  const sendAudioFrame = useCallback((pcm16: Int16Array) => {
    const ws = wsRef.current
    if (!ws || ws.readyState !== WebSocket.OPEN) return

    const ab = pcm16.buffer.slice(
      pcm16.byteOffset,
      pcm16.byteOffset + pcm16.byteLength,
    )
    ws.send(ab)
  }, [])

  const finalTranscript = useMemo(
    () => finalSegments.map((s) => s.text).join(' ').trim(),
    [finalSegments],
  )

  const doAnalysis = useCallback(async () => {
    if (!sessionId) return
    const BASE = import.meta.env.VITE_API_BASE_URL ?? ''
    const fullTranscript = [...finalSegments.map((s) => s.text), interimTranscript]
      .join(' ')
      .trim()
    if (!fullTranscript) return

    try {
      const res = await fetch(`${BASE}/sessions/${sessionId}/analyze-partial`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(apiToken ? { Authorization: `Bearer ${apiToken}` } : {}),
        },
        body: JSON.stringify({
          transcript: fullTranscript,
          analyzedUpTo,
          shownQuestions,
        }),
      })
      if (!res.ok) return
      const data = (await res.json()) as {
        question: string | null
        newAnalyzedUpTo: number
      }
      setAnalyzedUpTo(data.newAnalyzedUpTo ?? fullTranscript.length)
      // shownQuestions is updated when we receive SSE "live-question" events
    } catch {
      // best-effort; ignore errors
    }
  }, [sessionId, finalSegments, interimTranscript, analyzedUpTo, shownQuestions, apiToken])

  const triggerLiveAnalysis = useCallback(async () => {
    if (analysisInFlight.current) return
    analysisInFlight.current = true
    try {
      await doAnalysis()
    } finally {
      analysisInFlight.current = false
    }
  }, [doAnalysis])

  const addShownQuestion = useCallback((question: string) => {
    setShownQuestions((prev) => (prev.includes(question) ? prev : [...prev, question]))
  }, [])

  return {
    tokenQuery,
    isConnected,
    error,
    interimTranscript,
    finalSegments,
    finalTranscript,
    wsUrl,
    reset,
    sendAudioFrame,
    triggerLiveAnalysis,
    analyzedUpTo,
    shownQuestions,
    addShownQuestion,
  }
}
