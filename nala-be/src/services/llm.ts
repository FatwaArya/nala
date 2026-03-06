import { Effect } from "effect"
import { ChatAnthropic } from "@langchain/anthropic"
import { HumanMessage, SystemMessage } from "@langchain/core/messages"
import { AIError } from "../errors"

export interface LlmConfig {
  readonly baseUrl: string
  readonly apiKey: string
  readonly model: string
}

const createLlm = (config: LlmConfig) => {
  const baseUrl = config.baseUrl.replace(/\/$/, "")
  return new ChatAnthropic({
    anthropicApiUrl: baseUrl,
    anthropicApiKey: config.apiKey,
    model: config.model,
    temperature: 0.2,
    // Set explicit, valid sampling params for Gemini-compatible backends
    maxTokens: 2048,
    topK: 40,
    topP: 0.95,
  })
}

const extractText = (content: string | { type: string; text: string }[]): string =>
  typeof content === "string"
    ? content
    : content.map((c) => c.text).join("")

export const complete = (config: LlmConfig, system: string, user: string) =>
  Effect.tryPromise({
    try: async () => {
      const llm = createLlm(config)
      const response = await llm.invoke([
        new SystemMessage(system),
        new HumanMessage(user),
      ])
      return extractText(
        typeof response.content === "string"
          ? response.content
          : (response.content as { type: string; text: string }[]),
      )
    },
    catch: (error) =>
      new AIError({
        reason: "timeout",
        detail:
          error instanceof Error
            ? error.message
            : typeof error === "string"
              ? error
              : JSON.stringify(error),
      }),
  })

// Debug helper: exposes the original Error for sandboxing instead of collapsing
// everything into AIError. Used only by the /debug/llm endpoint.
export const debugComplete = (
  config: LlmConfig,
  system: string,
  user: string,
) =>
  Effect.tryPromise({
    try: async () => {
      const llm = createLlm(config)
      const response = await llm.invoke([
        new SystemMessage(system),
        new HumanMessage(user),
      ])
      return extractText(
        typeof response.content === "string"
          ? response.content
          : (response.content as { type: string; text: string }[]),
      )
    },
    catch: (error) => (error instanceof Error ? error : new Error(String(error))),
  })

export const completeJson = <T>(config: LlmConfig, system: string, user: string) =>
  Effect.gen(function* () {
    const text = yield* complete(
      config,
      system + "\n\nRespond with valid JSON only, no markdown.",
      user
    )
    const cleaned = text.replace(/^```json\s*/i, "").replace(/\s*```$/i, "").trim()
    return yield* Effect.try({
      try: () => JSON.parse(cleaned) as T,
      catch: (error) =>
        new AIError({
          reason: "hallucination_detected",
          detail:
            error instanceof Error
              ? error.message
              : typeof error === "string"
                ? error
                : JSON.stringify(error),
        }),
    })
  })

export const streamComplete = (
  config: LlmConfig,
  system: string,
  user: string,
  onChunk: (chunk: string) => void
) =>
  Effect.tryPromise({
    try: async () => {
      const llm = createLlm(config)
      let full = ""
      const stream = await llm.stream([
        new SystemMessage(system),
        new HumanMessage(user),
      ])
      for await (const chunk of stream) {
        const text = extractText(
          typeof chunk.content === "string" ? chunk.content : (chunk.content as { type: string; text: string }[])
        )
        full += text
        onChunk(text)
      }
      return full
    },
    catch: (error) =>
      new AIError({
        reason: "timeout",
        detail:
          error instanceof Error
            ? error.message
            : typeof error === "string"
              ? error
              : JSON.stringify(error),
      }),
  })
