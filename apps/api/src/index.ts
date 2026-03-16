import { serve } from '@hono/node-server'
import { app } from './app'
import { env } from './env'
import { initLangSmith } from './lib/langsmith'

// Initialize LangSmith tracing before starting the server
initLangSmith()

const port = env.PORT

console.log(`Nala API starting on port ${port}`)

serve({
  fetch: app.fetch,
  port,
})
