import { Hono } from 'hono'
import { Effect } from 'effect'
import { runHandler } from '../lib/run-handler'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { Supabase, SupabaseAdmin, SupabaseLive } from '../services/Supabase'
import * as llm from '../services/llm'
import { DBError, ValidationError } from '../errors'
import { auditLog } from '../lib/audit'

const SuggestSchema = z.object({
  sessionId: z.string().uuid(),
  section: z.enum(['subjective', 'objective', 'assessment', 'plan']),
  currentText: z.string(),
})

const PatchNoteSchema = z.object({
  subjective: z.string().optional(),
  objective: z.string().optional(),
  assessment: z.string().optional(),
  plan: z.string().optional(),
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

export const notes = new Hono<Env>()

// POST /suggest — AI ghost-text suggestion for a SOAP section
notes.post('/suggest', zValidator('json', SuggestSchema), async (c) => {
  const provider = c.get('provider')
  const { sessionId, section, currentText } = c.req.valid('json')

  const program = Effect.gen(function* () {
    const supabase = yield* Supabase

    // Verify the session belongs to the provider's org
    const { data: session, error: sessionError } = yield* Effect.tryPromise({
      try: () => supabase.from('sessions')
        .select('id, organisation_id')
        .eq('id', sessionId)
        .eq('organisation_id', provider.organisation_id)
        .single(),
      catch: (e) => new DBError({ message: String(e) })
    })
    if (sessionError || !session) {
      return yield* Effect.fail(new ValidationError({ field: 'sessionId', message: 'Session not found' }))
    }

    const system = `You are a medical scribe assistant. Suggest the next sentence or phrase to complete the ${section} section of a SOAP note. Output only the suggestion text, no explanation.`
    const user = `Current ${section} text:\n${currentText}\n\nSuggest the next part to add.`
    const suggestion = yield* llm.complete(
      {
        baseUrl: c.env.LANGGRAPH_API_URL,
        apiKey: c.env.LANGCHAIN_API_KEY,
        model: c.env.LANGCHAIN_MODEL ?? 'gemini-3-flash',
      },
      system,
      user
    )
    return { suggestion: suggestion?.trim() ?? '' }
  }).pipe(
    Effect.provide(SupabaseLive({
      url: c.env.SUPABASE_URL,
      key: c.env.SUPABASE_ANON_KEY,
      adminKey: c.env.SUPABASE_SERVICE_ROLE_KEY,
    }))
  )
  return runHandler(c, program)
})

// PATCH /:id — save provider edits to clinical note
notes.patch('/:id', zValidator('json', PatchNoteSchema), async (c) => {
  const noteId = c.req.param('id')
  const provider = c.get('provider')
  const updates = c.req.valid('json')

  const program = Effect.gen(function* () {
    const supabaseAdmin = yield* SupabaseAdmin

    const { data, error } = yield* Effect.tryPromise({
      try: () => supabaseAdmin.from('clinical_notes')
        .update({
          ...updates,
          provider_edited: true,
          edited_at: new Date().toISOString(),
        })
        .eq('id', noteId)
        .select('*, sessions!inner(organisation_id)')
        .single(),
      catch: (e) => new DBError({ message: String(e) })
    })
    if (error) return yield* Effect.fail(new DBError({ message: error.message }))

    // Verify org ownership
    if ((data as any).sessions.organisation_id !== provider.organisation_id) {
      return yield* Effect.fail(new ValidationError({ field: 'id', message: 'Note not found' }))
    }

    yield* auditLog(provider.id, 'note.edited', `clinical_notes/${noteId}`)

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
