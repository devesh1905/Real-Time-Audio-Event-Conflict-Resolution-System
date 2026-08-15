# Clinical Audiology Real-Time Audio Event Conflict Resolution System

A deterministic, real-time audio event conflict resolution and audit logging engine designed for clinical audiology workflows (Pure Tone Audiometry, Speech-in-Noise, and Otoacoustic Emissions / OAE).

---

## 1. Clone & Installation

```bash
# Clone the repository
git clone <repository-url>
cd <repository-directory>

# Install backend dependencies
npm install

# Install frontend dependencies
cd frontend && npm install && cd ..
```

### Environment Configuration (Optional)
To enable live Gemini simulation, copy `.env.example` to `.env` and add your own `GEMINI_API_KEY`. This is entirely optional — the app falls back to local deterministic templates if no key is present, per the PRD's 'No ML/LLM models' constraint for core scoring.

```bash
cp .env.example .env
```

---

## 2. Running the System (Two-Terminal Setup)

### Terminal 1: Start Backend API (Port 3001)
```bash
npm run build
npm run dev
# Server runs on http://localhost:3001
```

### Terminal 2: Start Frontend UI (Port 5173)
```bash
# In a separate terminal:
npm run dev:frontend
# UI available at http://localhost:5173
```

---

## 3. Running Unit & Integration Tests

```bash
# Runs full test suite (29 tests across engine, API, fixtures, and replay)
npm test
```

---

## 3. API Endpoints & `curl` Examples

### 1. Ingest Events (`POST /events`)
Accepts either a single `RawEvent` object or an array of `RawEvent` objects.

```bash
curl -X POST http://localhost:3001/events \
  -H "Content-Type: application/json" \
  -d '[
    {
      "session_id": "sess_clinic_101",
      "test_type": "PureTone",
      "timestamp": "2026-08-15T10:00:00.000Z",
      "event_type": "audio_stimulus",
      "data": { "frequency_hz": 1000, "ear": "RIGHT", "level_db": 30 },
      "source": "AUDIOMETER_01"
    },
    {
      "session_id": "sess_clinic_101",
      "test_type": "PureTone",
      "timestamp": "2026-08-15T10:00:01.200Z",
      "event_type": "patient_response",
      "data": { "response_detected": true, "latency_ms": 280 },
      "source": "AUDIOMETER_01"
    },
    {
      "session_id": "sess_clinic_101",
      "test_type": "PureTone",
      "timestamp": "2026-08-15T10:00:02.000Z",
      "event_type": "ai_diagnostic",
      "data": {
        "epoch_id": "EP-1000-R-30",
        "classification": "NORMAL_HEARING",
        "confidence": 0.96,
        "model_version": "2.1.0"
      },
      "source": "AI_PRIMARY"
    }
  ]'
```

**Response (`200 OK`):**
```json
{
  "accepted": [ ... ],
  "rejected": []
}
```

---

### 2. List Known Sessions (`GET /sessions`)
Returns a summary list of all known session IDs with event and conflict counts.

```bash
curl -X GET http://localhost:3001/sessions
```

**Response (`200 OK`):**
```json
[
  {
    "sessionId": "sess_clinic_101",
    "eventCount": 3,
    "conflictCount": 0
  }
]
```

---

### 3. Reconstruct Session Timeline (`GET /sessions/:sessionId/timeline`)
Returns the chronological `TimelineEntry[]` for a session with state transitions, conflict references, and effective statuses (`applied`, `superseded`, or `rejected`).

```bash
curl -X GET http://localhost:3001/sessions/sess_clinic_101/timeline
```

**Response (`200 OK`):**
```json
[
  {
    "event": {
      "session_id": "sess_clinic_101",
      "test_type": "PureTone",
      "timestamp": "2026-08-15T10:00:00.000Z",
      "event_type": "audio_stimulus",
      "data": { "frequency_hz": 1000, "ear": "RIGHT", "level_db": 30 },
      "source": "AUDIOMETER_01",
      "eventId": "098fe5...",
      "timestampMs": 1786788000000,
      "receivedAtMs": 1786788000050
    },
    "effectiveStatus": "applied",
    "stateTransition": {
      "fromState": "UNINITIALIZED",
      "toState": "STIMULUS_SENT",
      "triggeringEventId": "098fe5...",
      "timestampMs": 1786788000000,
      "sessionId": "sess_clinic_101"
    }
  }
]
```

---

### 4. Fetch Session Audit Log (`GET /sessions/:sessionId/audit`)
Returns the canonical `AuditLog` structure matching the PRD specification, including all processed events, resolved conflicts, explainability extensions, and human-readable final decision.

```bash
curl -X GET http://localhost:3001/sessions/sess_clinic_101/audit
```

**Response (`200 OK`):**
```json
{
  "session_id": "sess_clinic_101",
  "events": [ ... ],
  "resolved_conflicts": [],
  "final_decision": "PureTone - Epoch EP-1000-R-30: NORMAL_HEARING (Confidence: 96.0%) [Model 2.1.0]",
  "audit_timestamp": "2026-08-15T12:00:00.000Z",
  "explainability_extensions": {
    "engine_version": "2.0.0",
    "total_events_received": 3,
    "total_events_normalized": 3,
    "total_conflicts_detected": 0,
    "rejected_events": [],
    "session_start_ms": 1786788000000,
    "session_end_ms": 1786788002000,
    "processing_duration_ms": 2000,
    "summary_of_resolutions": []
  }
}
```

---

### 5. Deterministic Session Replay (`POST /sessions/:sessionId/replay`)
Replays a session twice (baseline vs shuffled array with injected duplicates) and returns a deep equality assertion proving total determinism and duplicate-safety.

```bash
curl -X POST http://localhost:3001/sessions/sess_clinic_101/replay \
  -H "Content-Type: application/json" \
  -d '{
    "events": [
      {
        "session_id": "sess_clinic_101",
        "test_type": "PureTone",
        "timestamp": "2026-08-15T10:00:00.000Z",
        "event_type": "audio_stimulus",
        "data": { "frequency_hz": 1000, "ear": "RIGHT", "level_db": 30 },
        "source": "AUDIOMETER_01"
      },
      {
        "session_id": "sess_clinic_101",
        "test_type": "PureTone",
        "timestamp": "2026-08-15T10:00:01.000Z",
        "event_type": "patient_response",
        "data": { "response_detected": true },
        "source": "AUDIOMETER_01"
      }
    ]
  }'
```

**Response (`200 OK`):**
```json
{
  "firstRun": { "session_id": "sess_clinic_101", ... },
  "secondRunShuffledWithDuplicates": { "session_id": "sess_clinic_101", ... },
  "identical": true,
  "diff": null
}
```

---

## 4. Fixtures & Test Data

The `/fixtures/` directory contains standard benchmark datasets representing clinical edge cases. For every fixture, hand-verified expected outputs live in `/fixtures/expected/<name>.expected.json`:

1. **`01-out-of-order.json`** (`/fixtures/01-out-of-order.json`):
   - **Scenario**: Demonstrates `OUT_OF_ORDER` conflict (`RULE-OOO-001`).
   - **Behavior**: An `audio_stimulus` arrives at server after a later-timestamped `patient_response` was already registered. The engine detects the watermark violation, re-sorts the timeline chronologically, and emits a conflict record with `winningEventId` set to the stimulus.

2. **`02-overlapping-sessions.json`** (`/fixtures/02-overlapping-sessions.json`):
   - **Scenario**: Demonstrates `OVERLAPPING_SESSION` conflict (`RULE-OS-001`).
   - **Behavior**: Two separate sessions (`session_alpha` and `session_beta`) compete for the same physical sound booth (`CLINICAL_BOOTH_01`) within the active 30s lease window. `session_alpha` wins due to earlier timestamp and server arrival; `session_beta` is quarantined.

3. **`03-conflicting-ai-diagnostics.json`** (`/fixtures/03-conflicting-ai-diagnostics.json`):
   - **Scenario**: Demonstrates `CONFLICTING_AI_DIAGNOSTIC` conflict (`RULE-CAID-001`).
   - **Behavior**: Primary Model v2.1.0 (confidence 0.94) and Fallback Model v2.0.0 (confidence 0.72) evaluate the identical test epoch (`EP-2000-R-35`) with contradictory classifications. The engine resolves the conflict by selecting the higher confidence diagnostic and marking the loser superseded.

4. **`04-duplicates-and-replay.json`** (`/fixtures/04-duplicates-and-replay.json`):
   - **Scenario**: Demonstrates idempotency and duplicate safety.
   - **Behavior**: Exact duplicate copies of audio stimulus and patient response events are injected across array positions. The engine deduplicates by deterministic `eventId`, ensuring the audit log event count remains strictly 3.

5. **`05-malformed-and-missing-fields.json`** (`/fixtures/05-malformed-and-missing-fields.json`):
   - **Scenario**: Demonstrates input validation and rejection tracking.
   - **Behavior**: Tests payloads missing timestamps, missing session IDs, or containing invalid `test_type` strings. Rejection reasons are recorded in `rejected` and excluded from state transitions.

6. **`06-combined-edge-case.json`** (`/fixtures/06-combined-edge-case.json`):
   - **Scenario**: Comprehensive multi-conflict clinical session.
   - **Behavior**: Layers `OUT_OF_ORDER`, `CONFLICTING_AI_DIAGNOSTIC`, and `OVERLAPPING_SESSION` in a single multi-session stream, proving complete total determinism and explainability.
