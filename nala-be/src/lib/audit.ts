import { Effect } from 'effect'
import { SupabaseAdmin } from '../services/Supabase'
import { DBError } from '../errors'

export const auditLog = (
  actorId: string,
  action: string,
  resource: string,
  metadata?: Record<string, unknown>
): Effect.Effect<void, DBError, SupabaseAdmin> =>
  Effect.gen(function* () {
    const supabaseAdmin = yield* SupabaseAdmin

    const { error } = yield* Effect.tryPromise({
      try: () =>
        supabaseAdmin.from('audit_log').insert({
          actor_id: actorId,
          action,
          resource,
          metadata: metadata ?? null,
        }),
      catch: () => new DBError({ message: 'Failed to write audit log' }),
    })

    if (error) return yield* Effect.fail(new DBError({ message: error.message }))
  })
