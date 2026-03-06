import { Effect } from 'effect'
import type { Context } from 'hono'
import type { AppError } from '../errors'

type StatusCode = 200 | 201 | 400 | 401 | 403 | 404 | 500

const errorToStatus = (error: AppError): StatusCode => {
  switch (error._tag) {
    case 'AuthError':
      switch (error.reason) {
        case 'invalid_credentials':
        case 'invalid_email':
        case 'invalid_password':
        case 'invalid_token':
        case 'expired':
          return 401
        case 'email_not_confirmed':
        case 'user_disabled':
          return 403
        case 'user_not_found':
        case 'not_found':
          return 404
        case 'unknown_error':
        default:
          return 500
      }
    case 'ValidationError':
      return 400
    case 'DBError':
    case 'AIError':
    default:
      return 500
  }
}

/**
 * Run an Effect program and return a Hono JSON response.
 * Maps error `_tag` to appropriate HTTP status codes.
 */
export const runHandler = async <A>(
  c: Context,
  program: Effect.Effect<A, AppError, never>,
  successStatus: StatusCode = 200,
) => {
  const result = await Effect.runPromise(Effect.either(program))
  if (result._tag === 'Left') {
    return c.json({ error: result.left }, errorToStatus(result.left))
  }
  return c.json(result.right as object, successStatus)
}
