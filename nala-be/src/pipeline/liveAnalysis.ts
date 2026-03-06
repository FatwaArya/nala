// Shared live analysis types for backend pipeline and routes

export interface VitalSign {
  value: number | string
  unit?: string
  raw: string
  capturedAtSegment: number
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
    pain?: VitalSign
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

export type QuestionStatus =
  | 'shown'
  | 'asked'
  | 'answered'
  | 'unanswered'
  | 'dismissed'

export interface TrackedQuestion {
  id: string
  text: string
  status: QuestionStatus
  surfacedAtOffset: number
  surfacedAtSegment: number
  askedAtOffset?: number
  askedAtSegment?: number
  answeredAtOffset?: number
  answerSummary?: string
  answerRaw?: string
  segmentsWatchedForAnswer: number
}

export interface ExtractEntitiesRequest {
  newSegments: string[]
  currentEntities: LiveClinicalEntities
  segmentStartIndex: number
}

export interface ExtractEntitiesResponse {
  entityDelta: Partial<LiveClinicalEntities>
}

export interface AnalyzePartialRequest {
  newContent: string
  capturedEntities: LiveClinicalEntities
  shownQuestions: string[]
  analyzedUpTo: number
}

export interface AnalyzePartialResponse {
  question: string | null
  newAnalyzedUpTo: number
}

export interface DetectAnswerRequest {
  question: TrackedQuestion
  newSegmentText: string
  transcriptWindow: string
}

export interface DetectAnswerResponse {
  answered: boolean
  answerSummary?: string
  answerRaw?: string
  entityDelta?: Partial<LiveClinicalEntities>
}

