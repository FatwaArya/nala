# Medical Scribe Pipeline Refactor Plan

**Reference:** Medical Scribe AI scaffold (TypeScript + Effect, Deepgram STT, Claude LLM, ICD-10, PubMed, real-time clarifying questions)

**Goal:** Replace external LangGraph API with an in-process Effect pipeline that matches the scaffold structure and [nala_prd.md](nala-be/nala_prd.md) nodes.

---

## Current vs Target Architecture

```mermaid
flowchart TB
    subgraph current [Current]
        Routes[sessions, notes, clinical]
        Fetch[fetch to LANGGRAPH_API_URL]
        ExtAPI[External LangGraph API]
        Routes --> Fetch --> ExtAPI
    end

    subgraph target [Target - Effect Pipeline]
        Routes2[sessions, notes, clinical]
        Pipeline[runPipeline Effect]
        Seq[transcribe, clean, SOAP]
        Par[clarify, icd10, alerts]
        Routes2 --> Pipeline
        Pipeline --> Seq
        Seq --> Par
        Par --> Synthesize[synthesize]
        Seq --> Deepgram[Deepgram API]
        Seq --> LLM[LLM Antigravity]
        Par --> LLM
        Par --> Supabase[Supabase pgvector]
    end
```

---

## Reference: Medical Scribe Scaffold

| Component | Scaffold | Nala adaptation |
|-----------|----------|-----------------|
| **Orchestration** | Effect.gen + Effect.all | Same; no LangGraph SDK |
| **State** | MedicalSessionState interface | ClinicalSessionState (PRD-aligned) |
| **Services** | DeepgramService, LlmService, Icd10Service, PubmedService | Add AlertsService; ICD10 uses Supabase pgvector |
| **Nodes** | transcribe, clean, soap, clarify, icd10, pubmed, synthesize | transcribe, clean, soap, clarify, icd10, alerts, synthesize |
| **Parallel** | clarify + icd10 + pubmed (Effect.all concurrency: 3) | clarify + icd10 + alerts |
| **Streaming** | streamComplete + onChunk for clarifying questions | Same; wire onChunk to SSE for frontend |
| **Audio** | readFileSync (local path) | Fetch from Supabase Storage signed URL |

---

## Project Structure (Scaffold-Aligned)

```
nala-be/src/
  state.ts              # Domain types + tagged errors (extend existing errors.ts)
  pipeline.ts           # runPipeline: Effect.gen + Effect.all
  index.ts              # Entry (Hono app; pipeline invoked from routes)
  services/
    deepgram.ts         # STT (nova-2-medical, diarize); fetch from Storage URL
    llm.ts              # LLM (Anthropic/Antigravity, complete + completeJson + streamComplete)
  nodes/
    index.ts            # transcribe, clean, soap, clarify, icd10, alerts, synthesize
  tools/
    icd10.ts            # ICD-10 lookup (Supabase pgvector + LLM re-rank)
    alerts.ts           # Clinical alerts (LLM prompt; allergy, interaction, etc.)
  routes/
    sessions.ts         # POST /process -> runPipeline, stream to SSE
    notes.ts            # POST /suggest -> LlmService.complete
    clinical.ts         # diagnose -> Icd10Service; alerts -> AlertsService
```

---

## 1. Dependencies

Add to [nala-be/package.json](nala-be/package.json):

```json
"@anthropic-ai/sdk": "^0.32.0",
"@deepgram/sdk": "^3.9.0"
```

Already present: `effect`, `@effect/platform`, `@supabase/supabase-js`. **No LangGraph SDK.**

---

## 2. State and Tagged Errors

Create [nala-be/src/state.ts](nala-be/src/state.ts) (or extend [nala-be/src/errors.ts](nala-be/src/errors.ts)):

```ts
// Domain types (scaffold reference)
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
  probability?: number  // for PRD compatibility
}

export interface ClinicalAlert {
  category: string
  severity: string
  message: string
}

export interface ClinicalSessionState {
  sessionId: string
  audioPath: string
  rawTranscript: string
  cleanedTranscript: string
  soapNotes: SoapNotes
  clarifyingQuestions: string[]
  icd10Candidates: Icd10Candidate[]
  alerts: ClinicalAlert[]
  finalReport?: FinalReport
}

// Tagged errors (scaffold pattern)
export class TranscriptionError { readonly _tag = "TranscriptionError"; constructor(readonly message: string, readonly cause?: unknown) {} }
export class LlmError { readonly _tag = "LlmError"; constructor(readonly message: string, readonly cause?: unknown) {} }
export class Icd10LookupError { readonly _tag = "Icd10LookupError"; ... }
export class AlertsError { readonly _tag = "AlertsError"; ... }
export type PipelineError = TranscriptionError | LlmError | Icd10LookupError | AlertsError
```

---

## 3. Services (Effect Layers)

### 3.1 DeepgramService ([nala-be/src/services/deepgram.ts](nala-be/src/services/deepgram.ts))

- **Interface:** `transcribe: (audioUrl: string) => Effect.Effect<string, TranscriptionError>`
- **Implementation:** Fetch audio from URL (Supabase signed URL), call `@deepgram/sdk` prerecorded transcribe with `nova-2-medical`, `diarize: true`, `language: "id"` (or configurable)
- **Scaffold reference:** `src/services/deepgram.ts` — adapt `readFileSync` to `fetch(audioUrl)` for Workers

### 3.2 LlmService ([nala-be/src/services/llm.ts](nala-be/src/services/llm.ts))

- **Interface:** `complete`, `completeJson`, `streamComplete(system, user, onChunk)`
- **Implementation:** `@anthropic-ai/sdk` with `baseURL: LANGGRAPH_API_URL` (Antigravity), `apiKey: LANGCHAIN_API_KEY`, `model: LANGCHAIN_MODEL`
- **Scaffold reference:** `src/services/llm.ts` — use `Anthropic({ baseURL, apiKey })` for proxy

### 3.3 Icd10Service ([nala-be/src/tools/icd10.ts](nala-be/src/tools/icd10.ts))

- **Interface:** `lookup: (terms: string[], sessionId: string) => Effect.Effect<Icd10Candidate[], Icd10LookupError>`
- **Implementation:** Supabase pgvector similarity on `icd10_codes` + LLM re-rank (or NLM Clinical Tables as fallback)
- **Scaffold reference:** `src/tools/icd10.ts` — replace NLM fetch with Supabase RPC or vector search

### 3.4 AlertsService ([nala-be/src/tools/alerts.ts](nala-be/src/tools/alerts.ts))

- **Interface:** `check: (soap: SoapNotes, codes: Icd10Candidate[]) => Effect.Effect<ClinicalAlert[], AlertsError>`
- **Implementation:** LLM prompt for allergy, drug_interaction, contradiction, gap, dosage (PRD categories)
- **New;** no scaffold equivalent (scaffold has PubMed instead)

---

## 4. Pipeline Nodes

Create [nala-be/src/nodes/index.ts](nala-be/src/nodes/index.ts):

| Node | Input | Output | Effect |
|------|-------|--------|--------|
| **transcribeNode** | audioPath | rawTranscript | DeepgramService.transcribe(signedUrl) |
| **cleanTranscriptNode** | rawTranscript | cleanedTranscript | LlmService.complete (fix terms, label speakers) |
| **soapNode** | cleanedTranscript | soapNotes | LlmService.completeJson |
| **clarifyNode** | soapNotes, cleanedTranscript | clarifyingQuestions | LlmService.streamComplete + onChunk |
| **icd10Node** | soapNotes.assessment | icd10Candidates | Icd10Service.lookup |
| **alertsNode** | soapNotes, icd10Candidates | alerts | AlertsService.check |
| **synthesizeNode** | all | finalReport | Build FinalReport |

**Parallel stage:** After SOAP, run `Effect.all([clarifyNode, icd10Node, alertsNode], { concurrency: 3 })` — same pattern as scaffold.

---

## 5. Pipeline Definition

Create [nala-be/src/pipeline.ts](nala-be/src/pipeline.ts):

```ts
export const runPipeline = (input: { sessionId: string; audioPath: string }) =>
  Effect.gen(function* () {
    const s1 = yield* transcribeNode(initialState)
    const s2 = yield* cleanTranscriptNode(s1)
    const s3 = yield* soapNode(s2)
    const [withClarify, withIcd10, withAlerts] = yield* Effect.all(
      [clarifyNode(s3), icd10Node(s3), alertsNode(s3)],
      { concurrency: 3 }
    )
    const merged = { ...s3, clarifyingQuestions: ..., icd10Candidates: ..., alerts: ... }
    return yield* synthesizeNode(merged)
  })
```

**Streaming variant:** For SSE, use `streamComplete` in clarifyNode; pass `onChunk` that writes to an SSE sink. Optionally emit progress events (stage: 'soap', 'icd', etc.) as each parallel branch completes.

---

## 6. Route Updates

| Route | Change |
|-------|--------|
| **POST /sessions/:id/process** | Provide AppLayer, run `runPipeline`. Stream clarify output via onChunk -> SSE. Persist SOAP, codes, alerts to Supabase at end. |
| **GET /sessions/:id/process/stream** | Remove; process returns SSE directly or use fire-and-forget + polling (current fallback) |
| **GET /sessions/:id/transcribe** | Use transcribeNode only (or small Effect.gen) |
| **POST /notes/suggest** | Use LlmService.complete with SOAP suggest prompt |
| **GET /clinical/diagnose** | Use Icd10Service.lookup + persist to code_suggestions |
| **POST /clinical/alerts** | Use AlertsService.check |

---

## 7. Configuration

[nala-be/wrangler.jsonc](nala-be/wrangler.jsonc):

- `LANGGRAPH_API_URL` -> LLM base URL (Antigravity)
- `LANGCHAIN_API_KEY` -> LLM API key
- `LANGCHAIN_MODEL` -> gemini-3-flash
- `DEEPGRAM_API_KEY` -> STT

Services receive config via Layer (from env at runtime).

---

## 8. Cloudflare Workers Adaptations

- **Audio:** No `readFileSync`; fetch signed URL from Supabase Storage
- **Streaming:** `onChunk` writes to `TransformStream` or SSE `res.write`; no `process.stdout.write`
- **CPU time:** Pipeline may exceed 30s; consider Paid plan or Queue/Consumer
- **nodejs_compat:** Enable if `@anthropic-ai/sdk` or `@deepgram/sdk` require Node APIs

---

## 9. Implementation Order

1. Add `@anthropic-ai/sdk`, `@deepgram/sdk`; create `state.ts` with types and tagged errors
2. Create `services/deepgram.ts` (fetch from URL, Workers-compatible)
3. Create `services/llm.ts` (Anthropic with baseURL for Antigravity)
4. Create `tools/icd10.ts` (Supabase pgvector)
5. Create `tools/alerts.ts` (LLM prompt)
6. Create `nodes/index.ts` (all nodes)
7. Create `pipeline.ts` (runPipeline)
8. Replace [nala-be/src/services/LangGraph.ts](nala-be/src/services/LangGraph.ts) with PipelineService that runs `runPipeline` and optionally streams
9. Update `sessions.ts`, `notes.ts`, `clinical.ts` to use new services
10. Remove fetch-based LangGraph calls; delete or repurpose LANGGRAPH_API_URL

---

## Code Reference: Scaffold Snippets

**Pipeline flow (scaffold):**
```ts
const s1 = yield* transcribeNode(initialState)
const s2 = yield* cleanTranscriptNode(s1)
const s3 = yield* soapNode(s2)
const [withClarify, withIcd10, withPubmed] = yield* Effect.all(
  [clarifyNode(s3), icd10Node(s3), pubmedNode(s3)],
  { concurrency: 3 }
)
```

**Streaming clarifying questions (scaffold):**
```ts
const onChunk = (chunk: string) => {
  buffer += chunk
  const lines = buffer.split("\n")
  buffer = lines.pop() ?? ""
  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed.length > 0) {
      questions.push(trimmed)
      process.stdout.write(`  ${questionIndex++}. ${trimmed}\n`)  // -> SSE in nala
    }
  }
}
yield* llm.streamComplete(system, user, onChunk)
```

**LlmService interface (scaffold):**
```ts
complete: (system: string, user: string) => Effect.Effect<string, LlmError>
completeJson: <T>(system: string, user: string) => Effect.Effect<T, LlmError>
streamComplete: (system: string, user: string, onChunk: (chunk: string) => void) => Effect.Effect<string, LlmError>
```
