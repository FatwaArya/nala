# Nala Frontend ↔ Backend Integration Guide

> Generated from the current `nala-be` codebase. Covers every endpoint, auth flow, error handling, and TanStack Query integration patterns.

---

## 1. Connection Setup

### Environment Variables

```env
# .env.local
VITE_API_BASE_URL=http://localhost:8787/api/v1
VITE_SUPABASE_URL=https://mwogsydhoivbxbvukwqc.supabase.co
VITE_SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
```

### API Client

Every protected request must include `Authorization: Bearer <access_token>`. Build one shared fetcher:

```typescript
// src/lib/api.ts
const BASE = import.meta.env.VITE_API_BASE_URL // http://localhost:8787/api/v1

export class ApiError extends Error {
  constructor(
    public status: number,
    public body: { error: { _tag: string; reason?: string; message?: string; field?: string; redirect?: string } }
  ) {
    super(body.error?.message ?? body.error?.reason ?? 'Unknown error')
  }
}

export async function api<T>(
  path: string,
  opts: RequestInit & { token?: string | null } = {}
): Promise<T> {
  const { token, ...init } = opts

  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  })

  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: { _tag: 'Unknown' } }))
    throw new ApiError(res.status, body)
  }

  return res.json()
}
```

---

## 2. Authentication Flow

Auth is Supabase magic-link. No passwords.

### Step 1 — Register (send magic link)

```
POST /api/v1/auth/register        (public, no token)
```

| Field     | Type   | Validation         |
| --------- | ------ | ------------------ |
| `email`   | string | valid email        |
| `orgName` | string | 2–120 chars        |

**Request:**
```typescript
api('/auth/register', {
  method: 'POST',
  body: JSON.stringify({ email: 'dr.ayu@clinic.id', orgName: 'Klinik Sehat' }),
})
```

**201 Response:**
```json
{ "message": "Check your email for the magic link.", "org_id": "uuid" }
```

**400 Response (error):**
```json
{ "error": { "_tag": "AuthError", "reason": "not_found" } }
```

### Step 2 — Callback (handled by backend)

```
GET /api/v1/auth/callback?code=<otp_code>     (public)
```

The backend exchanges the OTP for a Supabase session and **redirects** the browser:

- Onboarding incomplete → `302 /onboarding/org?access_token=<jwt>`
- Onboarding complete → `302 /dashboard?access_token=<jwt>`

**Frontend handling:** On the callback route, extract `access_token` from the URL query params and store it:

```typescript
// src/routes/auth/callback.tsx
const { access_token } = Route.useSearch()
if (access_token) {
  localStorage.setItem('nala_token', access_token)
  // Then navigate based on where you ended up
}
```

### Token Storage

Store the `access_token` from the callback redirect and pass it to every API call:

```typescript
export function useToken() {
  return localStorage.getItem('nala_token')
}
```

---

## 3. Error Handling

Every error response follows the same shape:

```json
{
  "error": {
    "_tag": "AuthError" | "DBError" | "AIError" | "ValidationError",
    "reason": "...",      // AuthError, AIError
    "message": "...",     // DBError, ValidationError
    "field": "..."        // ValidationError only
  }
}
```

### HTTP status codes

| Status | Meaning                                              |
| ------ | ---------------------------------------------------- |
| 200    | OK                                                   |
| 201    | Created                                              |
| 400    | Validation / bad request                             |
| 401    | Missing or invalid token                             |
| 403    | Onboarding incomplete (includes `redirect` field)    |
| 500    | Server error                                         |

### Global 403 Onboarding Guard

Any request to `/sessions/*`, `/notes/*`, `/clinical/*` **without completed onboarding** returns:

```json
{
  "error": "Onboarding incomplete",
  "redirect": "/onboarding/profile"    // or "/onboarding/org"
}
```

Handle globally in TanStack Query:

```typescript
// src/lib/query-client.ts
import { QueryClient } from '@tanstack/react-query'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (failureCount, error) => {
        if (error instanceof ApiError) {
          if (error.status === 401 || error.status === 403) return false
        }
        return failureCount < 2
      },
    },
    mutations: {
      onError: (error) => {
        if (error instanceof ApiError && error.status === 403) {
          const redirect = error.body?.redirect
          if (redirect) window.location.href = redirect
        }
      },
    },
  },
})
```

---

## 4. Provider / Onboarding

These endpoints require auth but **no** onboarding guard (you need them to complete onboarding).

### GET /api/v1/providers/me

Returns the current provider profile + nested organisation.

**Response:**
```json
{
  "id": "uuid",
  "organisation_id": "uuid",
  "display_name": "Dr. Ayu",
  "specialty": "GP",
  "str_number": "1234567890",
  "language": "id",
  "role": "owner",
  "onboarded_at": "2026-02-26T...",
  "created_at": "2026-02-26T...",
  "organisations": {
    "id": "uuid",
    "name": "Klinik Sehat",
    "slug": "klinik-sehat",
    "plan": "starter",
    "settings": {}
  }
}
```

```typescript
// src/hooks/use-provider.ts
export const useProvider = () => {
  const token = useToken()
  return useQuery({
    queryKey: ['provider', 'me'],
    queryFn: () => api('/providers/me', { token }),
    enabled: !!token,
  })
}
```

### POST /api/v1/providers/profile

Completes onboarding. Sets `onboarded_at` and marks `onboarding_complete = true` in Supabase auth metadata.

| Field         | Type   | Required | Validation         |
| ------------- | ------ | -------- | ------------------ |
| `displayName` | string | yes      | 2–120 chars        |
| `specialty`   | string | no       |                    |
| `strNumber`   | string | no       | STR licence number |
| `language`    | enum   | no       | `"id"` or `"en"`, default `"id"` |

**Request:**
```typescript
api('/providers/profile', {
  method: 'POST',
  token,
  body: JSON.stringify({
    displayName: 'Dr. Ayu Pratiwi',
    specialty: 'General Practice',
    strNumber: '1234567890',
    language: 'id',
  }),
})
```

**Response:** The upserted provider row.

```typescript
export const useUpdateProfile = () => {
  const token = useToken()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (data: { displayName: string; specialty?: string; strNumber?: string; language?: 'id' | 'en' }) =>
      api('/providers/profile', { method: 'POST', token, body: JSON.stringify(data) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['provider'] })
    },
  })
}
```

---

## 5. Sessions (Clinical Encounters)

All session endpoints require auth + completed onboarding.

### Session Status State Machine

```
recording → processing → review → complete
                ↘ error
```

| Status       | Meaning                                                 |
| ------------ | ------------------------------------------------------- |
| `recording`  | Audio being captured. Editor locked.                    |
| `processing` | LangGraph pipeline running. Show loading skeleton.       |
| `review`     | AI output ready. All panels active. Provider can edit.   |
| `complete`   | Note locked after finalize. Read-only. Export available.  |
| `error`      | Pipeline failed. Show retry option.                      |

### POST /api/v1/sessions — Create session

| Field        | Type   | Required | Default  |
| ------------ | ------ | -------- | -------- |
| `patientRef` | string | no       |          |
| `noteFormat` | enum   | no       | `"SOAP"` |

`noteFormat` options: `"SOAP"`, `"DAP"`, `"BIRP"`

**201 Response:**
```json
{
  "id": "uuid",
  "provider_id": "uuid",
  "organisation_id": "uuid",
  "patient_ref": null,
  "status": "recording",
  "note_format": "SOAP",
  "audio_path": null,
  "created_at": "2026-02-26T..."
}
```

```typescript
export const useCreateSession = () => {
  const token = useToken()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (data: { patientRef?: string; noteFormat?: 'SOAP' | 'DAP' | 'BIRP' }) =>
      api('/sessions', { method: 'POST', token, body: JSON.stringify(data) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sessions'] })
    },
  })
}
```

### GET /api/v1/sessions — List sessions

Returns all sessions for the provider's organisation, newest first. Each session includes its nested `clinical_notes`.

```typescript
export const useSessions = () => {
  const token = useToken()
  return useQuery({
    queryKey: ['sessions'],
    queryFn: () => api('/sessions', { token }),
    enabled: !!token,
  })
}
```

**Response shape:**
```json
[
  {
    "id": "uuid",
    "status": "review",
    "patient_ref": "P-001",
    "note_format": "SOAP",
    "created_at": "2026-02-26T...",
    "clinical_notes": {
      "id": "uuid",
      "subjective": "...",
      "objective": "...",
      "assessment": "...",
      "plan": "...",
      "provider_edited": false,
      "locked": false
    }
  }
]
```

### GET /api/v1/sessions/:id — Session detail

Returns the full session with nested `clinical_notes`, `code_suggestions`, and `clinical_alerts`.

```typescript
export const useSession = (sessionId: string) => {
  const token = useToken()
  return useQuery({
    queryKey: ['sessions', sessionId],
    queryFn: () => api(`/sessions/${sessionId}`, { token }),
    enabled: !!token && !!sessionId,
  })
}
```

**Response shape:**
```json
{
  "id": "uuid",
  "status": "review",
  "clinical_notes": {
    "id": "uuid",
    "subjective": "...",
    "objective": "...",
    "assessment": "...",
    "plan": "...",
    "provider_edited": false,
    "locked": false
  },
  "code_suggestions": [
    { "id": "uuid", "code": "I20.9", "description": "Angina Pectoris", "probability": 0.85, "status": "pending", "source": "ai" }
  ],
  "clinical_alerts": [
    { "id": "uuid", "severity": "critical", "category": "allergy", "message": "...", "acknowledged": false }
  ]
}
```

### POST /api/v1/sessions/:id/audio — Upload audio chunk

**Content-Type: multipart/form-data** (not JSON). Send the audio file in a field named `file`.

```typescript
export const useUploadAudio = () => {
  const token = useToken()

  return useMutation({
    mutationFn: async ({ sessionId, audioBlob }: { sessionId: string; audioBlob: Blob }) => {
      const form = new FormData()
      form.append('file', audioBlob, `chunk-${Date.now()}.wav`)

      const res = await fetch(`${BASE}/sessions/${sessionId}/audio`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        // Do NOT set Content-Type — browser sets multipart boundary automatically
        body: form,
      })
      if (!res.ok) throw new ApiError(res.status, await res.json())
      return res.json()
    },
  })
}
```

**201 Response:**
```json
{ "path": "org-id/session-id/1234567890.wav" }
```

### GET /api/v1/sessions/:id/transcribe — Live transcription (SSE)

Returns a **Server-Sent Events** stream. Each event contains a `data` field with JSON.

```typescript
export function useTranscriptionStream(sessionId: string) {
  const token = useToken()
  const [transcript, setTranscript] = useState<string[]>([])

  useEffect(() => {
    if (!sessionId || !token) return

    const eventSource = new EventSource(
      `${BASE}/sessions/${sessionId}/transcribe`,
      // Note: EventSource doesn't support custom headers natively.
      // You may need to use a library like eventsource-parser with fetch,
      // or pass token as a query param if you modify the backend.
    )

    eventSource.onmessage = (event) => {
      const data = JSON.parse(event.data)
      setTranscript((prev) => [...prev, data])
    }

    eventSource.onerror = () => eventSource.close()

    return () => eventSource.close()
  }, [sessionId, token])

  return transcript
}
```

**Alternative — fetch-based SSE** (supports auth header):

```typescript
async function streamTranscription(sessionId: string, token: string, onChunk: (data: any) => void) {
  const res = await fetch(`${BASE}/sessions/${sessionId}/transcribe`, {
    headers: { Authorization: `Bearer ${token}` },
  })

  const reader = res.body!.getReader()
  const decoder = new TextDecoder()

  while (true) {
    const { done, value } = await reader.read()
    if (done) break

    const text = decoder.decode(value)
    // Parse SSE format: "event: message\ndata: {...}\nid: ...\n\n"
    const lines = text.split('\n')
    for (const line of lines) {
      if (line.startsWith('data: ')) {
        onChunk(JSON.parse(line.slice(6)))
      }
    }
  }
}
```

### POST /api/v1/sessions/:id/process — Trigger AI pipeline

Call after recording ends. Kicks off the full LangGraph pipeline (transcription → NER → SOAP → ICD-10 → alerts).

```typescript
export const useProcessSession = () => {
  const token = useToken()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (sessionId: string) =>
      api(`/sessions/${sessionId}/process`, { method: 'POST', token }),
    onSuccess: (_, sessionId) => {
      queryClient.invalidateQueries({ queryKey: ['sessions', sessionId] })
    },
  })
}
```

**Response:**
```json
{ "status": "processing", "run_id": "langgraph-run-uuid" }
```

After calling this, poll `GET /sessions/:id` until `status` changes from `"processing"` to `"review"` (or `"error"`):

```typescript
// Poll session status every 3s while processing
export const useSessionPolling = (sessionId: string) => {
  const token = useToken()
  return useQuery({
    queryKey: ['sessions', sessionId],
    queryFn: () => api(`/sessions/${sessionId}`, { token }),
    refetchInterval: (query) => {
      const status = query.state.data?.status
      return status === 'processing' ? 3000 : false
    },
    enabled: !!token && !!sessionId,
  })
}
```

### PATCH /api/v1/sessions/:id/finalize — Lock note

Locks the clinical note. **Blocked** if `provider_edited = false` (returns 500 with ValidationError).

```typescript
export const useFinalizeSession = () => {
  const token = useToken()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (sessionId: string) =>
      api(`/sessions/${sessionId}/finalize`, { method: 'PATCH', token }),
    onSuccess: (_, sessionId) => {
      queryClient.invalidateQueries({ queryKey: ['sessions', sessionId] })
    },
  })
}
```

**Success response:**
```json
{ "status": "complete", "locked": true }
```

**Error (not edited):**
```json
{ "error": { "_tag": "ValidationError", "field": "provider_edited", "message": "Note must be reviewed and edited by provider before finalizing" } }
```

### GET /api/v1/sessions/:id/export — FHIR R4 Bundle

Returns a FHIR R4 Bundle JSON containing the Encounter, DocumentReference (note), and Condition (ICD-10 codes).

```typescript
export const useExportSession = () => {
  const token = useToken()

  return useMutation({
    mutationFn: async (sessionId: string) => {
      const bundle = await api(`/sessions/${sessionId}/export`, { token })
      // Trigger download
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `nala-session-${sessionId}.fhir.json`
      a.click()
      URL.revokeObjectURL(url)
      return bundle
    },
  })
}
```

---

## 6. Notes (SOAP Editor)

### POST /api/v1/notes/suggest — AI ghost-text

Request an AI completion for a specific SOAP section. Use with debounced input (800ms after blur/pause).

| Field         | Type   | Validation                                      |
| ------------- | ------ | ----------------------------------------------- |
| `sessionId`   | string | UUID                                            |
| `section`     | enum   | `"subjective"` `"objective"` `"assessment"` `"plan"` |
| `currentText` | string | what the provider has typed so far               |

**Response:**
```json
{ "suggestion": "Patient presents with a 3-day history of..." }
```

```typescript
export const useSoapSuggestion = () => {
  const token = useToken()

  return useMutation({
    mutationFn: (data: { sessionId: string; section: string; currentText: string }) =>
      api<{ suggestion: string }>('/notes/suggest', {
        method: 'POST',
        token,
        body: JSON.stringify(data),
      }),
  })
}
```

**Integration with the ClinicalNoteEditor:**

```typescript
const { mutateAsync: getSuggestion } = useSoapSuggestion()
const [ghostText, setGhostText] = useState<Record<string, string>>({})

const handleBlur = useDebouncedCallback(async (section: string, text: string) => {
  if (text.length < 20) return
  try {
    const { suggestion } = await getSuggestion({ sessionId, section, currentText: text })
    setGhostText((prev) => ({ ...prev, [section]: suggestion }))
  } catch {
    // AI unavailable — silent fail, ghost text just doesn't appear
  }
}, 800)
```

### PATCH /api/v1/notes/:id — Save provider edits

All fields optional. Automatically sets `provider_edited = true` and `edited_at`.

| Field        | Type   | Required |
| ------------ | ------ | -------- |
| `subjective` | string | no       |
| `objective`  | string | no       |
| `assessment` | string | no       |
| `plan`       | string | no       |

```typescript
export const useUpdateNote = () => {
  const token = useToken()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ noteId, ...data }: { noteId: string; subjective?: string; objective?: string; assessment?: string; plan?: string }) =>
      api(`/notes/${noteId}`, { method: 'PATCH', token, body: JSON.stringify(data) }),
    onSuccess: (_, { noteId }) => {
      queryClient.invalidateQueries({ queryKey: ['sessions'] })
    },
  })
}
```

---

## 7. Clinical Intelligence

### GET /api/v1/clinical/diagnose — ICD-10 suggestions

Query params (not JSON body):

| Param            | Type   | Validation |
| ---------------- | ------ | ---------- |
| `assessmentText` | string | min 1 char |
| `sessionId`      | string | UUID       |

```typescript
export const useDiagnose = (sessionId: string, assessmentText: string) => {
  const token = useToken()

  return useQuery({
    queryKey: ['diagnose', sessionId, assessmentText],
    queryFn: () => api<Array<{ code: string; description: string; probability: number; is_billable: boolean }>>(
      `/clinical/diagnose?sessionId=${sessionId}&assessmentText=${encodeURIComponent(assessmentText)}`,
      { token }
    ),
    enabled: !!token && assessmentText.length >= 10,
    staleTime: 30_000, // ICD suggestions are expensive — cache 30s
  })
}
```

**Response:**
```json
[
  { "code": "I20.9", "description": "Angina Pectoris, Unspecified", "probability": 0.85, "is_billable": true },
  { "code": "I20.0", "description": "Unstable Angina", "probability": 0.62, "is_billable": true }
]
```

### POST /api/v1/clinical/alerts — Run alert check

Fetches the note server-side and runs the clinical alerts pipeline. Call on every **Save Draft** and before **Export**.

| Field       | Type   |
| ----------- | ------ |
| `sessionId` | string |

```typescript
export const useCheckAlerts = () => {
  const token = useToken()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (sessionId: string) =>
      api('/clinical/alerts', { method: 'POST', token, body: JSON.stringify({ sessionId }) }),
    onSuccess: (_, sessionId) => {
      queryClient.invalidateQueries({ queryKey: ['sessions', sessionId] })
    },
  })
}
```

**Response:**
```json
[
  { "id": "uuid", "session_id": "uuid", "severity": "critical", "category": "allergy", "message": "Plan contains Amoxicillin. Subjective documents Penicillin allergy.", "acknowledged": false },
  { "id": "uuid", "session_id": "uuid", "severity": "high", "category": "drug_interaction", "message": "Metformin + IV contrast: lactic acidosis risk.", "acknowledged": false }
]
```

### PATCH /api/v1/clinical/alerts/:id — Acknowledge alert

| Field          | Type    |
| -------------- | ------- |
| `acknowledged` | boolean |

```typescript
export const useAcknowledgeAlert = () => {
  const token = useToken()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ alertId, acknowledged }: { alertId: string; acknowledged: boolean }) =>
      api(`/clinical/alerts/${alertId}`, {
        method: 'PATCH',
        token,
        body: JSON.stringify({ acknowledged }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sessions'] })
    },
  })
}
```

---

## 8. Full Endpoint Reference

| Method | Path                             | Auth  | Onboarding | Purpose                           |
| ------ | -------------------------------- | ----- | ---------- | --------------------------------- |
| POST   | `/auth/register`                 | None  | No         | Send magic link email             |
| GET    | `/auth/callback?code=`           | None  | No         | Exchange OTP → redirect           |
| GET    | `/providers/me`                  | Token | No         | Current provider + org            |
| POST   | `/providers/profile`             | Token | No         | Complete onboarding               |
| GET    | `/sessions`                      | Token | Yes        | List sessions                     |
| POST   | `/sessions`                      | Token | Yes        | Create session                    |
| GET    | `/sessions/:id`                  | Token | Yes        | Session detail + note + codes + alerts |
| POST   | `/sessions/:id/audio`            | Token | Yes        | Upload audio (multipart)          |
| GET    | `/sessions/:id/transcribe`       | Token | Yes        | SSE live transcription            |
| POST   | `/sessions/:id/process`          | Token | Yes        | Trigger AI pipeline               |
| PATCH  | `/sessions/:id/finalize`         | Token | Yes        | Lock note + complete session      |
| GET    | `/sessions/:id/export`           | Token | Yes        | FHIR R4 Bundle download           |
| POST   | `/notes/suggest`                 | Token | Yes        | AI ghost-text for SOAP section    |
| PATCH  | `/notes/:id`                     | Token | Yes        | Save provider edits               |
| GET    | `/clinical/diagnose?...`         | Token | Yes        | ICD-10 code suggestions           |
| POST   | `/clinical/alerts`               | Token | Yes        | Run clinical alert check          |
| PATCH  | `/clinical/alerts/:id`           | Token | Yes        | Acknowledge / dismiss alert       |

All paths are prefixed with `/api/v1` by the backend.

---

## 9. Recommended TanStack Query Keys

Consistent query keys make invalidation predictable:

```typescript
export const queryKeys = {
  provider:  ['provider', 'me'] as const,
  sessions:  ['sessions'] as const,
  session:   (id: string) => ['sessions', id] as const,
  diagnose:  (sessionId: string, text: string) => ['diagnose', sessionId, text] as const,
}
```

---

## 10. User Flow → API Call Mapping

### Signup → Onboarding → First Session

```
1. /signup page
   └─ POST /auth/register { email, orgName }
   └─ Show "check your email" screen

2. User clicks magic link in email
   └─ GET /auth/callback?code=xxx
   └─ Backend redirects to /onboarding/org?access_token=jwt
   └─ Frontend stores token

3. /onboarding/profile page
   └─ POST /providers/profile { displayName, specialty, strNumber, language }
   └─ Redirect to /dashboard

4. /dashboard
   └─ GET /providers/me (verify onboarding, show provider info)
   └─ GET /sessions (list today's sessions)

5. Click "New Session" → /sessions/new
   └─ POST /sessions { patientRef?, noteFormat? }
   └─ Navigate to /sessions/:id

6. Recording in progress
   └─ POST /sessions/:id/audio (every 5s, audio chunks)
   └─ GET /sessions/:id/transcribe (SSE stream)

7. Click "End Session"
   └─ POST /sessions/:id/process
   └─ Poll GET /sessions/:id until status = "review"

8. Review & edit (session workspace: 3-panel layout)
   └─ Edit SOAP fields → PATCH /notes/:id (auto-saves)
   └─ Ghost-text → POST /notes/suggest (debounced)
   └─ ICD-10 panel → GET /clinical/diagnose?assessmentText=...&sessionId=...
   └─ Save draft → POST /clinical/alerts { sessionId }
   └─ Acknowledge alerts → PATCH /clinical/alerts/:id { acknowledged: true }

9. Finalize
   └─ PATCH /sessions/:id/finalize
   └─ (blocked if provider_edited = false)

10. Export
    └─ GET /sessions/:id/export (FHIR R4 Bundle JSON)
```

---

## 11. Component → Hook Wiring Guide

Based on the current frontend components:

### `ClinicalHeader.tsx` — "Simpan Sesi" button

```typescript
// Wire the "Simpan Sesi" button to process + finalize
const processSession = useProcessSession()
const finalizeSession = useFinalizeSession()

<button onClick={() => {
  if (session.status === 'recording') {
    processSession.mutate(sessionId)
  } else if (session.status === 'review') {
    finalizeSession.mutate(sessionId)
  }
}}>
  {session.status === 'recording' ? 'Akhiri Rekaman' : 'Simpan Sesi'}
</button>
```

### `ClinicalNoteEditor.tsx` — SOAP fields

Wire each editor instance to auto-save on change and request ghost-text on blur:

```typescript
const updateNote = useUpdateNote()
const suggest = useSoapSuggestion()

// On editor content change (debounced)
const handleChange = useDebouncedCallback((section: string, html: string) => {
  updateNote.mutate({ noteId: note.id, [section]: html })
}, 1500)

// On blur — request AI suggestion
const handleBlur = useDebouncedCallback(async (section: string, text: string) => {
  if (text.length < 20) return
  const { suggestion } = await suggest.mutateAsync({
    sessionId, section, currentText: text,
  })
  // Render suggestion as amber ghost text in the editor
}, 800)
```

### `IntelligencePane.tsx` — ICD-10 + Alerts

```typescript
const { data: codes } = useDiagnose(sessionId, assessmentText)
const { data: session } = useSession(sessionId)
const alerts = session?.clinical_alerts ?? []
const acknowledgeAlert = useAcknowledgeAlert()

// Render codes as accept/reject cards
// Render alerts grouped by severity (critical → high → medium → low)
// Critical alerts block finalization until acknowledged
```
