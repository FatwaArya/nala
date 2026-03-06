import { Hono } from 'hono'
import { Effect } from 'effect'
import { runHandler } from '../lib/run-handler'
import { z } from 'zod'
import { zValidator } from '@hono/zod-validator'
import { SupabaseAdmin, SupabaseLive } from '../services/Supabase'
import { DBError } from '../errors'
import { auditLog } from '../lib/audit'

const OrganisationSchema = z.object({
  name: z.string().min(2).max(120),
  address: z.string().min(5).max(255),
  phone: z.string().min(6).max(32),
  clinicType: z.enum(['gp', 'specialist', 'hospital', 'puskesmas']),
  bpjsCode: z.string().max(32).optional(),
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

export const organisations = new Hono<Env>()

// PATCH /:id — update organisation onboarding fields
organisations.patch('/:id', zValidator('json', OrganisationSchema), async (c) => {
  const provider = c.get('provider')
  const orgId = c.req.param('id')
  const { name, address, phone, clinicType, bpjsCode } = c.req.valid('json')

  if (!provider?.organisation_id || provider.organisation_id !== orgId) {
    return c.json({ error: { _tag: 'AuthError', message: 'Forbidden' } }, 403)
  }

  if (provider.role !== 'owner' && provider.role !== 'admin') {
    return c.json({ error: { _tag: 'AuthError', message: 'Forbidden' } }, 403)
  }

  const program = Effect.gen(function* () {
    const supabaseAdmin = yield* SupabaseAdmin

    const { data, error } = yield* Effect.tryPromise({
      try: () => supabaseAdmin
        .from('organisations')
        .update({
          name,
          address,
          phone,
          clinic_type: clinicType,
          bpjs_code: bpjsCode ?? null,
        })
        .eq('id', orgId)
        .select()
        .single(),
      catch: (e) => new DBError({ message: String(e) })
    })

    if (error) {
      return yield* Effect.fail(new DBError({ message: error.message }))
    }

    yield* auditLog(provider.id, 'organisation.updated', `organisations/${orgId}`)

    return data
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

