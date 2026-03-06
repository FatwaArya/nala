# LangGraph AI Pipeline Migration — Implementation Summary

This document describes the changes made to migrate Nala from a multi-assistant LangGraph setup to an in-process LangGraph SDK pipeline aligned with the PRD.

---

## Overview

The migration introduces:

1. **In-process LangGraph SDK pipeline** — StateGraph runs locally in the worker (transcription → clean → SOAP → parallel clarify/ICD/alerts → synthesize)
2. **SSE progress streaming** — POST `/process` returns SSE stream directly (Option B)
3. **ICD-10 persistence** — Diagnose results stored in `code_suggestions` with accept/reject
4. **Ghost text UX** — Amber AI suggestions with Tab to accept, Escape to dismiss
5. **Alert check on save** — Clinical alerts re-run after every note save

---

## Backend Changes

### 1. Pipeline (`nala-be/src/pipeline/`)

- **`state.ts`** — `StateAnnotation`, `SoapNotes`, `Icd10Candidate`, `ClinicalAlert`, `FinalReport`
- **`nodes.ts`** — `transcribeNode`, `cleanNode`, `soapNode`, `parallelNode`, `synthesizeNode`
- **`graph.ts`** — `createPipeline()`, `streamPipelineWithProgress()`

### 2. Services

- **`services/deepgram.ts`** — `transcribe(audioUrl)` via Deepgram prerecorded API (nova-2-medical, diarize, language: id)
- **`services/llm.ts`** — `complete`, `completeJson`, `streamComplete` via `@langchain/anthropic` with Antigravity baseURL

### 3. Tools

- **`tools/icd10.ts`** — LLM-based ICD-10 suggestion + Supabase validation
- **`tools/alerts.ts`** — LLM prompt for allergy, drug_interaction, contradiction, gap, dosage

### 4. Session Routes (`nala-be/src/routes/sessions.ts`)

- **POST `/api/v1/sessions/:id/process`**
  - Runs in-process pipeline via `createPipeline()`
  - Streams SSE progress events directly (no separate run_id)
  - On complete: persists SOAP to `clinical_notes`, ICD to `code_suggestions`, alerts to `clinical_alerts`; updates status to `review`

- **GET `/api/v1/sessions/:id/transcript/stream`**
  - Uses `services/deepgram.transcribe()` directly (no external LangGraph)

### 3. Clinical Routes (`nala-be/src/routes/clinical.ts`)

- **GET `/api/v1/clinical/diagnose`**
  - Deletes existing `code_suggestions` for the session
  - Inserts new rows with `status: 'pending'`, `source: 'ai'`
  - Returns inserted rows including `id` for accept/reject

### 4. Code Suggestions Route (`nala-be/src/routes/code_suggestions.ts` — new)

- **PATCH `/api/v1/code_suggestions/:id`**
  - Payload: `{ status: 'accepted' | 'rejected' }`
  - Verifies session belongs to provider’s org
  - Audit log entry for `code_suggestion.updated`

---

## Frontend Changes

### 1. Pipeline Progress via SSE (`nala-fe/src/hooks/use-sessions.ts`)

- **`usePipelineProgress(sessionId, runId, opts)`**
  - Connects to `GET /sessions/:id/process/stream?run_id=...` with `fetch` and `Authorization` header
  - Parses SSE `data:` lines as JSON
  - Invalidates session query on each event and on `stage: 'complete'`
  - Used alongside polling as primary source during `processing`

### 2. Ghost Text UX (`nala-fe/src/components/ClinicalNoteEditor.tsx`, `nala-fe/src/routes/index.tsx`)

- **ClinicalNoteEditor**
  - New props: `ghostText`, `onAcceptGhost`, `onDismissGhost`
  - Ghost text rendered in amber below the editor with hint: “Tab untuk terima · Esc untuk batal”
  - **Tab** — Inserts ghost text at end of content, persists via `onChangeHtml`, clears ghost
  - **Escape** — Dismisses ghost
  - Ghost cleared when the user types (via `clearGhost` in `onChangeHtml`)

- **Workspace**
  - `ghostText` state per section (subjective, objective, assessment, plan)
  - `handleBlur` calls `useSoapSuggestion` and stores result in `ghostText`
  - `clearGhost(section)` called on every content change

### 3. ICD Accept/Reject (`nala-fe/src/components/IntelligencePane.tsx`, `nala-fe/src/hooks/use-clinical.ts`)

- **`useUpdateCodeSuggestion()`** — `PATCH /code_suggestions/:id` with `{ status }`
- **IntelligencePane**
  - Accept (check) and Reject (X) buttons per code
  - Uses `session.code_suggestions` when available; otherwise `useDiagnose` for live typing
  - Accepted codes styled with mint background

### 4. Alert Check on Save (`nala-fe/src/routes/index.tsx`)

- **`handleChange`** — After `updateNote.mutate` succeeds, calls `checkAlerts.mutate(sessionId)`
- Ensures clinical alerts are re-run on every note save per PRD

---

## Configuration

- **wrangler.jsonc** — `LANGGRAPH_API_URL`, `LANGCHAIN_API_KEY`, `LANGCHAIN_MODEL` for LangGraph/Antigravity proxy
- Pipeline definition (transcription, NER, SOAP, ICD, alerts) lives outside the Hono codebase (LangGraph Studio, Python package, or LangGraph Cloud assistant)

---

## Data Flow

```
User stops recording
  → POST /sessions/:id/audio (upload)
  → POST /sessions/:id/process (start pipeline, get run_id)
  → GET /sessions/:id/process/stream?run_id=... (SSE progress)
  → On each event: invalidate session query
  → On complete: status → review
  → User edits SOAP, blur → POST /notes/suggest (ghost text)
  → User saves → PATCH /notes/:id, POST /clinical/alerts
  → User accepts/rejects ICD → PATCH /code_suggestions/:id
```
