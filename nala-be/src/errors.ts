import { Schema } from 'effect'

export const AuthErrorReason = Schema.Literal(
  'invalid_token',
  'expired',
  'not_found',
  'invalid_credentials',
  'user_not_found',
  'email_not_confirmed',
  'invalid_email',
  'invalid_password',
  'user_disabled',
  'unknown_error'
)
export type AuthErrorReason = typeof AuthErrorReason.Type

export class AuthError extends Schema.TaggedError<AuthError>()('AuthError', {
  reason: AuthErrorReason,
}) {}

export class DBError extends Schema.TaggedError<DBError>()('DBError', {
  message: Schema.String,
  query: Schema.optional(Schema.String),
}) {}

export class AIError extends Schema.TaggedError<AIError>()('AIError', {
  reason: Schema.Literal('hallucination_detected', 'timeout', 'context_limit'),
  detail: Schema.optional(Schema.String),
}) {}

export class ValidationError extends Schema.TaggedError<ValidationError>()('ValidationError', {
  field: Schema.String,
  message: Schema.String,
}) {}

export type AppError = AuthError | DBError | AIError | ValidationError
