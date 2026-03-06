## Nala Medical Scribe – Pipeline Overview

This repo is a monorepo for the Nala medical scribe, with a Cloudflare Workers backend and a React (Vite) frontend.

- **Backend** (`nala-be`): audio ingestion, transcription, LangGraph-based clinical pipeline, ICD‑10, alerts, persistence.
- **Frontend** (`nala-fe`): audio recording UI, live clinical analysis, SOAP editor with ghost text, ICD accept/reject, alerts surfacing.

---

## Repo Layout

- `nala-be/` – Cloudflare Worker backend
  - `src/index.ts` – Hono app entry
  - `src/routes/` – HTTP API routes (sessions, notes, clinical, code_suggestions, etc.)
  - `src/pipeline/` – in-process LangGraph pipeline (`state.ts`, `nodes.ts`, `graph.ts`)
  - `src/services/` – integrations (Deepgram STT, LLM)
  - `src/tools/` – ICD‑10 and alerts helpers
- `nala-fe/` – React SPA (TanStack Router, Tailwind)
  - `src/hooks/` – data + realtime hooks (`useLiveClinicalAnalysis`, session hooks, etc.)
  - `src/components/` – clinical note editor, intelligence pane, etc.
  - `src/routes/` – app shell and workspace views
- `MEDICAL_SCRIBE_REFACTOR_PLAN.md` – Effect‑based pipeline refactor plan (future direction)
- `LANGGRAPH_MIGRATION_IMPLEMENTATION.md` – summary of the current LangGraph SDK migration

---

## End‑to‑End Clinical Pipeline

At a high level, the system does:

1. **Recording & upload**
   - Provider records a consultation in the frontend.
   - Audio is uploaded to S3‑compatible storage (`S3_BUCKET`) and linked to a `session`.
2. **Live analysis during recording**
   - Deepgram streams transcripts to the browser.
   - `useLiveClinicalAnalysis` consumes **FINAL** segments and:
     - Extracts vitals and entities incrementally.
     - Generates and tracks live clarifying questions.
     - Detects when questions have been answered.
3. **Post‑recording pipeline**
   - Frontend calls **`POST /api/v1/sessions/:id/process`**.
   - Backend runs the **LangGraph StateGraph** pipeline in‑process and streams progress via SSE.
4. **Review & editing**
   - On completion, SOAP notes, ICD suggestions, and alerts are stored in Supabase.
   - The workspace screen shows:
     - SOAP sections (Subjective, Objective, Assessment, Plan).
     - AI ICD codes with accept/reject.
     - Clinical alerts.
5. **Ongoing assistance**
   - As the provider edits notes:
     - Ghost text suggestions appear per SOAP section.
     - Alerts are re‑evaluated on save.

---

## Backend Pipeline (nala‑be)

### 1. Pipeline stages

The in‑process LangGraph pipeline (see `nala-be/src/pipeline/`) runs these stages:

1. **Transcribe**
   - Input: audio URL for the session.
   - Uses `services/deepgram.transcribe` (Deepgram prerecorded API, `nova-2-medical`, diarization).
   - Output: raw transcript text.
2. **Clean**
   - Input: raw transcript.
   - Uses `services/llm.complete` to normalize text, fix medical terms, and label speakers.
   - Output: cleaned transcript.
3. **SOAP**
   - Input: cleaned transcript.
   - Uses `services/llm.completeJson` to produce structured SOAP notes.
   - Output: `SoapNotes` object (subjective, objective, assessment, plan).
4. **Parallel branch: clarify / ICD / alerts**
   - Runs in parallel:
     - **Clarify questions** – generates additional questions for the provider (streamed).
     - **ICD‑10** – proposes diagnosis codes for the encounter.
     - **Alerts** – highlights potential safety issues.
5. **Synthesize**
   - Combines transcript, SOAP, clarifications, ICD candidates, and alerts into a `FinalReport`.
   - Returns final state to the caller and persists results.

### 2. Services

- **Deepgram service** (`src/services/deepgram.ts`)
  - Fetches audio from storage using a signed URL.
  - Calls Deepgram prerecorded API.
  - Returns transcript text and speaker segments.

- **LLM service** (`src/services/llm.ts`)
  - Uses `@langchain/anthropic` with **Antigravity / LangGraph proxy**:
    - `LANGGRAPH_API_URL` – base URL.
    - `LANGCHAIN_API_KEY` – API key.
    - `LANGCHAIN_MODEL` – current model (e.g. `gemini-3-flash`).
  - Exposes:
    - `complete(system, user)` – text completions.
    - `completeJson<T>(system, user)` – JSON‑structured outputs.
    - `streamComplete(system, user, onChunk)` – server‑side streaming.

### 3. Tools

- **ICD‑10 (`src/tools/icd10.ts`)**
  - Suggests ICD‑10 codes from SOAP assessment / key entities.
  - Validates and persists into Supabase `code_suggestions` table.
  - Supports accept/reject workflow from the frontend.

- **Alerts (`src/tools/alerts.ts`)**
  - LLM prompt that inspects SOAP notes + ICD candidates.
  - Returns `ClinicalAlert` objects (category, severity, message) for:
    - allergy
    - drug_interaction
    - contradiction
    - gaps / missing info
    - dosage issues

### 4. Key backend routes

Route names may differ slightly; conceptually the API surface is:

- **Sessions / pipeline**
  - `POST /api/v1/sessions/:id/process`
    - Starts the LangGraph pipeline.
    - Streams **SSE events** describing pipeline progress and clarifying questions.
  - `GET /api/v1/sessions/:id/transcript/stream`
    - Streams live transcription for the session.

- **Notes / ghost text**
  - `POST /api/v1/notes/suggest`
    - Returns suggested text for a SOAP section, used for ghost text.

- **Clinical**
  - `GET /api/v1/clinical/diagnose`
    - Runs ICD‑10 suggestion flow and stores rows in `code_suggestions`.
  - `POST /api/v1/clinical/alerts`
    - Runs alerts pipeline for the current note content.

- **Code suggestions**
  - `PATCH /api/v1/code_suggestions/:id`
    - Body: `{ "status": "accepted" | "rejected" }`.
    - Used by the frontend accept/reject buttons.

---

## Frontend Pipeline (nala‑fe)

### 1. Live clinical analysis

`useLiveClinicalAnalysis` (`src/hooks/useLiveClinicalAnalysis.ts`) is the client‑side orchestrator for live assistance:

- Subscribes to **Deepgram FINAL segments** and utterance‑end events.
- Maintains:
  - incremental entities (vitals, chief complaint, symptoms, medications, etc.),
  - a list of tracked clarifying questions and their status.
- Calls backend endpoints:
  - `POST /sessions/:id/extract-entities` – tier‑2 entity extraction on segments.
  - `POST /sessions/:id/analyze-partial` – generates new clarifying questions.
  - `POST /sessions/:id/detect-answer` – detects if a question has been answered in a transcript window.
- Produces a payload (`getPipelinePayload`) that the server‑side pipeline can also use (captured entities + tracked questions).

### 2. SSE pipeline progress

The frontend subscribes to the backend pipeline via an SSE hook (see `LANGGRAPH_MIGRATION_IMPLEMENTATION.md`):

- Connects to `GET /sessions/:id/process/stream?...`.
- Parses each `data:` line as JSON event (`stage`, `progress`, `question`, etc.).
- Invalidates the session query on every event and when `stage: 'complete'`.

### 3. SOAP editor & ghost text

- **ClinicalNoteEditor**
  - Renders rich‑text SOAP sections (Tiptap).
  - Accepts:
    - `ghostText` – ghost suggestion for the current section.
    - `onAcceptGhost` – called on **Tab** to append ghost text and persist.
    - `onDismissGhost` – called on **Escape** to clear suggestions.

- **Workspace screen**
  - Tracks per‑section `ghostText` state.
  - On blur of a section, calls a hook like `useSoapSuggestion` which:
    - Hits `POST /notes/suggest`.
    - Stores suggestions for that section only.
  - Clears ghost text as soon as the user types.

### 4. ICD‑10 UX

- **IntelligencePane**
  - Displays current ICD‑10 suggestions from `session.code_suggestions`.
  - Provides **Accept** (✓) and **Reject** (✕) actions.
  - Uses `useUpdateCodeSuggestion` to `PATCH /code_suggestions/:id`.
  - Accepted codes are visually highlighted.

### 5. Alerts on save

- After note content is saved (e.g. via `updateNote.mutate`), the frontend:
  - Calls `checkAlerts.mutate(sessionId)` → `POST /clinical/alerts`.
  - Refreshes session data to show updated alerts in the UI.

---

## Running the Project Locally

### 1. Prerequisites

- Node.js (LTS) and `pnpm`.
- Supabase instance (or project) with required schema.
- API keys / secrets:
  - `LANGCHAIN_API_KEY` (for the Antigravity / LangGraph proxy).
  - `DEEPGRAM_API_KEY`.
  - `SUPABASE_SERVICE_ROLE_KEY`.
  - Optional S3 credentials (`S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`).

### 2. Environment variables

Use `.dev.vars.example` as a reference and create `.dev.vars` files:

- Backend (`nala-be/.dev.vars`):
  - `LANGGRAPH_API_URL`
  - `LANGCHAIN_API_KEY`
  - `LANGCHAIN_MODEL`
  - `DEEPGRAM_API_KEY`
  - `SUPABASE_SERVICE_ROLE_KEY`
  - `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` (as needed)

### 3. Backend

```bash
cd nala-be
pnpm install
pnpm run dev
```

This starts the Cloudflare Worker locally via `wrangler dev`.

### 4. Frontend

```bash
cd nala-fe
pnpm install
pnpm run dev
```

The app runs on `http://localhost:3000` by default.

---

## Future: Effect‑based Pipeline

`MEDICAL_SCRIBE_REFACTOR_PLAN.md` describes a future refactor where the LangGraph pipeline is replaced by a pure **Effect‑TS** pipeline:

- `runPipeline` implemented with `Effect.gen` and `Effect.all` instead of the LangGraph SDK.
- Services implemented as `Effect` layers (`DeepgramService`, `LlmService`, `Icd10Service`, `AlertsService`).
- Nodes (`transcribe`, `clean`, `soap`, `clarify`, `icd10`, `alerts`, `synthesize`) moved into `nala-be/src/nodes`.

When this refactor lands, this README should still be mostly accurate conceptually—the orchestration engine changes (LangGraph → Effect), but the **clinical pipeline stages and UX remain the same**.

