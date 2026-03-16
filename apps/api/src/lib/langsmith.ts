import { Client } from "langsmith"
import { env } from "../env"
import { logger } from "./logger"

let langsmithClient: Client | null = null

/**
 * Initialize LangSmith tracing.
 * LangChain automatically picks up LANGSMITH_* env vars, but this module
 * provides a client for manual tracing and validates configuration at startup.
 */
export function initLangSmith(): Client | null {
  if (!env.LANGSMITH_TRACING) {
    logger.info("LangSmith tracing is disabled")
    return null
  }

  if (!env.LANGSMITH_API_KEY) {
    logger.warn("LangSmith tracing enabled but LANGSMITH_API_KEY is not set")
    return null
  }

  try {
    langsmithClient = new Client({
      apiUrl: env.LANGSMITH_ENDPOINT,
      apiKey: env.LANGSMITH_API_KEY,
    })

    logger.info("LangSmith tracing initialized", {
      project: env.LANGSMITH_PROJECT,
      endpoint: env.LANGSMITH_ENDPOINT,
    })

    return langsmithClient
  } catch (error) {
    logger.error("Failed to initialize LangSmith client", {
      error: error instanceof Error ? error.message : String(error),
    })
    return null
  }
}

/**
 * Get the LangSmith client instance.
 * Returns null if tracing is disabled or not initialized.
 */
export function getLangSmithClient(): Client | null {
  return langsmithClient
}

/**
 * Check if LangSmith tracing is enabled and configured.
 */
export function isLangSmithEnabled(): boolean {
  return env.LANGSMITH_TRACING && !!env.LANGSMITH_API_KEY
}
