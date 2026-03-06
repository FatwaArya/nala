import { useCallback, useEffect, useRef, useState } from 'react'

type AudioFrameCallback = (pcm16: Int16Array) => void

type RecorderState = {
  isRecording: boolean
  durationMs: number
}

type RecorderMode = 'idle' | 'recording' | 'paused'

function downsampleFloat32ToInt16(
  input: Float32Array,
  inputSampleRate: number,
  targetSampleRate: number,
): Int16Array {
  if (targetSampleRate === inputSampleRate) {
    const out = new Int16Array(input.length)
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i] ?? 0))
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff
    }
    return out
  }

  const ratio = inputSampleRate / targetSampleRate
  const newLength = Math.floor(input.length / ratio)
  const result = new Int16Array(newLength)

  let offsetResult = 0
  let offsetBuffer = 0
  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.floor((offsetResult + 1) * ratio)
    let accum = 0
    let count = 0
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < input.length; i++) {
      accum += input[i] ?? 0
      count++
    }
    const avg = count > 0 ? accum / count : 0
    const s = Math.max(-1, Math.min(1, avg))
    result[offsetResult] = s < 0 ? s * 0x8000 : s * 0x7fff
    offsetResult++
    offsetBuffer = nextOffsetBuffer
  }

  return result
}

function encodeWav(pcm16: Int16Array, sampleRate: number): Blob {
  const bytesPerSample = 2
  const numChannels = 1
  const blockAlign = numChannels * bytesPerSample
  const byteRate = sampleRate * blockAlign
  const dataSize = pcm16.length * bytesPerSample

  const buffer = new ArrayBuffer(44 + dataSize)
  const view = new DataView(buffer)

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i))
  }

  writeString(0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeString(8, 'WAVE')
  writeString(12, 'fmt ')
  view.setUint32(16, 16, true) // PCM
  view.setUint16(20, 1, true) // audio format = PCM
  view.setUint16(22, numChannels, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, byteRate, true)
  view.setUint16(32, blockAlign, true)
  view.setUint16(34, 16, true) // bits per sample
  writeString(36, 'data')
  view.setUint32(40, dataSize, true)

  let offset = 44
  for (let i = 0; i < pcm16.length; i++, offset += 2) {
    view.setInt16(offset, pcm16[i] ?? 0, true)
  }

  return new Blob([buffer], { type: 'audio/wav' })
}

export function useAudioRecorder(opts?: { targetSampleRate?: number }) {
  const targetSampleRate = opts?.targetSampleRate ?? 16000

  const [state, setState] = useState<RecorderState>({
    isRecording: false,
    durationMs: 0,
  })

  const [mode, setMode] = useState<RecorderMode>('idle')

  const streamRef = useRef<MediaStream | null>(null)
  const audioContextRef = useRef<AudioContext | null>(null)
  const processorRef = useRef<ScriptProcessorNode | null>(null)
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null)
  const startedAtRef = useRef<number | null>(null)
  const durationTimerRef = useRef<number | null>(null)

  const pcmChunksRef = useRef<Int16Array[]>([])
  const onFrameRef = useRef<AudioFrameCallback | null>(null)

  const setOnAudioFrame = useCallback((cb: AudioFrameCallback | null) => {
    onFrameRef.current = cb
  }, [])

  const getStream = useCallback(() => streamRef.current, [])

  const startRecording = useCallback(async () => {
    if (state.isRecording || mode === 'recording') return

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    })

    streamRef.current = stream
    pcmChunksRef.current = []

    const audioContext = new AudioContext()
    audioContextRef.current = audioContext

    const source = audioContext.createMediaStreamSource(stream)
    sourceRef.current = source

    const processor = audioContext.createScriptProcessor(4096, 1, 1)
    processorRef.current = processor

    processor.onaudioprocess = (event) => {
      const input = event.inputBuffer.getChannelData(0)
      const pcm16 = downsampleFloat32ToInt16(input, audioContext.sampleRate, targetSampleRate)
      pcmChunksRef.current.push(pcm16)
      onFrameRef.current?.(pcm16)
    }

    source.connect(processor)
    processor.connect(audioContext.destination)

    startedAtRef.current = Date.now()
    setState({ isRecording: true, durationMs: 0 })
    setMode('recording')

    durationTimerRef.current = window.setInterval(() => {
      const startedAt = startedAtRef.current
      if (!startedAt) return
      setState((s) => (s.isRecording ? { ...s, durationMs: Date.now() - startedAt } : s))
    }, 250)
  }, [mode, state.isRecording, targetSampleRate])

  const pauseRecording = useCallback(async () => {
    if (mode !== 'recording') return

    if (durationTimerRef.current) {
      window.clearInterval(durationTimerRef.current)
      durationTimerRef.current = null
    }

    processorRef.current?.disconnect()
    sourceRef.current?.disconnect()
    processorRef.current = null
    sourceRef.current = null

    const audioContext = audioContextRef.current
    audioContextRef.current = null
    if (audioContext) {
      try {
        await audioContext.close()
      } catch {
        // ignore
      }
    }

    const stream = streamRef.current
    streamRef.current = null
    stream?.getTracks().forEach((t) => t.stop())

    setState((s) => ({ ...s, isRecording: false }))
    setMode('paused')
  }, [mode])

  const resumeRecording = useCallback(async () => {
    if (mode !== 'paused') return

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    })

    streamRef.current = stream

    const audioContext = new AudioContext()
    audioContextRef.current = audioContext

    const source = audioContext.createMediaStreamSource(stream)
    sourceRef.current = source

    const processor = audioContext.createScriptProcessor(4096, 1, 1)
    processorRef.current = processor

    processor.onaudioprocess = (event) => {
      const input = event.inputBuffer.getChannelData(0)
      const pcm16 = downsampleFloat32ToInt16(input, audioContext.sampleRate, targetSampleRate)
      pcmChunksRef.current.push(pcm16)
      onFrameRef.current?.(pcm16)
    }

    source.connect(processor)
    processor.connect(audioContext.destination)

    if (!startedAtRef.current) {
      startedAtRef.current = Date.now()
    }

    setState((s) => ({ ...s, isRecording: true }))

    durationTimerRef.current = window.setInterval(() => {
      const startedAt = startedAtRef.current
      if (!startedAt) return
      setState((s) => (s.isRecording ? { ...s, durationMs: Date.now() - startedAt } : s))
    }, 250)

    setMode('recording')
  }, [mode, targetSampleRate])

  const stopRecording = useCallback(async () => {
    if (!state.isRecording && mode !== 'paused') return null

    if (durationTimerRef.current) {
      window.clearInterval(durationTimerRef.current)
      durationTimerRef.current = null
    }

    processorRef.current?.disconnect()
    sourceRef.current?.disconnect()
    processorRef.current = null
    sourceRef.current = null

    const audioContext = audioContextRef.current
    audioContextRef.current = null
    if (audioContext) {
      try {
        await audioContext.close()
      } catch {
        // ignore
      }
    }

    const stream = streamRef.current
    streamRef.current = null
    stream?.getTracks().forEach((t) => t.stop())

    const chunks = pcmChunksRef.current
    pcmChunksRef.current = []
    startedAtRef.current = null
    setState({ isRecording: false, durationMs: 0 })
    setMode('idle')

    if (chunks.length === 0) return null
    const total = chunks.reduce((acc, c) => acc + c.length, 0)
    const pcm16 = new Int16Array(total)
    let offset = 0
    for (const c of chunks) {
      pcm16.set(c, offset)
      offset += c.length
    }

    return encodeWav(pcm16, targetSampleRate)
  }, [mode, state.isRecording, targetSampleRate])

  useEffect(() => {
    return () => {
      // best-effort cleanup on unmount
      void stopRecording()
    }
  }, [])

  return {
    isRecording: state.isRecording,
    isPaused: mode === 'paused',
    durationMs: state.durationMs,
    getStream,
    setOnAudioFrame,
    startRecording,
    pauseRecording,
    resumeRecording,
    stopRecording,
    targetSampleRate,
  }
}

