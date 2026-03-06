import type { LiveClinicalEntities } from '@/types/liveAnalysis'

// Each pattern: [regex, parser function]
// Parser receives the RegExpMatchArray and returns the vital value

const PATTERNS = {
  bloodPressure: {
    regex: /\b(\d{2,3})\s*(?:over|\/)\s*(\d{2,3})\b/i,
    parse: (m: RegExpMatchArray) => ({
      systolic: parseInt(m[1], 10),
      diastolic: parseInt(m[2], 10),
      raw: m[0],
    }),
  },
  heartRate: {
    regex: /\b(?:hr|heart rate|pulse)[:\s]+(\d{2,3})\b/i,
    parse: (m: RegExpMatchArray) => ({
      value: parseInt(m[1], 10),
      unit: 'bpm',
      raw: m[0],
    }),
  },
  temperature: {
    regex:
      /\b(?:temp(?:erature)?)[:\s]+(\d{2,3}(?:\.\d)?)\s*(?:degrees?|°)?\s*([CF])?\b/i,
    parse: (m: RegExpMatchArray) => ({
      value: parseFloat(m[1]),
      unit: m[2]?.toUpperCase() ?? 'C',
      raw: m[0],
    }),
  },
  oxygenSaturation: {
    regex:
      /\b(?:sats?|o2|spo2|oxygen(?: saturation)?)[:\s]+(\d{2,3})\s*%?\b/i,
    parse: (m: RegExpMatchArray) => ({
      value: parseInt(m[1], 10),
      unit: '%',
      raw: m[0],
    }),
  },
  respiratoryRate: {
    regex: /\b(?:rr|resp(?:iratory)?(?: rate)?)[:\s]+(\d{1,2})\b/i,
    parse: (m: RegExpMatchArray) => ({
      value: parseInt(m[1], 10),
      unit: 'breaths/min',
      raw: m[0],
    }),
  },
  pain: {
    regex: /\bpain[:\s]+(\d{1,2})\s*(?:out of|\/)\s*10\b/i,
    parse: (m: RegExpMatchArray) => ({
      value: parseInt(m[1], 10),
      unit: '/10',
      raw: m[0],
    }),
  },
  weight: {
    regex: /\b(\d{2,3}(?:\.\d)?)\s*(kg|kilograms?|lbs?|pounds?)\b/i,
    parse: (m: RegExpMatchArray) => ({
      value: parseFloat(m[1]),
      unit: m[2],
      raw: m[0],
    }),
  },
  bloodGlucose: {
    regex:
      /\b(?:bsl|bgl|blood (?:sugar|glucose)|glucose)[:\s]+(\d{1,3}(?:\.\d)?)\b/i,
    parse: (m: RegExpMatchArray) => ({
      value: parseFloat(m[1]),
      raw: m[0],
    }),
  },
} as const

/**
 * Synchronously extract vitals from a single transcript segment via regex.
 * Zero latency. Safe to call on every Deepgram final segment.
 * Returns only the fields that were newly found — caller merges into state.
 */
export function extractVitalsFromSegment(
  segment: string,
  segmentIndex: number,
  currentEntities: LiveClinicalEntities,
): Partial<LiveClinicalEntities['vitals']> {
  const delta: Partial<LiveClinicalEntities['vitals']> = {}

  for (const [key, { regex, parse }] of Object.entries(PATTERNS)) {
    if (currentEntities.vitals[key as keyof typeof currentEntities.vitals]) {
      continue
    }

    const match = segment.match(regex)
    if (match) {
      ;(delta as any)[key] = {
        ...parse(match),
        capturedAtSegment: segmentIndex,
      }
    }
  }

  return delta
}

