import { Effect } from "effect"
import { completeJson } from "../services/llm"
import { AIError, DBError } from "../errors"
import type { Icd10Candidate } from "../pipeline/state"

export interface Icd10Config {
  llmBaseUrl: string
  llmApiKey: string
  llmModel: string
}

interface LlmIcd10Response {
  codes: Array<{ code: string; description: string; probability: number }>
}

export const lookupIcd10 = (
  config: Icd10Config,
  assessmentText: string,
  supabaseAdmin: import("@supabase/supabase-js").SupabaseClient
): Effect.Effect<Icd10Candidate[], AIError | DBError> => {
  const system = `You are a medical coding assistant. Given clinical assessment text, suggest relevant ICD-10 codes.
Respond with a JSON object: { "codes": [ { "code": "ICD10_CODE", "description": "Brief description", "probability": 0.0-1.0 } ] }
Suggest 3-10 most relevant codes. Use official ICD-10 format (e.g. J06.9, E11.9).`

  const user = `Assessment text:\n${assessmentText}\n\nSuggest ICD-10 codes as JSON.`

  return Effect.gen(function* () {
    const llmResult = yield* completeJson<LlmIcd10Response>(
      {
        baseUrl: config.llmBaseUrl,
        apiKey: config.llmApiKey,
        model: config.llmModel,
      },
      system,
      user
    )

    const suggested = llmResult.codes ?? []
    if (suggested.length === 0) return []

    const codeValues = suggested.map((s) => s.code)
    const { data: validCodes, error } = yield* Effect.tryPromise({
      try: () =>
        supabaseAdmin
          .from("icd10_codes")
          .select("code, description, is_billable")
          .in("code", codeValues),
      catch: () => new DBError({ message: "Failed to validate ICD-10 codes" }),
    })

    if (error) return yield* Effect.fail(new DBError({ message: error.message }))

    const validCodeSet = new Set((validCodes ?? []).map((c) => c.code))

    return suggested
      .filter((s) => validCodeSet.has(s.code))
      .map((s) => {
        const valid = (validCodes ?? []).find((v) => v.code === s.code)
        const prob = s.probability ?? 0.8
        return {
          code: s.code,
          description: valid?.description ?? s.description,
          confidence: prob >= 0.9 ? "high" : prob >= 0.7 ? "medium" : "low",
          probability: prob,
        } as Icd10Candidate
      })
  })
}
