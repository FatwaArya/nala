import { Hono } from 'hono'
import { Effect } from 'effect'
import { runHandler } from '../lib/run-handler'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { SupabaseAdmin, SupabaseLive } from '../services/Supabase'
import { DBError, ValidationError } from '../errors'
import { auditLog } from '../lib/audit'

const PatchCodeSuggestionSchema = z.object({
  status: z.enum(['accepted', 'rejected']),
})

type Env = {
  Bindings: {
    SUPABASE_URL: string
    SUPABASE_ANON_KEY: string
    SUPABASE_SERVICE_ROLE_KEY: string
  }
  Variables: {
    provider: any
  }
}

export const codeSuggestions = new Hono<Env>()

// PATCH /:id — accept or reject a code suggestion
codeSuggestions.patch('/:id', zValidator('json', PatchCodeSuggestionSchema), async (c) => {
  const codeSuggestionId = c.req.param('id')
  const provider = c.get('provider')
  const { status } = c.req.valid('json')

  const program = Effect.gen(function* () {
    const supabaseAdmin = yield* SupabaseAdmin

    const { data: existing, error: fetchErr } = yield* Effect.tryPromise({
      try: () => supabaseAdmin
        .from('code_suggestions')
        .select('id, session_id, sessions!inner(organisation_id)')
        .eq('id', codeSuggestionId)
        .single(),
      catch: (e) => new DBError({ message: String(e) })
    })
    if (fetchErr || !existing) {
      return yield* Effect.fail(new ValidationError({ field: 'id', message: 'Code suggestion not found' }))
    }
    const sessionsRow = (existing as { sessions?: { organisation_id?: string } }).sessions
    if (!sessionsRow || sessionsRow.organisation_id !== provider.organisation_id) {
      return yield* Effect.fail(new ValidationError({ field: 'id', message: 'Code suggestion not found' }))
    }

    const { data: updated, error } = yield* Effect.tryPromise({
      try: () => supabaseAdmin
        .from('code_suggestions')
        .update({ status })
        .eq('id', codeSuggestionId)
        .select()
        .single(),
      catch: (e) => new DBError({ message: String(e) })
    })
    if (error) return yield* Effect.fail(new DBError({ message: error.message }))

    yield* auditLog(provider.id, 'code_suggestion.updated', `code_suggestions/${codeSuggestionId}`, { status })

    return updated
  }).pipe(
    Effect.provide(
      SupabaseLive({
        url: c.env.SUPABASE_URL,
        key: c.env.SUPABASE_ANON_KEY,
        adminKey: c.env.SUPABASE_SERVICE_ROLE_KEY,
      })
    )
  )
  return runHandler(c, program)
})
