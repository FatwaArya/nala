import { Hono } from 'hono'
import { Effect } from 'effect'
import { debugComplete } from '../services/llm'

type Env = {
  Bindings: {
    LANGGRAPH_API_URL: string
    LANGCHAIN_API_KEY: string
    LANGCHAIN_MODEL?: string
    SUPABASE_URL: string
    SUPABASE_ANON_KEY: string
    SUPABASE_SERVICE_ROLE_KEY: string
    DEEPGRAM_API_KEY: string
    S3_ENDPOINT?: string
    S3_REGION?: string
    S3_ACCESS_KEY_ID?: string
    S3_SECRET_ACCESS_KEY?: string
    S3_BUCKET?: string
  }
  Variables: {
    provider: any
  }
}

export const debug = new Hono<Env>()

debug.get('/llm', async (c) => {
  const baseUrl = c.env.LANGGRAPH_API_URL
  const apiKey = c.env.LANGCHAIN_API_KEY
  const model = c.env.LANGCHAIN_MODEL ?? 'gemini-3-flash'

  if (!baseUrl || !apiKey) {
    return c.json(
      {
        ok: false,
        error: 'Missing LANGGRAPH_API_URL or LANGCHAIN_API_KEY in environment',
      },
      500,
    )
  }

  const eff = debugComplete(
    {
      baseUrl,
      apiKey,
      model,
    },
    'You are a test LLM for Nala. Reply with a very short confirmation.',
    'Say "ok" if you received this.',
  )

  const sandboxed = Effect.sandbox(eff)

  try {
    const result = await Effect.runPromise(sandboxed)
    return c.json({ ok: true, result }, 200)
  } catch (cause) {
    // This will include the full Effect cause / FiberFailure information
    console.error('debug.llm.sandboxed_error', cause)
    return c.json({ ok: false, error: String(cause) }, 500)
  }
}
)

