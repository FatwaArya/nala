import 'dotenv/config'
import { z } from 'zod'

const envSchema = z.object({
  PORT: z.coerce.number().default(3001),
  DATABASE_URL: z.string(),
  SUPABASE_URL: z.string(),
  SUPABASE_ANON_KEY: z.string(),
  SUPABASE_SERVICE_ROLE_KEY: z.string(),
  LANGGRAPH_API_URL: z.string(),
  LANGCHAIN_API_KEY: z.string(),
  LANGCHAIN_MODEL: z.string().default('claude-sonnet-4-6'),
  // LangSmith tracing
  LANGSMITH_TRACING: z.coerce.boolean().default(false),
  LANGSMITH_ENDPOINT: z.string().default('https://api.smith.langchain.com'),
  LANGSMITH_API_KEY: z.string().optional(),
  LANGSMITH_PROJECT: z.string().default('default'),
  DEEPGRAM_API_KEY: z.string(),
  DEEPGRAM_CALLBACK_SECRET: z.string().optional(),
  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_BUCKET: z.string().optional(),
})

export const env = envSchema.parse(process.env)
export type Env = z.infer<typeof envSchema>
