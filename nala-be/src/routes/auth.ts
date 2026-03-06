import { Hono } from 'hono'
import { Effect } from 'effect'
import { runHandler } from '../lib/run-handler'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { Supabase, SupabaseAdmin, SupabaseLive } from '../services/Supabase'
import { AuthError, DBError } from '../errors'

const RegisterSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  orgName: z.string().min(2).max(120),
})

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
})

const RefreshSchema = z.object({
  refresh_token: z.string().min(1),
})



export const auth = new Hono<{
  Bindings: {
    SUPABASE_URL: string
    SUPABASE_ANON_KEY: string
    SUPABASE_SERVICE_ROLE_KEY: string
  }
}>()

auth.post('/register', zValidator('json', RegisterSchema), async (c) => {
  const { email, password, orgName } = c.req.valid('json')

  const program = Effect.gen(function* () {
    const supabase = yield* Supabase
    const supabaseAdmin = yield* SupabaseAdmin

    // 1. Create Supabase auth user with email/password (confirmed)
    const { data: userResult, error: createError } = yield* Effect.tryPromise({
      try: () => supabaseAdmin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
      }),
      catch: (e) => new DBError({ message: String(e) })
    })
    if (createError || !userResult.user) {
      return yield* Effect.fail(new AuthError({ reason: 'not_found' }))
    }

    // 2. Upsert organisation row using service role
    const slug = orgName
      .toLowerCase()
      .replace(/\s+/g, '-')
      .replace(/[^a-z0-9-]/g, '')

    const { data: org, error: dbError } = yield* Effect.tryPromise({
      try: () => supabaseAdmin
        .from('organisations')
        .upsert({
          slug,
          name: orgName,
        })
        .select()
        .single(),
      catch: (e) => new DBError({ message: String(e) })
    })
    if (dbError) return yield* Effect.fail(new DBError({ message: dbError.message }))

    // 3. Create provider row linked to this user and organisation
    const displayName = email.split('@')[0] ?? email

    const { error: providerError } = yield* Effect.tryPromise({
      try: () => supabaseAdmin
        .from('providers')
        .insert({
          id: userResult.user.id,
          organisation_id: org.id,
          display_name: displayName,
          language: 'id',
          role: 'owner',
        })
        .single(),
      catch: (e) => new DBError({ message: String(e) })
    })
    if (providerError) {
      return yield* Effect.fail(new DBError({ message: providerError.message }))
    }

    // 4. Sign in to obtain a JWT access token
    const { data, error: signInError } = yield* Effect.tryPromise({
      try: () => supabase.auth.signInWithPassword({ email, password }),
      catch: (e) => new DBError({ message: String(e) })
    })
    if (signInError || !data.session) {
      return yield* Effect.fail(new AuthError({ reason: 'invalid_token' }))
    }

    return {
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
      org_id: org.id,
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

  return runHandler(c, program, 201)
})

auth.post('/login', zValidator('json', LoginSchema), async (c) => {
  const { email, password } = c.req.valid('json')

  const program = Effect.gen(function* () {
    const supabase = yield* Supabase

    const { data, error } = yield* Effect.tryPromise({
      try: () => supabase.auth.signInWithPassword({ email, password }),
      catch: () => new AuthError({ reason: 'invalid_token' }),
    })

    if (error) {
      const reason: AuthError['reason'] = (() => {
        switch (error.code) {
          case 'invalid_login_credentials':
            return 'invalid_credentials'
          case 'user_not_found':
            return 'user_not_found'
          case 'email_not_confirmed':
            return 'email_not_confirmed'
          case 'invalid_email':
            return 'invalid_email'
          case 'invalid_password':
            return 'invalid_password'
          case 'user_disabled':
            return 'user_disabled'
          default:
            return 'unknown_error'
        }
      })()

      return yield* Effect.fail(new AuthError({ reason: reason }))
    }

    if (!data.session) {
      return yield* Effect.fail(new AuthError({ reason: 'invalid_token' }))
    }

    return {
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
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

  return runHandler(c, program, 200)
})

auth.post('/refresh', zValidator('json', RefreshSchema), async (c) => {
  const { refresh_token } = c.req.valid('json')

  const program = Effect.gen(function* () {
    const supabase = yield* Supabase

    const { data, error } = yield* Effect.tryPromise({
      try: () => supabase.auth.refreshSession({ refresh_token }),
      catch: (e) => new DBError({ message: String(e) })
    })

    if (error || !data.session) {
      const reason: AuthError['reason'] =
        (error as any)?.message?.toLowerCase().includes('expired')
          ? 'expired'
          : 'invalid_token'
      return yield* Effect.fail(new AuthError({ reason: reason }))
    }

    return {
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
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

  return runHandler(c, program, 200)
})

