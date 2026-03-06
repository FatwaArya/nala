import { Effect } from "effect"
import { completeJson } from "../services/llm"
import { AIError } from "../errors"
import type { ClinicalAlert, Icd10Candidate, SoapNotes } from "../pipeline/state"

export interface AlertsConfig {
  llmBaseUrl: string
  llmApiKey: string
  llmModel: string
}

interface LlmAlertsResponse {
  alerts: Array<{ category: string; severity: string; message: string }>
}

export const checkAlerts = (
  config: AlertsConfig,
  soap: SoapNotes,
  codes: Icd10Candidate[]
): Effect.Effect<ClinicalAlert[], never> => {
  const system = `You are a clinical safety assistant. Review the SOAP note and ICD-10 codes for potential issues.
Check for: allergy, drug_interaction, contradiction, gap, dosage.
Respond with JSON: { "alerts": [ { "category": "allergy|drug_interaction|contradiction|gap|dosage", "severity": "high|medium|low", "message": "Brief description" } ] }
Only include alerts if there are genuine concerns. Return empty array if none.`

  const user = `SOAP Note:
Subjective: ${soap.subjective}
Objective: ${soap.objective}
Assessment: ${soap.assessment}
Plan: ${soap.plan}

ICD-10 codes: ${codes.map((c) => `${c.code} - ${c.description}`).join("; ")}

Identify any clinical alerts as JSON.`

  return completeJson<LlmAlertsResponse>(
    {
      baseUrl: config.llmBaseUrl,
      apiKey: config.llmApiKey,
      model: config.llmModel,
    },
    system,
    user
  ).pipe(
    Effect.map((result) =>
      (result.alerts ?? []).map((a) => ({
        category: a.category,
        severity: a.severity,
        message: a.message,
      }))
    ),
    Effect.catchTag('AIError', () => Effect.succeed([] as ClinicalAlert[]))
  )
}
