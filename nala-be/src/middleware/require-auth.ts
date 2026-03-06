import { createMiddleware } from 'hono/factory'
import { Effect } from 'effect'
import { Supabase, SupabaseAdmin, SupabaseLive } from '../services/Supabase'
import { AuthError, DBError } from '../errors'
import { logger } from '../lib/logger'

export const requireAuth = createMiddleware(async (c, next) => {
  const token = c.req.header('Authorization')?.replace('Bearer ', '')
  if (!token) return c.json({ error: new AuthError({ reason: 'invalid_token' }) }, 401)

  const program = Effect.gen(function* () {
    const supabase = yield* Supabase
    const supabaseAdmin = yield* SupabaseAdmin

    const { data, error: authError } = yield* Effect.tryPromise({
      try: () => supabase.auth.getUser(token),
      catch: (e) => new DBError({ message: String(e) })
    })
    const user = data?.user ?? null

    logger.debug('requireAuth.getUser.result', {
      hasUser: !!user,
      hasAuthError: !!authError,
    })

    if (authError || !user) {
      const reason: AuthError['reason'] =
        (authError as any)?.message?.toLowerCase().includes('expired') ? 'expired' : 'invalid_token'
      return yield* Effect.fail(new AuthError({ reason }))
    }

    const { data: provider, error: dbError } = yield* Effect.tryPromise({
      try: () => supabaseAdmin.from('providers')
        .select('*, organisations(*)')
        .eq('id', user.id)
        .single(),
      catch: (e) => new DBError({ message: String(e) })
    })

    logger.debug('requireAuth.provider.lookup', {
      hasProvider: !!provider,
      hasDbError: !!dbError,
    })

    if (dbError) return yield* Effect.fail(new DBError({ message: 'Provider not found' }))

    return provider
  }).pipe(
    Effect.provide(SupabaseLive({
      url: c.env.SUPABASE_URL,
      key: c.env.SUPABASE_ANON_KEY,
      adminKey: c.env.SUPABASE_SERVICE_ROLE_KEY
    }))
  )

  const result = await Effect.runPromise(Effect.either(program))
  if (result._tag === 'Left') {
    logger.warn('requireAuth.failed', { error: result.left })
    const status = result.left._tag === 'AuthError' ? 401 : 500
    return c.json({ error: result.left }, status)
  }

  logger.info('requireAuth.succeeded', {
    providerId: (result.right as any)?.id,
    organisationId: (result.right as any)?.organisation_id,
  })

  c.set('provider', result.right)
  await next()
})
