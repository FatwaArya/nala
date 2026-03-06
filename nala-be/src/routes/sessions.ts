import { Hono } from 'hono'
import { Effect } from 'effect'
import { runHandler } from '../lib/run-handler'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3'
import { Supabase, SupabaseAdmin, SupabaseLive } from '../services/Supabase'
import { DBError, ValidationError } from '../errors'
import { createPipeline } from '../pipeline/graph'
import { auditLog } from '../lib/audit'
import { streamSSE } from 'hono/streaming'
import { logger } from '../lib/logger'
import { grantLiveToken, transcribe as transcribeEffect, transcribeWithCallback } from '../services/deepgram'
import * as llm from '../services/llm'
import {
  EMPTY_ENTITIES,
  type AnalyzePartialRequest,
  type DetectAnswerRequest,
  type ExtractEntitiesRequest,
  type LiveClinicalEntities,
  type TrackedQuestion,
} from '../pipeline/liveAnalysis'

const CreateSessionSchema = z.object({
  patientRef: z.string().optional(),
  noteFormat: z.enum(['SOAP', 'DAP', 'BIRP']).default('SOAP'),
  templateId: z.string().uuid().optional(),
})

type Env = {
  Bindings: {
    LANGGRAPH_API_URL: string
    LANGCHAIN_API_KEY: string
    LANGCHAIN_MODEL?: string
    SUPABASE_URL: string
    SUPABASE_ANON_KEY: string
    SUPABASE_SERVICE_ROLE_KEY: string
    DEEPGRAM_API_KEY: string
    DEEPGRAM_CALLBACK_SECRET?: string
    S3_ENDPOINT?: string
    S3_REGION?: string
    S3_ACCESS_KEY_ID?: string
    S3_SECRET_ACCESS_KEY?: string
    S3_BUCKET?: string
  }
  Variables: {
    provider: any
  }
}

export const sessions = new Hono<Env>()

const sessionStreams = new Map<string, any>()

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

// Deepgram token vending (browser auth via Sec-WebSocket-Protocol)
sessions.get('/:id/deepgram-token', async (c) => {
  const sessionId = c.req.param('id')
  const provider = c.get('provider')

  if (!c.env.DEEPGRAM_API_KEY) {
    logger.error('sessions.deepgram-token.missing-api-key', {
      hasKey: !!c.env.DEEPGRAM_API_KEY,
    })
    return c.json(
      { error: new DBError({ message: 'Deepgram API key not configured' }) },
      500,
    )
  }

  const program = Effect.gen(function* () {
    const supabaseAdmin = yield* SupabaseAdmin

    const { data: session, error } = yield* Effect.tryPromise({
      try: () => supabaseAdmin
        .from('sessions')
        .select('id, organisation_id')
        .eq('id', sessionId)
        .single(),
      catch: (e) => new DBError({ message: String(e) })
    })

    if (error || !session) {
      return yield* Effect.fail(new ValidationError({ field: 'id', message: 'Session not found' }))
    }

    if ((session as any).organisation_id !== provider.organisation_id) {
      return yield* Effect.fail(new ValidationError({ field: 'id', message: 'Session not found' }))
    }

    const wsUrl = new URL('wss://api.deepgram.com/v1/listen')
    // nova-2-medical has no live streaming; nova-3-medical is English-only. Use nova-2 for Indonesian.
    wsUrl.searchParams.set('model', 'nova-3')
    wsUrl.searchParams.set('language', 'id')
    wsUrl.searchParams.set('smart_format', 'true')
    wsUrl.searchParams.set('punctuate', 'true')
    wsUrl.searchParams.set('interim_results', 'true')
    wsUrl.searchParams.set('encoding', 'linear16')
    wsUrl.searchParams.set('sample_rate', '16000')
    wsUrl.searchParams.set('channels', '1')

    const token = yield* grantLiveToken(c.env.DEEPGRAM_API_KEY, 3600)

    return {
      token,
      wsUrl: wsUrl.toString(),
    }
  }).pipe(
    Effect.provide(
      SupabaseLive({
        url: c.env.SUPABASE_URL,
        key: c.env.SUPABASE_ANON_KEY,
        adminKey: c.env.SUPABASE_SERVICE_ROLE_KEY,
      }),
    ),
  )
  return runHandler(c, program)
})

// Deepgram callback endpoint for asynchronous prerecorded transcription
// Deepgram will POST results here when called with a `callback` URL.
sessions.post('/deepgram/callback', async (c) => {
  const url = new URL(c.req.url)
  const sessionId = url.searchParams.get('session_id')
  const secret = url.searchParams.get('secret')

  if (!sessionId) {
    logger.warn('deepgram.callback.missing-session-id', {})
    // Return 200 so Deepgram does not retry indefinitely for malformed URLs
    return c.json({ error: 'missing session_id' }, 200)
  }

  const configuredSecret = c.env.DEEPGRAM_CALLBACK_SECRET
  if (configuredSecret && secret !== configuredSecret) {
    logger.warn('deepgram.callback.invalid-secret', { sessionId })
    return c.json({ error: 'unauthorized' }, 401)
  }

  let payload: any
  try {
    payload = await c.req.json()
  } catch (err) {
    logger.error('deepgram.callback.invalid-json', {
      sessionId,
      error: String(err),
    })
    // Malformed body – no point retrying.
    return c.json({ error: 'invalid json' }, 200)
  }

  logger.info('deepgram.callback.received', {
    sessionId,
    requestId: payload?.request_id,
  })

  const program = Effect.gen(function* () {
    const supabaseAdmin = yield* SupabaseAdmin

    const { data: session, error: sessionError } = yield* Effect.tryPromise({
      try: () => supabaseAdmin
        .from('sessions')
        .select('id')
        .eq('id', sessionId)
        .single(),
      catch: (e) => new DBError({ message: String(e) })
    })
    if (sessionError || !session) {
      return yield* Effect.fail(
        new ValidationError({ field: 'session_id', message: 'Session not found' }),
      )
    }

    const utterances =
      (payload?.results as {
        utterances?: Array<{ speaker: number; transcript: string }>
      } | null | undefined)?.utterances ?? []

    let transcript: string =
      Array.isArray(utterances) && utterances.length > 0
        ? utterances
            .map((u) => `[Speaker ${u.speaker}]: ${u.transcript}`)
            .join('\n')
        : payload?.results?.channels?.[0]?.alternatives?.[0]?.transcript ??
          ''

    transcript = transcript.trim()

    if (!transcript) {
      logger.warn('deepgram.callback.empty-transcript', { sessionId })
      // Accept the callback but do not update anything; avoid retries.
      return { updated: false }
    }

    const { error: updateError } = yield* Effect.tryPromise({
      try: () => supabaseAdmin
        .from('sessions')
        .update({ transcript })
        .eq('id', sessionId),
      catch: (e) => new DBError({ message: String(e) })
    })
    if (updateError) {
      return yield* Effect.fail(new DBError({ message: updateError.message }))
    }

    return { updated: true }
  }).pipe(
    Effect.provide(
      SupabaseLive({
        url: c.env.SUPABASE_URL,
        key: c.env.SUPABASE_ANON_KEY,
        adminKey: c.env.SUPABASE_SERVICE_ROLE_KEY,
      }),
    ),
  )
  return runHandler(c, program)
})

// 1. Create a new clinical session
sessions.post('/', zValidator('json', CreateSessionSchema), async (c) => {
  const provider = c.get('provider')
  const { patientRef, noteFormat, templateId } = c.req.valid('json')

  const program = Effect.gen(function* () {
    const supabaseAdmin = yield* SupabaseAdmin

    let template: { subjective: string; objective: string; assessment: string; plan: string } | null = null
    if (templateId) {
      const { data: t, error: tErr } = yield* Effect.tryPromise({
      try: () => supabaseAdmin
          .from('clinical_note_templates')
          .select('subjective, objective, assessment, plan')
          .eq('id', templateId)
          .eq('organisation_id', provider.organisation_id)
          .or(`provider_id.is.null,provider_id.eq.${provider.id}`)
          .single(),
      catch: (e) => new DBError({ message: String(e) })
    })
      if (tErr || !t) {
        return yield* Effect.fail(new ValidationError({ field: 'templateId', message: 'Template not found or not accessible' }))
      }
      template = t as { subjective: string; objective: string; assessment: string; plan: string }
    }

    const { data: session, error } = yield* Effect.tryPromise({
      try: () => supabaseAdmin.from('sessions').insert({
        provider_id: provider.id,
        organisation_id: provider.organisation_id,
        patient_ref: patientRef,
        note_format: noteFormat,
        template_id: templateId ?? null,
        status: 'recording'
      }).select().single(),
      catch: (e) => new DBError({ message: String(e) })
    })

    if (error) return yield* Effect.fail(new DBError({ message: error.message }))

    if (template) {
      const { error: noteErr } = yield* Effect.tryPromise({
      try: () => supabaseAdmin.from('clinical_notes').insert({
          session_id: session.id,
          subjective: template!.subjective ?? '',
          objective: template!.objective ?? '',
          assessment: template!.assessment ?? '',
          plan: template!.plan ?? '',
        }),
      catch: (e) => new DBError({ message: String(e) }) })
      if (noteErr) {
        // Log but don't fail - pipeline may still create note
        logger.warn('sessions.create.note_from_template_failed', { sessionId: session.id, error: noteErr.message })
      }
    }

    return session
  }).pipe(
    Effect.provide(SupabaseLive({
      url: c.env.SUPABASE_URL,
      key: c.env.SUPABASE_ANON_KEY,
      adminKey: c.env.SUPABASE_SERVICE_ROLE_KEY,
    }))
  )
  return runHandler(c, program)
})

// 1b. Pause session (recording -> paused)
sessions.patch('/:id/pause', async (c) => {
  const sessionId = c.req.param('id')
  const provider = c.get('provider')

  const program = Effect.gen(function* () {
    const supabaseAdmin = yield* SupabaseAdmin

    const { data: session, error } = yield* Effect.tryPromise({
      try: () => supabaseAdmin
        .from('sessions')
        .select('id, status, organisation_id')
        .eq('id', sessionId)
        .eq('organisation_id', provider.organisation_id)
        .single(),
      catch: (e) => new DBError({ message: String(e) })
    })
    if (error || !session) {
      return yield* Effect.fail(new ValidationError({ field: 'id', message: 'Session not found' }))
    }
    if ((session as any).status !== 'recording') {
      return yield* Effect.fail(
        new ValidationError({ field: 'status', message: 'Only recording sessions can be paused' }),
      )
    }

    const { error: updateError } = yield* Effect.tryPromise({
      try: () => supabaseAdmin
        .from('sessions')
        .update({ status: 'paused' })
        .eq('id', sessionId),
      catch: (e) => new DBError({ message: String(e) })
    })
    if (updateError) return yield* Effect.fail(new DBError({ message: updateError.message }))

    yield* auditLog(provider.id, 'session.paused', `sessions/${sessionId}`)

    return { status: 'paused' as const }
  }).pipe(
    Effect.provide(
      SupabaseLive({
        url: c.env.SUPABASE_URL,
        key: c.env.SUPABASE_ANON_KEY,
        adminKey: c.env.SUPABASE_SERVICE_ROLE_KEY,
      }),
    ),
  )
  return runHandler(c, program)
})

// 1c. Resume session (paused -> recording)
sessions.patch('/:id/resume', async (c) => {
  const sessionId = c.req.param('id')
  const provider = c.get('provider')

  const program = Effect.gen(function* () {
    const supabaseAdmin = yield* SupabaseAdmin

    const { data: session, error } = yield* Effect.tryPromise({
      try: () => supabaseAdmin
        .from('sessions')
        .select('id, status, organisation_id')
        .eq('id', sessionId)
        .eq('organisation_id', provider.organisation_id)
        .single(),
      catch: (e) => new DBError({ message: String(e) })
    })
    if (error || !session) {
      return yield* Effect.fail(new ValidationError({ field: 'id', message: 'Session not found' }))
    }
    if ((session as any).status !== 'paused') {
      return yield* Effect.fail(
        new ValidationError({ field: 'status', message: 'Only paused sessions can be resumed' }),
      )
    }

    const { error: updateError } = yield* Effect.tryPromise({
      try: () => supabaseAdmin
        .from('sessions')
        .update({ status: 'recording' })
        .eq('id', sessionId),
      catch: (e) => new DBError({ message: String(e) })
    })
    if (updateError) return yield* Effect.fail(new DBError({ message: updateError.message }))

    yield* auditLog(provider.id, 'session.resumed', `sessions/${sessionId}`)

    return { status: 'recording' as const }
  }).pipe(
    Effect.provide(
      SupabaseLive({
        url: c.env.SUPABASE_URL,
        key: c.env.SUPABASE_ANON_KEY,
        adminKey: c.env.SUPABASE_SERVICE_ROLE_KEY,
      }),
    ),
  )
  return runHandler(c, program)
})

// 2. Upload audio chunk to S3-compatible storage (Supabase Storage) or fallback to Supabase REST
sessions.post('/:id/audio', async (c) => {
  const sessionId = c.req.param('id')
  const provider = c.get('provider')
  const body = await c.req.parseBody()
  const file = body['file'] as File

  if (!file) return c.json({ error: 'No file uploaded' }, 400)

  const useS3 =
    c.env.S3_ENDPOINT &&
    c.env.S3_ACCESS_KEY_ID &&
    c.env.S3_SECRET_ACCESS_KEY &&
    c.env.S3_BUCKET

  const program = Effect.gen(function* () {
    const supabaseAdmin = yield* SupabaseAdmin

    const { data: session, error: sessionError } = yield* Effect.tryPromise({
      try: () => supabaseAdmin.from('sessions')
        .select('id, organisation_id')
        .eq('id', sessionId)
        .single(),
      catch: (e) => new DBError({ message: String(e) })
    })
    if (sessionError || !session || (session as { organisation_id?: string }).organisation_id !== provider.organisation_id) {
      return yield* Effect.fail(new ValidationError({ field: 'id', message: 'Session not found' }))
    }

    const filePath = `${provider.organisation_id}/${sessionId}/${Date.now()}.wav`

    if (useS3) {
      const s3 = new S3Client({
        endpoint: c.env.S3_ENDPOINT!,
        region: c.env.S3_REGION || 'ap-southeast-1',
        credentials: {
          accessKeyId: c.env.S3_ACCESS_KEY_ID!,
          secretAccessKey: c.env.S3_SECRET_ACCESS_KEY!,
        },
        forcePathStyle: true,
      })

      const buffer = yield* Effect.tryPromise({
      try: () => file.arrayBuffer(),
      catch: (e) => new DBError({ message: String(e) })
      })

      yield* Effect.tryPromise({ try: () => s3.send(new PutObjectCommand({ Bucket: c.env.S3_BUCKET, Key: filePath, Body: new Uint8Array(buffer), ContentType: file.type || 'audio/wav' })), catch: (e) => new DBError({ message: String(e) }) })
    } else {
      const { data, error } = yield* Effect.tryPromise({
      try: () => supabaseAdmin.storage
          .from('clinical-audio')
          .upload(filePath, file, { contentType: file.type, upsert: true }),
      catch: (e) => new DBError({ message: String(e) })
    })
      if (error) return yield* Effect.fail(new DBError({ message: error.message }))
      // data.path equals filePath
    }

    yield* Effect.tryPromise({
      try: () => supabaseAdmin.from('sessions').update({ audio_path: filePath }).eq('id', sessionId),
      catch: (e) => new DBError({ message: String(e) })
    })

    return { path: filePath }
  }).pipe(
    Effect.provide(
      SupabaseLive({
        url: c.env.SUPABASE_URL,
        key: c.env.SUPABASE_ANON_KEY,
        adminKey: c.env.SUPABASE_SERVICE_ROLE_KEY,
      }),
    ),
  )
  return runHandler(c, program)
})

// 3. List provider's sessions
sessions.get('/', async (c) => {
  const provider = c.get('provider')

  logger.debug('sessions.list.providerContext', {
    hasProvider: !!provider,
    providerId: provider?.id,
    organisationId: provider?.organisation_id,
  })

  const program = Effect.gen(function* () {
    const supabaseAdmin = yield* SupabaseAdmin
    const { data, error } = yield* Effect.tryPromise({
      try: () => supabaseAdmin.from('sessions')
        .select('*, clinical_notes(*)')
        .eq('organisation_id', provider.organisation_id)
        .order('created_at', { ascending: false }),
      catch: (e) => new DBError({ message: String(e) })
    })
    if (error) return yield* Effect.fail(new DBError({ message: error.message }))
    return data
  }).pipe(
    Effect.provide(SupabaseLive({
      url: c.env.SUPABASE_URL,
      key: c.env.SUPABASE_ANON_KEY,
      adminKey: c.env.SUPABASE_SERVICE_ROLE_KEY,
    }))
  )
  return runHandler(c, program)
})

// 4. Get session detail + note + codes + alerts
sessions.get('/:id', async (c) => {
  const sessionId = c.req.param('id')
  const provider = c.get('provider')

  const program = Effect.gen(function* () {
    const supabaseAdmin = yield* SupabaseAdmin

    const { data, error } = yield* Effect.tryPromise({
      try: () => supabaseAdmin.from('sessions')
        .select('*, clinical_notes(*), code_suggestions(*), clinical_alerts(*), session_references(*)')
        .eq('id', sessionId)
        .eq('organisation_id', provider.organisation_id),
      catch: (e) => new DBError({ message: String(e) })
    })
    if (error) return yield* Effect.fail(new DBError({ message: error.message }))

    const session = Array.isArray(data) ? data[0] ?? null : (data as any | null)
    if (!session) return yield* Effect.fail(new ValidationError({ field: 'id', message: 'Session not found' }))
    return session
  }).pipe(
    Effect.provide(SupabaseLive({
      url: c.env.SUPABASE_URL,
      key: c.env.SUPABASE_ANON_KEY,
      adminKey: c.env.SUPABASE_SERVICE_ROLE_KEY,
    }))
  )
  return runHandler(c, program)
})

// 4b. Get signed URL for audio playback
sessions.get('/:id/audio-url', async (c) => {
  const sessionId = c.req.param('id')
  const provider = c.get('provider')

  const program = Effect.gen(function* () {
    const supabaseAdmin = yield* SupabaseAdmin

    const { data: session, error } = yield* Effect.tryPromise({
      try: () => supabaseAdmin
        .from('sessions')
        .select('audio_path')
        .eq('id', sessionId)
        .eq('organisation_id', provider.organisation_id)
        .single(),
      catch: (e) => new DBError({ message: String(e) })
    })
    if (error || !session?.audio_path) {
      return yield* Effect.fail(new ValidationError({ field: 'id', message: 'Session or audio not found' }))
    }

    const { data: signed, error: signError } = yield* Effect.tryPromise({
      try: () => supabaseAdmin.storage
        .from('clinical-audio')
        .createSignedUrl(session.audio_path, 3600),
      catch: (e) => new DBError({ message: String(e) })
    })
    if (signError || !signed?.signedUrl) {
      return yield* Effect.fail(new DBError({ message: 'Failed to create audio URL' }))
    }

    return { url: signed.signedUrl }
  }).pipe(
    Effect.provide(
      SupabaseLive({
        url: c.env.SUPABASE_URL,
        key: c.env.SUPABASE_ANON_KEY,
        adminKey: c.env.SUPABASE_SERVICE_ROLE_KEY,
      }),
    ),
  )
  return runHandler(c, program)
})

// Unified SSE stream for a session: carries live analysis and pipeline progress events.
sessions.get('/:id/stream', async (c) => {
  const sessionId = c.req.param('id')
  const provider = c.get('provider')

  const program = Effect.gen(function* () {
    const supabaseAdmin = yield* SupabaseAdmin

    const { data: session, error } = yield* Effect.tryPromise({
      try: () => supabaseAdmin
        .from('sessions')
        .select('id, organisation_id')
        .eq('id', sessionId)
        .single(),
      catch: (e) => new DBError({ message: String(e) })
    })
    if (error || !session || (session as any).organisation_id !== provider.organisation_id) {
      return yield* Effect.fail(new ValidationError({ field: 'id', message: 'Session not found' }))
    }

    return session
  }).pipe(
    Effect.provide(
      SupabaseLive({
        url: c.env.SUPABASE_URL,
        key: c.env.SUPABASE_ANON_KEY,
        adminKey: c.env.SUPABASE_SERVICE_ROLE_KEY,
      }),
    ),
  )
  return runHandler(c, program)
})

// // 5. Start AI Transcription and Stream Results (SSE)
// // 5b. PRD alias: GET /transcript/stream (same as /transcribe)
// const transcribeStreamHandler = async (c: any) => {
//   const sessionId = c.req.param('id')
//   const provider = c.get('provider')

//   const program = Effect.gen(function* () {
//     const supabaseAdmin = yield* SupabaseAdmin

//     const { data: session } = yield* Effect.tryPromise({
//       try: () => supabaseAdmin
//         .from('sessions')
//         .select('audio_path')
//         .eq('id', sessionId)
//         .eq('organisation_id', provider.organisation_id)
//         .single(),
//       catch: (e) => new DBError({ message: String(e) })
//     })

//     if (!session?.audio_path) return yield* Effect.fail(new ValidationError({ field: 'audio_path', message: 'No audio found' }))

//     const transcript = yield* transcribeEffect(
//       {
//         apiKey: c.env.DEEPGRAM_API_KEY,
//         supabaseUrl: c.env.SUPABASE_URL,
//         supabaseServiceKey: c.env.SUPABASE_SERVICE_ROLE_KEY,
//         storageBucket: c.env.S3_BUCKET ?? 'clinical-audio',
//       },
//       session.audio_path
//     )

//     // Persist transcript on session for later use
//     const { error: updateError } = yield* Effect.tryPromise({
//       try: () => supabaseAdmin
//         .from('sessions')
//         .update({ transcript })
//         .eq('id', sessionId),
//       catch: (e) => new DBError({ message: String(e) })
//     })
//     if (updateError) {
//       return yield* Effect.fail(new DBError({ message: updateError.message }))
//     }

//     return transcript
//   }).pipe(
//     Effect.provide(SupabaseLive({
//       url: c.env.SUPABASE_URL,
//       key: c.env.SUPABASE_ANON_KEY,
//       adminKey: c.env.SUPABASE_SERVICE_ROLE_KEY,
//     }))
//   )
//   return runHandler(c, program)
// }

// 6. Trigger full pipeline — runs in-process and pushes progress to unified SSE stream
sessions.post('/:id/process', async (c) => {
  const sessionId = c.req.param('id')
  const provider = c.get('provider')

  logger.info('sessions.process.request', {
    sessionId,
    providerId: provider?.id,
  })

  // Frontend can optionally send live analysis payload for pipeline seeding
  let capturedEntities: LiveClinicalEntities = EMPTY_ENTITIES
  let trackedQuestions: TrackedQuestion[] = []
  let liveQuestionsShown: string[] = []
  try {
    const body = await c.req.json<{
      capturedEntities?: LiveClinicalEntities
      trackedQuestions?: TrackedQuestion[]
      liveQuestionsShown?: string[]
    }>()
    logger.debug('sessions.process.requestBody.parsed', {
      sessionId,
      hasCapturedEntities: !!body.capturedEntities,
      trackedQuestionsCount: Array.isArray(body.trackedQuestions) ? body.trackedQuestions.length : 0,
      liveQuestionsShownCount: Array.isArray(body.liveQuestionsShown) ? body.liveQuestionsShown.length : 0,
    })
    if (body.capturedEntities) {
      capturedEntities = body.capturedEntities
    }
    if (Array.isArray(body.trackedQuestions)) {
      trackedQuestions = body.trackedQuestions
    }
    if (Array.isArray(body.liveQuestionsShown)) {
      liveQuestionsShown = body.liveQuestionsShown
    }
  } catch (err) {
    logger.warn('sessions.process.requestBody.invalid-json', {
      sessionId,
      error: String(err),
    })
    // No body or invalid JSON – treat as empty
    capturedEntities = EMPTY_ENTITIES
    trackedQuestions = []
    liveQuestionsShown = []
  }

  const program = Effect.gen(function* () {
    const supabaseAdmin = yield* SupabaseAdmin

    logger.debug('sessions.process.fetch-session.start', {
      sessionId,
      organisationId: provider.organisation_id,
    })

    const { data: session, error: sessionError } = yield* Effect.tryPromise({
      try: () => supabaseAdmin.from('sessions')
        .select('id, audio_path, status, organisation_id, transcript')
        .eq('id', sessionId)
        .eq('organisation_id', provider.organisation_id)
        .single(),
      catch: (e) => new DBError({ message: String(e) })
    })

    if (sessionError || !session) {
      logger.warn('sessions.process.session-not-found', {
        sessionId,
        organisationId: provider.organisation_id,
        error: sessionError?.message,
      })
      return yield* Effect.fail(new ValidationError({ field: 'id', message: 'Session not found' }))
    }

    logger.debug('sessions.process.session.loaded', {
      sessionId,
      status: session.status,
      hasAudioPath: !!session.audio_path,
      organisationId: (session as any).organisation_id,
    })

    if (session.status === 'processing') {
      logger.warn('sessions.process.already-processing', {
        sessionId,
      })
      return yield* Effect.fail(new ValidationError({ field: 'status', message: 'Pipeline already running' }))
    }
    if (session.status !== 'recording' && session.status !== 'paused') {
      logger.warn('sessions.process.invalid-status', {
        sessionId,
        status: session.status,
      })
      return yield* Effect.fail(
        new ValidationError({ field: 'status', message: 'Session must be recording or paused to process' }),
      )
    }

    if (!c.env.LANGGRAPH_API_URL?.trim()) {
      logger.error('sessions.process.missing-langgraph-url', {
        sessionId,
      })
      yield* Effect.tryPromise({
        try: () => supabaseAdmin.from('sessions').update({ status: 'error' }).eq('id', sessionId),
        catch: (e) => new DBError({ message: String(e) })
      })
      return yield* Effect.fail(new DBError({ message: 'LLM API URL not configured' }))
    }

    if (!session.audio_path) {
      logger.warn('sessions.process.no-audio-path', {
        sessionId,
      })
      return yield* Effect.fail(new ValidationError({ field: 'audio_path', message: 'No audio uploaded for session' }))
    }

    logger.info('sessions.process.mark-processing.start', {
      sessionId,
    })

    const { error: updateError } = yield* Effect.tryPromise({
      try: () => supabaseAdmin.from('sessions')
        .update({ status: 'processing' })
        .eq('id', sessionId),
      catch: (e) => new DBError({ message: String(e) })
    })

    if (updateError) {
      logger.error('sessions.process.mark-processing.failed', {
        sessionId,
        error: updateError.message,
      })
      return yield* Effect.fail(new DBError({ message: updateError.message }))
    }

    logger.info('sessions.process.mark-processing.succeeded', {
      sessionId,
    })

    yield* auditLog(provider.id, 'session.processed', `sessions/${sessionId}`)

    logger.info('sessions.process.pipeline.start', {
      sessionId,
      hasTranscript: !!(session as { transcript?: string | null }).transcript,
      capturedEntitiesProvided: capturedEntities !== EMPTY_ENTITIES,
      trackedQuestionsCount: trackedQuestions.length,
      liveQuestionsShownCount: liveQuestionsShown.length,
    })

    return {
      sessionId,
      audioPath: session.audio_path,
      transcript: (session as { transcript?: string | null }).transcript ?? null,
      capturedEntities,
      trackedQuestions,
      liveQuestionsShown,
    }
  }).pipe(
    Effect.provide(SupabaseLive({
      url: c.env.SUPABASE_URL,
      key: c.env.SUPABASE_ANON_KEY,
      adminKey: c.env.SUPABASE_SERVICE_ROLE_KEY,
    }))
  )
  return runHandler(c, program)
})

// 6b. Live partial analysis for clarifying questions during recording
sessions.post('/:id/analyze-partial', async (c) => {
  const sessionId = c.req.param('id')

  const body = await c.req.json<AnalyzePartialRequest>()

  // Server-side guards
  if (body.newContent.trim().length < 150) {
    return c.json({ question: null, newAnalyzedUpTo: body.analyzedUpTo })
  }
  if (body.shownQuestions.length >= 8) {
    return c.json({
      question: null,
      newAnalyzedUpTo: body.analyzedUpTo + body.newContent.length,
    })
  }

  const alreadyDocumented = buildAlreadyKnownSummary(body.capturedEntities)

  const systemPrompt = `You are a clinical documentation assistant listening in real time.
Your role: identify the single most important piece of MISSING clinical information.

Rules:
- Output ONE question only, or exactly "null".
- Never ask about something already in "Already Documented".
- Never repeat a question from "Already Asked".
- The question must be answerable by the clinician in the next 30 seconds.
- No administrative, billing, or scheduling questions.
- If content is insufficient for a meaningful question, return "null".
- Respond with ONLY the question text or "null". Nothing else.`

  const userPrompt = `Already Documented (do not ask about):
${alreadyDocumented}

Already Asked (do not repeat):
${body.shownQuestions
  .slice(-5)
  .map((q) => `- ${q}`)
  .join('\n') || 'None'}

New transcript content (last ~30 seconds):
"""
${body.newContent}
"""

Single most important missing clinical question, or "null":`

  const config: llm.LlmConfig = {
    baseUrl: c.env.LANGGRAPH_API_URL,
    apiKey: c.env.LANGCHAIN_API_KEY,
    model: c.env.LANGCHAIN_MODEL ?? 'gemini-3-flash',
  }

  const text = await Effect.runPromise(
    llm.complete(config, systemPrompt, userPrompt),
  )

  const trimmed = text.trim()
  const question = trimmed === 'null' ? null : trimmed

  const stream = sessionStreams.get(sessionId)
  if (stream && question) {
    await stream.writeSSE({
      event: 'live-question',
      data: JSON.stringify({ question }),
    })
  }

  return c.json({
    question,
    newAnalyzedUpTo: body.analyzedUpTo + body.newContent.length,
  })
})

const MAX_SEGMENTS_TO_WATCH = 15

sessions.post('/:id/extract-entities', async (c) => {
  const body = await c.req.json<ExtractEntitiesRequest>()

  const combinedNewText = body.newSegments.join(' ').trim()
  if (combinedNewText.length < 30) {
    return c.json({ entityDelta: {} })
  }

  const alreadyKnown = buildAlreadyKnownSummary(body.currentEntities)

  const systemPrompt = `You are a clinical data extraction assistant.
Extract structured clinical entities from the new transcript content.
Return ONLY new information not already captured in "Already Known".
Respond ONLY with a valid JSON object matching the EntityDelta schema. No preamble.

EntityDelta schema (all fields optional):
{
  "chiefComplaint": "string",
  "symptoms": [{ "name": "string", "duration": "string", "severity": "string",
                 "onset": "string", "location": "string", "character": "string",
                 "aggravating": ["string"], "relieving": ["string"], "raw": "string" }],
  "medications": [{ "name": "string", "dose": "string", "frequency": "string",
                    "route": "string", "status": "current|stopped|allergy", "raw": "string" }],
  "allergies": [{ "substance": "string", "reaction": "string", "raw": "string" }],
  "medicalHistory": [{ "condition": "string", "status": "active|resolved|family", "raw": "string" }],
  "socialHistory": { "smoking": { "status": "string", "amount": "string" },
                     "alcohol": { "status": "string", "frequency": "string" },
                     "occupation": "string" }
}`

  const userPrompt = `Already Known (do not re-extract):
${alreadyKnown}

New transcript content (extract from this only):
"""
${combinedNewText}
""" `

  const config: llm.LlmConfig = {
    baseUrl: c.env.LANGGRAPH_API_URL,
    apiKey: c.env.LANGCHAIN_API_KEY,
    model: c.env.LANGCHAIN_MODEL ?? 'gemini-3-flash',
  }

  const text = await Effect.runPromise(
    llm.complete(config, systemPrompt, userPrompt),
  )

  let entityDelta: Partial<LiveClinicalEntities> = {}
  try {
    const clean = text.trim().replace(/^```json/i, '').replace(/```$/i, '')
    entityDelta = JSON.parse(clean)
    stampSegmentIndex(
      entityDelta,
      body.segmentStartIndex + body.newSegments.length - 1,
    )
  } catch {
    entityDelta = {}
  }

  return c.json({ entityDelta })
})

sessions.post('/:id/detect-answer', async (c) => {
  const sessionId = c.req.param('id')
  const body = await c.req.json<DetectAnswerRequest>()

  if (body.question.segmentsWatchedForAnswer >= MAX_SEGMENTS_TO_WATCH) {
    const stream = sessionStreams.get(sessionId)
    if (stream) {
      await stream.writeSSE({
        event: 'question-unanswered',
        data: JSON.stringify({ questionId: body.question.id }),
      })
    }
    return c.json({ answered: false })
  }

  const systemPrompt = `You are detecting whether a clinical question was answered in a transcript.
Respond ONLY with a JSON object: { "answered": boolean, "answerSummary": "string|null", "answerRaw": "string|null" }
answerSummary must be one sentence. answerRaw is the verbatim text that contains the answer.
If not answered, both summary and raw are null.`

  const userPrompt = `Question that was asked:
"${body.question.text}"

Recent transcript context:
"""
${body.transcriptWindow}
"""

New segment to check:
"""
${body.newSegmentText}
"""

Was this question answered?`

  const config: llm.LlmConfig = {
    baseUrl: c.env.LANGGRAPH_API_URL,
    apiKey: c.env.LANGCHAIN_API_KEY,
    model: c.env.LANGCHAIN_MODEL ?? 'gemini-3-flash',
  }

  const text = await Effect.runPromise(
    llm.complete(config, systemPrompt, userPrompt),
  )

  let result: { answered: boolean; answerSummary: string | null; answerRaw: string | null } =
    { answered: false, answerSummary: null, answerRaw: null }

  try {
    const clean = text.trim().replace(/^```json/i, '').replace(/```$/i, '')
    result = JSON.parse(clean)
  } catch {
    return c.json({ answered: false })
  }

  if (result.answered) {
    const stream = sessionStreams.get(sessionId)
    if (stream) {
      await stream.writeSSE({
        event: 'question-answered',
        data: JSON.stringify({
          questionId: body.question.id,
          answerSummary: result.answerSummary,
          answerRaw: result.answerRaw,
        }),
      })
    }
  }

  return c.json(result)
})

function buildAlreadyKnownSummary(entities: LiveClinicalEntities): string {
  const lines: string[] = []
  const v = entities.vitals
  if (v.bloodPressure) {
    lines.push(`BP: ${v.bloodPressure.systolic}/${v.bloodPressure.diastolic}`)
  }
  if (v.heartRate) {
    lines.push(`HR: ${v.heartRate.value} ${v.heartRate.unit ?? ''}`.trim())
  }
  if (v.temperature) {
    lines.push(`Temp: ${v.temperature.value}°${v.temperature.unit ?? ''}`.trim())
  }
  if (v.oxygenSaturation) {
    lines.push(`SpO2: ${v.oxygenSaturation.value}%`)
  }
  if (v.pain) {
    lines.push(`Pain: ${v.pain.value}/10`)
  }
  if (entities.chiefComplaint) {
    lines.push(`Chief complaint: ${entities.chiefComplaint}`)
  }
  if (entities.symptoms.length) {
    lines.push(
      `Symptoms: ${entities.symptoms.map((s) => s.name).join(', ')}`,
    )
  }
  if (entities.medications.length) {
    lines.push(
      `Medications: ${entities.medications.map((m) => m.name).join(', ')}`,
    )
  }
  if (entities.allergies.length) {
    lines.push(
      `Allergies: ${entities.allergies
        .map((a) => a.substance)
        .join(', ')}`,
    )
  }
  if (entities.medicalHistory.length) {
    lines.push(
      `History: ${entities.medicalHistory
        .map((h) => h.condition)
        .join(', ')}`,
    )
  }
  return lines.length ? lines.join('\n') : 'Nothing captured yet.'
}

function stampSegmentIndex(
  delta: Partial<LiveClinicalEntities>,
  idx: number,
): void {
  delta.symptoms?.forEach((s) => {
    ;(s as any).capturedAtSegment = idx
  })
  delta.medications?.forEach((m) => {
    ;(m as any).capturedAtSegment = idx
  })
  delta.allergies?.forEach((a) => {
    ;(a as any).capturedAtSegment = idx
  })
  delta.medicalHistory?.forEach((h) => {
    ;(h as any).capturedAtSegment = idx
  })
}

// 7. Finalize session — lock note, run final alert check, block if provider_edited=false
sessions.patch('/:id/finalize', async (c) => {
  const sessionId = c.req.param('id')
  const provider = c.get('provider')

  const program = Effect.gen(function* () {
    const supabaseAdmin = yield* SupabaseAdmin

    // Check that the note exists and has been provider-edited
    const { data: note, error: noteError } = yield* Effect.tryPromise({
      try: () => supabaseAdmin.from('clinical_notes')
        .select('id, provider_edited, locked, sessions!inner(organisation_id)')
        .eq('session_id', sessionId)
        .single(),
      catch: (e) => new DBError({ message: String(e) })
    })
    if (noteError || !note) {
      return yield* Effect.fail(new ValidationError({ field: 'id', message: 'Note not found for session' }))
    }
    if ((note as any).sessions.organisation_id !== provider.organisation_id) {
      return yield* Effect.fail(new ValidationError({ field: 'id', message: 'Session not found' }))
    }
    if (!note.provider_edited) {
      return yield* Effect.fail(new ValidationError({ field: 'provider_edited', message: 'Note must be reviewed and edited by provider before finalizing' }))
    }
    if (note.locked) {
      return yield* Effect.fail(new ValidationError({ field: 'locked', message: 'Note is already finalized' }))
    }

    // Lock the note
    yield* Effect.tryPromise({
      try: () => supabaseAdmin.from('clinical_notes')
        .update({ locked: true })
        .eq('id', note.id),
      catch: (e) => new DBError({ message: String(e) })
    })

    // Update session status to complete
    yield* Effect.tryPromise({
      try: () => supabaseAdmin.from('sessions')
        .update({ status: 'complete', completed_at: new Date().toISOString() })
        .eq('id', sessionId),
      catch: (e) => new DBError({ message: String(e) })
    })

    yield* auditLog(provider.id, 'session.finalized', `sessions/${sessionId}`)

    return { status: 'complete', locked: true }
  }).pipe(
    Effect.provide(SupabaseLive({
      url: c.env.SUPABASE_URL,
      key: c.env.SUPABASE_ANON_KEY,
      adminKey: c.env.SUPABASE_SERVICE_ROLE_KEY,
    }))
  )
  return runHandler(c, program)
})

// 8. FHIR R4 Bundle JSON export (placeholder)
sessions.get('/:id/export', async (c) => {
  const sessionId = c.req.param('id')
  const provider = c.get('provider')

  const program = Effect.gen(function* () {
    const supabaseAdmin = yield* SupabaseAdmin

    const { data: session, error } = yield* Effect.tryPromise({
      try: () => supabaseAdmin.from('sessions')
        .select('*, clinical_notes(*), code_suggestions(*)')
        .eq('id', sessionId)
        .eq('organisation_id', provider.organisation_id)
        .single(),
      catch: (e) => new DBError({ message: String(e) })
    })
    if (error || !session) {
      return yield* Effect.fail(new ValidationError({ field: 'id', message: 'Session not found' }))
    }

    const note = (session as any).clinical_notes
    const codes = ((session as any).code_suggestions ?? []).filter((c: { status?: string }) => c.status === 'accepted')

    // Build FHIR R4 Bundle (placeholder structure)
    const bundle = {
      resourceType: 'Bundle',
      type: 'document',
      timestamp: new Date().toISOString(),
      entry: [
        {
          resource: {
            resourceType: 'Encounter',
            id: session.id,
            status: session.status === 'complete' ? 'finished' : 'in-progress',
            period: {
              start: session.created_at,
              end: session.completed_at,
            },
          },
        },
        ...(note ? [{
          resource: {
            resourceType: 'DocumentReference',
            id: note.id,
            status: 'current',
            content: [{
              attachment: {
                contentType: 'application/json',
                data: {
                  subjective: note.subjective,
                  objective: note.objective,
                  assessment: note.assessment,
                  plan: note.plan,
                },
              },
            }],
          },
        }] : []),
        ...codes.map((code: any) => ({
          resource: {
            resourceType: 'Condition',
            code: {
              coding: [{
                system: 'http://hl7.org/fhir/sid/icd-10',
                code: code.code,
                display: code.description,
              }],
            },
          },
        })),
      ],
    }

    yield* auditLog(provider.id, 'session.exported', `sessions/${sessionId}`)

    return bundle
  }).pipe(
    Effect.provide(SupabaseLive({
      url: c.env.SUPABASE_URL,
      key: c.env.SUPABASE_ANON_KEY,
      adminKey: c.env.SUPABASE_SERVICE_ROLE_KEY,
    }))
  )
  return runHandler(c, program)
})
