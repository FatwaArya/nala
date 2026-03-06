import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { auth } from './routes/auth'
import { sessions } from './routes/sessions'
import { notes } from './routes/notes'
import { clinical } from './routes/clinical'
import { codeSuggestions } from './routes/code_suggestions'
import { providers } from './routes/providers'
import { organisations } from './routes/organisations'
import { templates } from './routes/templates'
import { debug } from './routes/debug'
import { requireAuth } from './middleware/require-auth'
import { logger } from './lib/logger'

type Bindings = {
  SUPABASE_URL: string
  SUPABASE_ANON_KEY: string
  SUPABASE_SERVICE_ROLE_KEY: string
  LANGGRAPH_API_URL: string
  LANGCHAIN_API_KEY: string
  LANGCHAIN_MODEL?: string
  DEEPGRAM_API_KEY: string
  S3_ENDPOINT?: string
  S3_REGION?: string
  S3_ACCESS_KEY_ID?: string
  S3_SECRET_ACCESS_KEY?: string
  S3_BUCKET?: string
}

const app = new Hono<{ Bindings: Bindings }>()

// CORS middleware
app.use('*', cors({
  origin: '*',
  allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization'],
  maxAge: 86400,
}))

// Basic request/response logging
app.use('*', async (c, next) => {
  const start = Date.now()
  const { method } = c.req
  const path = c.req.path
  const query = c.req.query()

  logger.info('http.request', {
    method,
    path,
    query,
  })

  await next()

  const durationMs = Date.now() - start

  logger.info('http.response', {
    method,
    path,
    status: c.res.status,
    durationMs,
  })
})

// Health check
app.get('/', (c) => c.json({ status: 'ok', service: 'nala-api' }))

// Debug routes (no auth) — e.g. /debug/llm
app.route('/debug', debug)

// Public Routes (auth: register, login, refresh)
app.route('/api/v1/auth', auth)

// Protected Routes (Require Auth) — skip for /api/v1/auth
app.use('/api/v1/*', async (c, next) => {
  if (c.req.path.startsWith('/api/v1/auth')) return next()
  return requireAuth(c, next)
})

// Provider routes (auth required, no onboarding guard — needed to complete onboarding)
app.route('/api/v1/providers', providers)
app.route('/api/v1/organisations', organisations)
app.route('/api/v1/templates', templates)

// Clinical Routes (Require Auth only — onboarding is a soft UX flow)
app.route('/api/v1/sessions', sessions)

app.route('/api/v1/notes', notes)

app.route('/api/v1/clinical', clinical)

app.route('/api/v1/code_suggestions', codeSuggestions)

export default app
