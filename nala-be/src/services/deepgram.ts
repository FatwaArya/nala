import { Effect } from "effect"
import { createClient } from "@supabase/supabase-js"
import { createClient as createDeepgram } from "@deepgram/sdk"
import { AIError } from "../errors"
import { logger } from "../lib/logger"

export interface DeepgramConfig {
  readonly apiKey: string
  readonly supabaseUrl: string
  readonly supabaseServiceKey: string
  readonly storageBucket: string
}

export interface DeepgramTranscript {
  text: string
  confidence: number | null
}

/** Create a short-lived token for browser Live API use. Avoids exposing the main API key. */
export const grantLiveToken = (apiKey: string, ttlSeconds = 3600) =>
  Effect.tryPromise({
    try: async () => {
      const res = await fetch("https://api.deepgram.com/v1/auth/grant", {
        method: "POST",
        headers: {
          Authorization: `Token ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ttl_seconds: ttlSeconds }),
      })
      if (!res.ok) {
        const text = await res.text()
        throw new Error(`Deepgram grant failed: ${res.status} ${text}`)
      }
      const data = (await res.json()) as { access_token?: string }
      if (!data?.access_token) throw new Error("Deepgram grant: no access_token in response")
      return data.access_token
    },
    catch: (error) => {
      logger.error("deepgram.grantLiveToken.failed", {
        error: String(error),
      })
      return new AIError({
        reason: "timeout",
        detail: error instanceof Error ? error.message : String(error),
      })
    },
  })

export const transcribe = (config: DeepgramConfig, audioPath: string) =>
  Effect.gen(function* () {
    // Create a signed URL for the audio file in Supabase storage
    const signed = yield* Effect.tryPromise({
      try: async () => {
        const supabase = createClient(config.supabaseUrl, config.supabaseServiceKey)
        const { data } = await supabase.storage
          .from(config.storageBucket)
          .createSignedUrl(audioPath, 3600)
        return data
      },
      catch: () => new AIError({ reason: "timeout" }),
    })
    if (!signed?.signedUrl) return yield* Effect.fail(new AIError({ reason: "timeout" }))

    const { result, error } = yield* Effect.tryPromise({
      try: async () => {
        const dg = createDeepgram(config.apiKey)
        return dg.listen.prerecorded.transcribeUrl(
          { url: signed.signedUrl },
          {
            model: "nova-3-medical",
            smart_format: true,
            punctuate: true,
            diarize: true,
          }
        )
      },
      catch: () => new AIError({ reason: "timeout" }),
    })

    if (error) return yield* Effect.fail(new AIError({ reason: "timeout" }))

    const utterances =
      (result?.results as { utterances?: Array<{ speaker: number; transcript: string }> } | undefined)
        ?.utterances ?? []

    const alt =
      (result?.results?.channels?.[0]?.alternatives?.[0] as
        | { transcript?: string; confidence?: number }
        | undefined) ?? undefined

    const transcript =
      utterances.length > 0
        ? utterances.map((u) => `[Speaker ${u.speaker}]: ${u.transcript}`).join("\n")
        : (alt?.transcript ??
            ((result?.results?.channels?.[0]?.alternatives?.[0] as { transcript?: string } | undefined)
              ?.transcript ??
              ""))

    const confidence =
      typeof alt?.confidence === "number"
        ? alt.confidence
        : typeof (result as any)?.results?.channels?.[0]?.alternatives?.[0]?.confidence === "number"
          ? ((result as any).results.channels[0].alternatives[0].confidence as number)
          : null

    return {
      text: transcript,
      confidence,
    } satisfies DeepgramTranscript
  })

/**
 * Fire-and-forget transcription using Deepgram's callback mechanism.
 *
 * This submits a prerecorded audio URL to Deepgram with a `callback` parameter.
 * Deepgram immediately responds with a `request_id`, and later POSTs the
 * transcription result to the provided callback URL.
 *
 * The callback handler is responsible for persisting the transcript.
 */
export const transcribeWithCallback = (
  config: DeepgramConfig,
  audioPath: string,
  callbackUrl: string
) =>
  Effect.gen(function* () {
    const signed = yield* Effect.tryPromise({
      try: async () => {
        const supabase = createClient(config.supabaseUrl, config.supabaseServiceKey)
        const { data } = await supabase.storage
          .from(config.storageBucket)
          .createSignedUrl(audioPath, 3600)
        return data
      },
      catch: () => new AIError({ reason: "timeout" }),
    })
    if (!signed?.signedUrl) return yield* Effect.fail(new AIError({ reason: "timeout" }))

    const { result, error } = yield* Effect.tryPromise({
      try: async () => {
        const dg = createDeepgram(config.apiKey)
        return dg.listen.prerecorded.transcribeUrl(
          { url: signed.signedUrl },
          {
            model: "nova-3-medical",
            smart_format: true,
            punctuate: true,
            diarize: true,
            // Use Deepgram callback mode per docs:
            // https://developers.deepgram.com/docs/callback
            callback: callbackUrl,
          }
        )
      },
      catch: () => new AIError({ reason: "timeout" }),
    })

    if (error) return yield* Effect.fail(new AIError({ reason: "timeout" }))

    const requestId = (result as any)?.request_id ?? null
    if (!requestId) {
      // We still treat this as a failure so callers can surface an error,
      // even though Deepgram may have accepted the job.
      return yield* Effect.fail(new AIError({ reason: "timeout" }))
    }

    return requestId as string
  })
