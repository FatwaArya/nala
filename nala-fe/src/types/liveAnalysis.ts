// ─── Entities ───────────────────────────────────────────────────────────────

export interface VitalSign {
  value: number | string
  unit?: string
  raw: string // original spoken text that was parsed
  capturedAtSegment: number // segment index when this was captured
}

export interface LiveClinicalEntities {
  vitals: {
    bloodPressure?: {
      systolic: number
      diastolic: number
      raw: string
      capturedAtSegment: number
    }
    heartRate?: VitalSign
    temperature?: VitalSign
    respiratoryRate?: VitalSign
    oxygenSaturation?: VitalSign
    weight?: VitalSign
    height?: VitalSign
    bloodGlucose?: VitalSign
    pain?: VitalSign // pain scale 0-10
  }
  chiefComplaint?: string
  symptoms: Array<{
    name: string
    duration?: string
    severity?: string
    onset?: string
    location?: string
    character?: string
    aggravating?: string[]
    relieving?: string[]
    raw: string
    capturedAtSegment: number
  }>
  medications: Array<{
    name: string
    dose?: string
    frequency?: string
    route?: string
    status: 'current' | 'stopped' | 'allergy'
    raw: string
    capturedAtSegment: number
  }>
  allergies: Array<{
    substance: string
    reaction?: string
    raw: string
    capturedAtSegment: number
  }>
  medicalHistory: Array<{
    condition: string
    status: 'active' | 'resolved' | 'family'
    raw: string
    capturedAtSegment: number
  }>
  socialHistory: {
    smoking?: { status: string; amount?: string }
    alcohol?: { status: string; frequency?: string }
    drugs?: { status: string; detail?: string }
    occupation?: string
  }
}

export const EMPTY_ENTITIES: LiveClinicalEntities = {
  vitals: {},
  symptoms: [],
  medications: [],
  allergies: [],
  medicalHistory: [],
  socialHistory: {},
}

// ─── Question Lifecycle ──────────────────────────────────────────────────────

export type QuestionStatus =
  | 'shown' // surfaced in UI, no action taken
  | 'asked' // clinician tapped "Ask" — now watching for answer
  | 'answered' // answer detected in transcript
  | 'unanswered' // clinician asked but no answer detected in window
  | 'dismissed' // clinician tapped "Dismiss"

export interface TrackedQuestion {
  id: string // nanoid or uuid
  text: string
  status: QuestionStatus
  surfacedAtOffset: number // char offset in transcript when shown
  surfacedAtSegment: number // segment index when shown
  askedAtOffset?: number // char offset when "Ask" was tapped
  askedAtSegment?: number // segment index when "Ask" was tapped
  answeredAtOffset?: number
  answerSummary?: string // one-sentence summary of detected answer
  answerRaw?: string // raw transcript text that contained the answer
  segmentsWatchedForAnswer: number // how many segments have been checked since "asked"
}

// ─── Live Analysis State (frontend) ─────────────────────────────────────────

export interface LiveAnalysisState {
  entities: LiveClinicalEntities
  entitySegmentCursor: number // segments processed by Tier 2 LLM extractor
  questions: TrackedQuestion[]
  questionTranscriptCursor: number // char offset processed by question generator
  questionGenerationInFlight: boolean
  lastPauseTriggerAt: number
  lastTimerTriggerAt: number
}

// ─── API payloads ────────────────────────────────────────────────────────────

export interface ExtractEntitiesRequest {
  newSegments: string[] // ONLY segments after entitySegmentCursor
  currentEntities: LiveClinicalEntities
  segmentStartIndex: number // what index the newSegments start at
}

export interface ExtractEntitiesResponse {
  entityDelta: Partial<LiveClinicalEntities>
}

export interface AnalyzePartialRequest {
  newContent: string // transcript content after questionTranscriptCursor
  capturedEntities: LiveClinicalEntities
  shownQuestions: string[] // text of questions already shown/asked
  analyzedUpTo: number // cursor to return updated
}

export interface AnalyzePartialResponse {
  question: string | null
  newAnalyzedUpTo: number
}

export interface DetectAnswerRequest {
  question: TrackedQuestion
  newSegmentText: string
  transcriptWindow: string // last 300 chars for context
}

export interface DetectAnswerResponse {
  answered: boolean
  answerSummary?: string
  answerRaw?: string
  entityDelta?: Partial<LiveClinicalEntities> // if answer contained entity data
}

