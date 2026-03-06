import { Annotation } from "@langchain/langgraph"
import type { LiveClinicalEntities, TrackedQuestion } from "./liveAnalysis"
import { EMPTY_ENTITIES } from "./liveAnalysis"

export interface SoapNotes {
  subjective: string
  objective: string
  assessment: string
  plan: string
}

export interface Icd10Candidate {
  code: string
  description: string
  confidence: "high" | "medium" | "low"
  probability?: number
}

export interface ClinicalAlert {
  category: string
  severity: string
  message: string
}

export interface PubMedReference {
  pmid: string
  title: string
  abstract: string
  url: string
  publishedDate?: string
}

export interface FinalReport {
  sessionId: string
  transcript: string
  soapNotes: SoapNotes
  clarifyingQuestions: string[]
  icd10Candidates: Icd10Candidate[]
  alerts: ClinicalAlert[]
  references: PubMedReference[]
  generatedAt: string
}

export interface ClinicalSessionState {
  sessionId: string
  audioPath: string
  rawTranscript: string | null
  cleanedTranscript: string
  soapNotes: SoapNotes
  clarifyingQuestions: string[]
  icd10Candidates: Icd10Candidate[]
  alerts: ClinicalAlert[]
  references: PubMedReference[]
  finalReport?: FinalReport
}

export const StateAnnotation = Annotation.Root({
  sessionId: Annotation<string>,
  audioPath: Annotation<string>,
  rawTranscript: Annotation<string | null>({
    reducer: (_, right) => (right === undefined ? null : right),
    default: () => null,
  }),
  transcriptConfidence: Annotation<number | null>({
    reducer: (_, next) => (next === undefined ? null : next),
    default: () => null,
  }),
  cleanedTranscript: Annotation<string>({ reducer: (_, right) => right ?? "", default: () => "" }),
  soapNotes: Annotation<SoapNotes | null>({ reducer: (_, right) => right ?? null, default: () => null }),
  clarifyingQuestions: Annotation<string[]>({
    reducer: (left, right) => (Array.isArray(right) ? right : [right]),
    default: () => [],
  }),
  icd10Candidates: Annotation<Icd10Candidate[]>({
    reducer: (left, right) => (Array.isArray(right) ? right : [right]),
    default: () => [],
  }),
  alerts: Annotation<ClinicalAlert[]>({
    reducer: (left, right) => (Array.isArray(right) ? right : [right]),
    default: () => [],
  }),
  references: Annotation<PubMedReference[]>({
    reducer: (left, right) => (Array.isArray(right) ? right : [right]),
    default: () => [],
  }),
  finalReport: Annotation<FinalReport | null>({ reducer: (_, right) => right ?? null, default: () => null }),
  liveQuestionsShown: Annotation<string[]>({
    reducer: (_, next) => next ?? [],
    default: () => [],
  }),
  capturedEntities: Annotation<LiveClinicalEntities>({
    reducer: (_, next) => next ?? EMPTY_ENTITIES,
    default: () => EMPTY_ENTITIES,
  }),
  trackedQuestions: Annotation<TrackedQuestion[]>({
    reducer: (_, next) => next ?? [],
    default: () => [],
  }),
})

export type PipelineState = typeof StateAnnotation.State
