import { Hono } from 'hono'
import { Effect } from 'effect'
import { runHandler } from '../lib/run-handler'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { Supabase, SupabaseAdmin, SupabaseLive } from '../services/Supabase'
import { DBError } from '../errors'
import { auditLog } from '../lib/audit'

const ProfileSchema = z.object({
  displayName: z.string().min(2).max(120),
  specialty: z.string().optional(),
  strNumber: z.string().optional(),
  language: z.enum(['id', 'en']).default('id'),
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

export const providers = new Hono<Env>()

// GET /me — return current provider + org
providers.get('/me', async (c) => {
  const provider = c.get('provider')
  return c.json(provider)
})

// POST /profile — upsert provider profile, set onboarded_at
providers.post('/profile', zValidator('json', ProfileSchema), async (c) => {
  const provider = c.get('provider')
  const { displayName, specialty, strNumber, language } = c.req.valid('json')

  const program = Effect.gen(function* () {
    const supabaseAdmin = yield* SupabaseAdmin

    const { data, error } = yield* Effect.tryPromise({
      try: () => supabaseAdmin.from('providers').upsert({
        id: provider.id,
        organisation_id: provider.organisation_id,
        display_name: displayName,
        specialty: specialty ?? null,
        str_number: strNumber ?? null,
        language,
        onboarded_at: new Date().toISOString(),
      }).select().single(),
      catch: (e) => new DBError({ message: String(e) })
    })
    if (error) return yield* Effect.fail(new DBError({ message: error.message }))

    // Update Supabase auth user metadata to mark onboarding complete
    yield* Effect.tryPromise({
      try: () => supabaseAdmin.auth.admin.updateUserById(provider.id, {
        user_metadata: { onboarding_complete: true },
      }),
      catch: (e) => new DBError({ message: String(e) })
    })

    yield* auditLog(provider.id, 'provider.profile.updated', `providers/${provider.id}`)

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
