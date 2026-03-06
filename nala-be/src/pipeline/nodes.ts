import { Effect } from "effect"
import { createClient } from "@supabase/supabase-js"
import * as deepgram from "../services/deepgram"
import * as llm from "../services/llm"
import * as pubmed from "../services/pubmed"
import * as icd10 from "../tools/icd10"
import * as alerts from "../tools/alerts"
import type { PipelineState, SoapNotes, ClinicalAlert } from "./state"
import type { LiveClinicalEntities } from "./liveAnalysis"
import { logger } from "../lib/logger"

export interface PipelineConfig {
  deepgram: deepgram.DeepgramConfig
  llm: { baseUrl: string; apiKey: string; model: string }
  supabase: { url: string; serviceKey: string }
}

const llmConfig = (config: PipelineConfig) => ({
  baseUrl: config.llm.baseUrl,
  apiKey: config.llm.apiKey,
  model: config.llm.model,
})

export function createNodes(config: PipelineConfig) {
  const supabaseAdmin = createClient(config.supabase.url, config.supabase.serviceKey)
  const transcribeNode = async (state: PipelineState): Promise<Partial<PipelineState>> => {
    // If transcript was already resolved by the route handler, it will be
    // injected into initial state. This node only runs when transcript = null.
    if (state.rawTranscript) {
      // Should never reach here if route handler works correctly.
      // Log a warning — this indicates the gate in sessions.ts was bypassed.
      logger.warn("transcribeNode called with rawTranscript already present", {
        sessionId: state.sessionId,
      })
      return {}
    }

    if (!state.audioPath) {
      throw new Error(`transcribeNode: audioPath is null for session ${state.sessionId}`)
    }

    const transcript = await Effect.runPromise(
      deepgram.transcribe(config.deepgram, state.audioPath)
    )

    return {
      rawTranscript: transcript.text,
      transcriptConfidence: transcript.confidence ?? null,
    }
  }

  const cleanNode = async (state: PipelineState): Promise<Partial<PipelineState>> => {
    if (!state.rawTranscript || state.rawTranscript.trim().length < 50) {
      throw new Error("cleanNode: rawTranscript is empty or too short to clean")
    }

    const system = `You are a medical transcription editor. Clean and format the transcript: fix medical terms, label speakers (Dokter:, Pasien:), fix typos. Output the cleaned transcript only.`
    const cleaned = await Effect.runPromise(
      llm.complete(llmConfig(config), system, state.rawTranscript)
    )
    return { cleanedTranscript: cleaned }
  }

  const soapNode = async (state: PipelineState): Promise<Partial<PipelineState>> => {
    const entitySeed = buildEntitySummary(state.capturedEntities)

    const system = `You are a medical scribe. Convert the clinical transcript into SOAP format.
Respond with JSON only: { "subjective": "...", "objective": "...", "assessment": "...", "plan": "..." }`

    const user = `Pre-extracted clinical entities (incorporate these directly, do not re-derive):
${entitySeed}

Also incorporate answers from these tracked questions:
${state.trackedQuestions
  .filter((q) => q.status === "answered" && q.answerSummary)
  .map((q) => `Q: ${q.text}\nA: ${q.answerSummary}`)
  .join("\n\n")}

Full cleaned transcript:
"""
${state.cleanedTranscript}
"""` as string

    const soap = await Effect.runPromise(
      llm.completeJson<SoapNotes>(llmConfig(config), system, user)
    )
    return { soapNotes: soap }
  }

  const generateClarifyingQuestions = async (
    soapNotes: SoapNotes,
    cleanedTranscript: string
  ): Promise<string[]> => {
    const system = `Based on the SOAP note and transcript, generate 0-3 clarifying questions the provider might want to ask. One question per line. Output only the questions, no numbering.`
    const user = `SOAP: ${JSON.stringify(soapNotes)}\n\nTranscript excerpt: ${cleanedTranscript.slice(
      0,
      500
    )}`

    let buffer = ""
    const questions: string[] = []
    const full = await Effect.runPromise(
      llm.streamComplete(llmConfig(config), system, user, (chunk) => {
        buffer += chunk
        const lines = buffer.split("\n")
        buffer = lines.pop() ?? ""
        for (const line of lines) {
          const q = line.trim()
          if (q.length > 0) questions.push(q)
        }
      })
    )
    if (buffer.trim().length > 0) questions.push(buffer.trim())

    if (questions.length > 0) {
      return questions
    }

    return full
      .split("\n")
      .map((q) => q.trim())
      .filter((q) => q.length > 0)
  }

  const deduplicateQuestions = async (
    newQuestions: string[],
    existingQuestions: string[]
  ): Promise<string[]> => {
    if (existingQuestions.length === 0) return newQuestions

    const prompt = `Given these already-asked questions:
${existingQuestions.map((q) => `- ${q}`).join("\n")}

Filter this list to remove any questions that are semantically equivalent to the above.
Return a JSON array of strings. Return [] if all are duplicates.

Questions to filter:
${JSON.stringify(newQuestions)}`

    try {
      const text = await Effect.runPromise(
        llm.complete(
          llmConfig(config),
          "You are a helpful assistant that filters out semantically duplicate clinical clarifying questions.",
          prompt
        )
      )
      const cleaned = text.replace(/^```json\s*/i, "").replace(/\s*```$/i, "").trim()
      const parsed = JSON.parse(cleaned) as string[]
      if (Array.isArray(parsed)) {
        return parsed.filter((q) => typeof q === "string" && q.trim().length > 0)
      }
      return newQuestions
    } catch {
      return newQuestions
    }
  }

  const clarifyNode = async (state: PipelineState): Promise<Partial<PipelineState>> => {
    if (!state.soapNotes || !state.cleanedTranscript) {
      return { clarifyingQuestions: [] }
    }

    const questions = await generateClarifyingQuestions(state.soapNotes, state.cleanedTranscript)

    const alreadyHandled = [
      ...(state.liveQuestionsShown ?? []),
      ...state.trackedQuestions
        .filter((q) => q.status === "answered")
        .map((q) => q.text),
    ]

    const deduplicated = await deduplicateQuestions(questions, alreadyHandled)

    return { clarifyingQuestions: deduplicated }
  }

  const icd10Node = async (state: PipelineState): Promise<Partial<PipelineState>> => {
    if (!state.soapNotes) return { icd10Candidates: [] }

    const icd10Result = await Effect.runPromise(
      icd10.lookupIcd10(
        {
          llmBaseUrl: config.llm.baseUrl,
          llmApiKey: config.llm.apiKey,
          llmModel: config.llm.model,
        },
        state.soapNotes.assessment,
        supabaseAdmin
      )
    )

    return { icd10Candidates: icd10Result }
  }

  const pubmedNode = async (state: PipelineState): Promise<Partial<PipelineState>> => {
    if (!state.soapNotes) return { references: [] }
    const referencesResult = await Effect.runPromise(pubmed.searchPubMed(state.soapNotes.assessment))
    return { references: referencesResult }
  }

  const alertsNode = async (state: PipelineState): Promise<Partial<PipelineState>> => {
    // icd10Candidates is now guaranteed to be populated before this runs
    if (!state.icd10Candidates || state.icd10Candidates.length === 0 || !state.soapNotes) {
      return { alerts: [] }
    }

    const alertList = await Effect.runPromise(
      alerts.checkAlerts(
        {
          llmBaseUrl: config.llm.baseUrl,
          llmApiKey: config.llm.apiKey,
          llmModel: config.llm.model,
        },
        state.soapNotes,
        state.icd10Candidates
      )
    )

    return { alerts: alertList }
  }

  return {
    transcribeNode,
    cleanNode,
    soapNode,
    clarifyNode,
    icd10Node,
    pubmedNode,
    alertsNode,
  }
}

function buildEntitySummary(entities: LiveClinicalEntities): string {
  const lines: string[] = []
  const v = entities.vitals
  if (v.bloodPressure) {
    lines.push(`BP: ${v.bloodPressure.systolic}/${v.bloodPressure.diastolic}`)
  }
  if (v.heartRate) {
    lines.push(`HR: ${v.heartRate.value} ${v.heartRate.unit ?? ""}`.trim())
  }
  if (v.temperature) {
    lines.push(`Temp: ${v.temperature.value}°${v.temperature.unit ?? ""}`.trim())
  }
  if (v.oxygenSaturation) {
    lines.push(`SpO2: ${v.oxygenSaturation.value}%`)
  }
  if (v.pain) {
    lines.push(`Pain: ${v.pain.value}/10`)
  }
  if (entities.chiefComplaint) {
    lines.push(`Chief complaint: ${entities.chiefComplaint}`)
  }
  if (entities.symptoms.length) {
    lines.push(
      `Symptoms: ${entities.symptoms.map((s) => s.name).join(", ")}`,
    )
  }
  if (entities.medications.length) {
    lines.push(
      `Medications: ${entities.medications.map((m) => m.name).join(", ")}`,
    )
  }
  if (entities.allergies.length) {
    lines.push(
      `Allergies: ${entities.allergies
        .map((a) => a.substance)
        .join(", ")}`,
    )
  }
  if (entities.medicalHistory.length) {
    lines.push(
      `History: ${entities.medicalHistory
        .map((h) => h.condition)
        .join(", ")}`,
    )
  }
  return lines.length ? lines.join("\n") : "Nothing captured yet."
}
