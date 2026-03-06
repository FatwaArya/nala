import { Hono } from 'hono'
import { Effect } from 'effect'
import { runHandler } from '../lib/run-handler'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { Supabase, SupabaseAdmin, SupabaseLive } from '../services/Supabase'
import { DBError, ValidationError } from '../errors'
import { auditLog } from '../lib/audit'

const DiagnoseSchema = z.object({
  assessmentText: z.string().min(1),
  sessionId: z.string().uuid(),
})

const AlertsSchema = z.object({
  sessionId: z.string().uuid(),
})

const AcknowledgeAlertSchema = z.object({
  acknowledged: z.boolean(),
})

type Env = {
  Bindings: {
    SUPABASE_URL: string
    SUPABASE_ANON_KEY: string
    SUPABASE_SERVICE_ROLE_KEY: string
    LANGGRAPH_API_URL: string
    LANGCHAIN_API_KEY: string
    LANGCHAIN_MODEL?: string
  }
  Variables: {
    provider: any
  }
}

export const clinical = new Hono<Env>()

// POST /diagnose — ICD-10 suggestions from assessment text; persists to code_suggestions (idempotent side effects)
clinical.post('/diagnose', zValidator('json', DiagnoseSchema), async (c) => {
  const provider = c.get('provider')
  const { assessmentText, sessionId } = c.req.valid('json')

  const program = Effect.gen(function* () {
    const supabase = yield* Supabase
    const supabaseAdmin = yield* SupabaseAdmin

    // Verify session belongs to provider's org
    const { data: session, error: sessionError } = yield* Effect.tryPromise({
      try: () => supabase.from('sessions')
        .select('id')
        .eq('id', sessionId)
        .eq('organisation_id', provider.organisation_id)
        .single(),
      catch: (e) => new DBError({ message: String(e) })
    })
    if (sessionError || !session) {
      return yield* Effect.fail(new ValidationError({ field: 'sessionId', message: 'Session not found' }))
    }

    const { lookupIcd10 } = yield* Effect.promise(() => import('../tools/icd10'))
    const suggestedCodes = yield* lookupIcd10(
      {
        llmBaseUrl: c.env.LANGGRAPH_API_URL,
        llmApiKey: c.env.LANGCHAIN_API_KEY,
        llmModel: c.env.LANGCHAIN_MODEL ?? 'gemini-3-flash',
      },
      assessmentText,
      supabaseAdmin
    )

    let filtered: Array<{ code: string; description: string; probability: number; is_billable: boolean }> = []

    if (suggestedCodes.length > 0) {
      const codeValues = suggestedCodes.map((s) => s.code)
      const { data: validCodes } = yield* Effect.tryPromise({
      try: () => supabase.from('icd10_codes')
          .select('code, description, is_billable')
          .in('code', codeValues),
      catch: (e) => new DBError({ message: String(e) })
    })

      const validCodeSet = new Set((validCodes ?? []).map((c) => c.code))
      filtered = suggestedCodes
        .filter((s) => validCodeSet.has(s.code))
        .map((s) => {
          const valid = (validCodes ?? []).find((v) => v.code === s.code)
          return {
            code: s.code,
            description: valid?.description ?? s.description,
            probability: s.probability ?? 0.8,
            is_billable: valid?.is_billable ?? false,
          }
        })
    }

    // Delete only pending code_suggestions (preserve accepted/rejected)
    yield* Effect.tryPromise({
      try: () => supabaseAdmin.from('code_suggestions').delete().eq('session_id', sessionId).eq('status', 'pending'),
      catch: (e) => new DBError({ message: String(e) })
    })

    if (filtered.length > 0) {
      const rows = filtered.map((s) => ({
        session_id: sessionId,
        code: s.code,
        description: s.description,
        probability: s.probability,
        status: 'pending',
        source: 'ai',
      }))
      const { data: inserted, error } = yield* Effect.tryPromise({
      try: () => supabaseAdmin.from('code_suggestions').insert(rows).select(),
      catch: (e) => new DBError({ message: String(e) })
    })
      if (error) return yield* Effect.fail(new DBError({ message: error.message }))
      return (inserted ?? []).map((r: any) => ({
        id: r.id,
        code: r.code,
        description: r.description,
        probability: r.probability,
        is_billable: filtered.find((f) => f.code === r.code)?.is_billable ?? false,
        status: r.status,
      }))
    }

    return []
  }).pipe(
    Effect.provide(SupabaseLive({
      url: c.env.SUPABASE_URL,
      key: c.env.SUPABASE_ANON_KEY,
      adminKey: c.env.SUPABASE_SERVICE_ROLE_KEY,
    }))
  )
  return runHandler(c, program)
})

// POST /alerts — run clinical alert check on full note
clinical.post('/alerts', zValidator('json', AlertsSchema), async (c) => {
  const provider = c.get('provider')
  const { sessionId } = c.req.valid('json')

  const program = Effect.gen(function* () {
    const supabase = yield* Supabase
    const supabaseAdmin = yield* SupabaseAdmin

    // Fetch the note server-side
    const { data: note, error: noteError } = yield* Effect.tryPromise({
      try: () => supabase.from('clinical_notes')
        .select('*, sessions!inner(organisation_id)')
        .eq('session_id', sessionId)
        .single(),
      catch: (e) => new DBError({ message: String(e) })
    })
    if (noteError || !note) {
      return yield* Effect.fail(new ValidationError({ field: 'sessionId', message: 'Note not found for session' }))
    }
    if ((note as any).sessions.organisation_id !== provider.organisation_id) {
      return yield* Effect.fail(new ValidationError({ field: 'sessionId', message: 'Session not found' }))
    }

    const { checkAlerts } = yield* Effect.promise(() => import('../tools/alerts'))
    const { data: codeSuggestions } = yield* Effect.promise(() =>
      supabase.from('code_suggestions').select('code, description').eq('session_id', sessionId)
    )
    const icd10Candidates = (codeSuggestions ?? []).map((c) => ({
      code: c.code,
      description: c.description,
      confidence: 'medium' as const,
      probability: 0.8,
    }))
    const soap = {
      subjective: note.subjective ?? '',
      objective: note.objective ?? '',
      assessment: note.assessment ?? '',
      plan: note.plan ?? '',
    }
    const alerts = yield* checkAlerts(
      {
        llmBaseUrl: c.env.LANGGRAPH_API_URL,
        llmApiKey: c.env.LANGCHAIN_API_KEY,
        llmModel: c.env.LANGCHAIN_MODEL ?? 'gemini-3-flash',
      },
      soap,
      icd10Candidates
    )

    // Upsert alerts into the database
    if (alerts.length > 0) {
      const rows = alerts.map((a) => ({
        session_id: sessionId,
        category: a.category,
        severity: a.severity,
        message: a.message,
      }))

      const { data, error } = yield* Effect.tryPromise({
      try: () => supabaseAdmin.from('clinical_alerts').insert(rows).select(),
      catch: (e) => new DBError({ message: String(e) })
    })
      if (error) return yield* Effect.fail(new DBError({ message: error.message }))

      yield* auditLog(provider.id, 'alerts.generated', `sessions/${sessionId}`, { count: alerts.length })

      return data
    }

    return []
  }).pipe(
    Effect.provide(SupabaseLive({
      url: c.env.SUPABASE_URL,
      key: c.env.SUPABASE_ANON_KEY,
      adminKey: c.env.SUPABASE_SERVICE_ROLE_KEY,
    }))
  )
  return runHandler(c, program)
})

// PATCH /alerts/:id — acknowledge/dismiss an alert
clinical.patch('/alerts/:id', zValidator('json', AcknowledgeAlertSchema), async (c) => {
  const alertId = c.req.param('id')
  const provider = c.get('provider')
  const { acknowledged } = c.req.valid('json')

  const program = Effect.gen(function* () {
    const supabaseAdmin = yield* SupabaseAdmin

    const { data, error } = yield* Effect.tryPromise({
      try: () => supabaseAdmin.from('clinical_alerts')
        .update({ acknowledged })
        .eq('id', alertId)
        .select('*, sessions!inner(organisation_id)')
        .single(),
      catch: (e) => new DBError({ message: String(e) })
    })
    if (error) return yield* Effect.fail(new DBError({ message: error.message }))
    if ((data as any).sessions.organisation_id !== provider.organisation_id) {
      return yield* Effect.fail(new ValidationError({ field: 'id', message: 'Alert not found' }))
    }

    yield* auditLog(provider.id, 'alert.acknowledged', `clinical_alerts/${alertId}`)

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
