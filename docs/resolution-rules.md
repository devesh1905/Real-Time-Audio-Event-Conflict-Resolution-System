# Clinical Audiology Real-Time Audio Event Conflict Resolution Rules
**Document Version:** 1.1.0  
**Phase:** Phase 0 (Contracts & Specifications)  
**Status:** Canonical Reference

---

## 1. Overview & Guiding Principles

This document specifies the deterministic, unambiguous conflict detection and resolution rules for the Real-Time Audio Event Conflict Resolution System in clinical audiology workflows (covering Pure Tone Audiometry, Speech-in-Noise, and Otoacoustic Emissions / OAE).

### 1.1 Invariants
1. **Total Determinism:** Given any set of input events (irrespective of network jitter, server restarts, or distributed evaluation order), two independent implementations following this specification will produce bit-for-bit identical conflict detection records, winning event selections, and final audit logs.
2. **Clinical Safety First:** When clinical ambiguity arises between machine-generated interpretations, deterministic safety rules prefer higher-confidence data and preserve complete audit trails of all superseded or rejected events.
3. **Immutability of Audit Trails:** No event is silently dropped. Conflicting events are preserved in the audit log alongside the rule ID, evaluation rationale, and the resulting winning event identifier.

---

## 2. Event Normalization & Identity Specification

Before conflict rules are evaluated, every incoming `RawEvent` is validated and converted to a `NormalizedEvent`:

```typescript
eventId = SHA256(
  session_id + "|" +
  timestamp + "|" +
  event_type + "|" +
  source + "|" +
  canonicalJsonStringify(data)
)
```
- `timestampMs`: Numeric Unix millisecond timestamp derived strictly from the ISO 8601 `timestamp` string in UTC.
- `receivedAtMs`: Monotonic server-side clock millisecond timestamp recorded upon physical arrival at the HTTP ingestion boundary.

---

## 3. Conflict Types and Resolution Rules

```
+---------------------------------------------------------------------------------------+
|                                    CONFLICT MATRIX                                    |
+------------------------------+--------------------+-----------------------------------+
| Conflict Type                | Rule Identifier    | Resolution Strategy               |
+------------------------------+--------------------+-----------------------------------+
| OUT_OF_ORDER                 | RULE-OOO-001       | Pairwise Watermark Detection      |
| OVERLAPPING_SESSION          | RULE-OS-001        | Timestamp -> ReceivedAt -> ID     |
| CONFLICTING_AI_DIAGNOSTIC    | RULE-CAID-001      | Confidence > SemVer > Earliest    |
+------------------------------+--------------------+-----------------------------------+
```

---

### Rule 1: `OUT_OF_ORDER` (Rule ID: `RULE-OOO-001`)

#### 1. Clinical Context
In audiology testing (e.g., PureTone threshold search), a stimulus is emitted (`audio_stimulus`), followed by an expected patient response (`patient_response`) and diagnostic processing (`ai_diagnostic`). When network latency, edge buffer flushes, or asynchronous retry queues cause an earlier chronological event to arrive after a later event has already been registered for the same `session_id`, an `OUT_OF_ORDER` conflict occurs.

#### 2. Exact Detection Condition
Let $S$ be the target `session_id`.  
Let $E_{\text{latest}}$ be the previously accepted event with the maximum `timestampMs` seen so far in session $S$:
$$E_{\text{latest}} = \arg\max_{E \in \mathcal{E}_{\text{accepted}}(S)} \{ E.\text{timestampMs} \}$$
Let $E_{\text{new}}$ be an incoming normalized event for session $S$.

A conflict of type `OUT_OF_ORDER` is triggered if and only if:
$$\mathcal{E}_{\text{accepted}}(S) \neq \emptyset \quad \text{AND} \quad E_{\text{new}}.\text{timestampMs} < E_{\text{latest}}.\text{timestampMs}$$

> **Important Scope Note:** Conflict detection and `involvedEventIds` are strictly pairwise between $E_{\text{new}}$ and the watermark event $E_{\text{latest}}$ that triggered detection. Conflict detection does NOT perform an $O(N)$ re-evaluation of the entire session history or spawn multiple conflict records. Chronological re-sorting for timeline playback is a query/display concern for Phase 2, not a generator of additional conflict records in Phase 1.

#### 3. Deterministic Resolution & Tie-Breaking Rule
When `RULE-OOO-001` is applied:
1. **Event Acceptance:** $E_{\text{new}}$ is accepted as a valid event for session $S$.
2. **Conflict Record Generation:**
   - `conflictId`: `UUIDv5("RULE-OOO-001", session_id + ":" + E_new.eventId)`
   - `type`: `"OUT_OF_ORDER"`
   - `sessionId`: $S$
   - `involvedEventIds`: `[E_new.eventId, E_latest.eventId]` (exactly the triggering pair)
   - `detectedAtMs`: Current server timestamp at time of detection.
   - `resolutionRuleApplied`: `"RULE-OOO-001"`
   - `resolutionOutcome`: `"ACCEPTED_LATE_ARRIVING_EVENT"`
   - `winningEventId`: $E_{\text{new}}.\text{eventId}$ (identifying $E_{\text{new}}$ as successfully integrated into the session event set).

#### 4. Worked Example
**Scenario:** A patient response arrives late after an AI diagnostic event was already ingested.

- **Pre-existing Watermark Event $E_{\text{latest}}$ (`ai_diagnostic`):**
  - `eventId`: `"eaaa1111"`
  - `timestamp`: `"2026-08-15T10:00:02.500Z"` (`timestampMs: 1786788002500`)
  - `receivedAtMs`: `1786788002600`
- **Incoming Event $E_{\text{new}}$ (`patient_response`):**
  - `eventId`: `"ebbb2222"`
  - `timestamp`: `"2026-08-15T10:00:01.800Z"` (`timestampMs: 1786788001800`)
  - `receivedAtMs`: `1786788003100`

**Evaluation:**
1. Detection: $E_{\text{new}}.\text{timestampMs} (1786788001800) < E_{\text{latest}}.\text{timestampMs} (1786788002500)$. $\rightarrow$ `OUT_OF_ORDER` triggered.
2. Conflict Record Emitted:
   - `involvedEventIds`: `["ebbb2222", "eaaa1111"]`
   - `winningEventId`: `"ebbb2222"`
   - `resolutionOutcome`: `"ACCEPTED_LATE_ARRIVING_EVENT"`

---

### Rule 2: `OVERLAPPING_SESSION` (Rule ID: `RULE-OS-001`)

#### 1. Clinical Context
In clinical environments, two test sessions may inadvertently run concurrently on the same hardware transducer or device channel (`source`), or two differing session IDs may report events for the same hardware source within an active test window ($\le 30{,}000\text{ ms}$).

#### 2. Exact Detection Condition
- **Definition of $\text{LastActiveMs}(S)$:** The highest event `timestampMs` recorded among all accepted events for session $S$:
  $$\text{LastActiveMs}(S) \equiv \max_{E \in \mathcal{E}_{\text{accepted}}(S)} \{ E.\text{timestampMs} \}$$

Let $E_{\text{new}}$ be an incoming event from hardware channel $K = E_{\text{new}}.\text{source}$ with session ID $S_{\text{new}}$.  
Let $S_{\text{existing}}$ be any other active session having accepted events from channel $K$ ($S_{\text{existing}} \neq S_{\text{new}}$).

An `OVERLAPPING_SESSION` conflict is triggered if and only if:
$$|E_{\text{new}}.\text{timestampMs} - \text{LastActiveMs}(S_{\text{existing}})| < 30{,}000\text{ ms}$$

#### 3. Deterministic Resolution & Tie-Breaking Rule
When `RULE-OS-001` is applied, the winning session is determined by a strict 3-tier cascade:

1. **Tier 1 - Earliest Session Start Timestamp (`timestampMs`):**
   - The session whose initial event has the **lower** `timestampMs` wins.
   - If tied, proceed to Tier 2.
2. **Tier 2 - Earliest Server Ingestion Time (`receivedAtMs`):**
   - The session whose initial event reached the server **earliest** (`receivedAtMs` ascending) wins.
   - If tied, proceed to Tier 3.
3. **Tier 3 - Lexicographical Tie-Break (`session_id`):**
   - The session with the **lexicographically smaller `session_id`** (ASCII/UTF-8 byte value order) wins.

**Conflict Record & Action:**
- **Winning Session:** Continues normally.
- **Losing Session:** Placed in quarantine. Subsequent events for the losing session are rejected with reason `"QUARANTINED_DUE_TO_SOURCE_COLLISION"`.
- `conflictId`: `UUIDv5("RULE-OS-001", source + ":" + S_new + ":" + S_existing)`
- `involvedEventIds`: `[E_new.eventId, E_initiator_existing.eventId]`
- `winningEventId`: Initial event ID of the winning session.
- `resolutionOutcome`: `"SESSION_<WINNING_ID>_PRIORITIZED"`

#### 4. Worked Example
**Scenario:** Tablet A (`session_alpha`) and Tablet B (`session_beta`) both transmit PureTone stimuli for sound booth `"BOOTH_01"` within 2 seconds of each other.

- **Session Alpha Initiation Event ($E_{\alpha}$):**
  - `session_id`: `"session_alpha"`
  - `eventId`: `"ea101010"`
  - `timestampMs`: `1786788010000`
  - `receivedAtMs`: `1786788010050`
- **Session Beta Initiation Event ($E_{\beta}$):**
  - `session_id`: `"session_beta"`
  - `eventId`: `"eb202020"`
  - `timestampMs`: `1786788010000` (Simultaneous start)
  - `receivedAtMs`: `1786788010120`

**Evaluation:**
1. Detection: Both claim `"BOOTH_01"` within 30 seconds.
2. Tier 1 (`timestampMs`): Both `1786788010000`. (Tie)
3. Tier 2 (`receivedAtMs`): `session_alpha` received at `...050` < `session_beta` received at `...120`.
4. Winner: `session_alpha` wins.
5. Conflict Record:
   - `involvedEventIds`: `["eb202020", "ea101010"]`
   - `winningEventId`: `"ea101010"`
   - `resolutionOutcome`: `"SESSION_session_alpha_PRIORITIZED"`

---

### Rule 3: `CONFLICTING_AI_DIAGNOSTIC` (Rule ID: `RULE-CAID-001`)

#### 1. Clinical Context
During real-time audiological assessment, multiple automated diagnostic inference workers (or model versions running in parallel) may emit diagnostic conclusions for the exact same test epoch (e.g. 1000 Hz tone at 40 dB HL on Right Ear). If two `ai_diagnostic` events for the same test target contradict each other (e.g. different hearing threshold classification or disagreement on presence of OAE response), a `CONFLICTING_AI_DIAGNOSTIC` conflict is triggered.

#### 2. Exact Detection Condition
Two events $E_1$ and $E_2$ within the same `session_id` trigger `CONFLICTING_AI_DIAGNOSTIC` if and only if:
1. $E_1.\text{event\_type} === \text{"ai\_diagnostic"}$ AND $E_2.\text{event\_type} === \text{"ai\_diagnostic"}$
2. **Identical Test Target Epoch:**
   - $E_1.\text{data.frequency\_hz} === E_2.\text{data.frequency\_hz}$
   - $E_1.\text{data.ear} === E_2.\text{data.ear}$
   - $E_1.\text{data.stimulus\_level\_db} === E_2.\text{data.stimulus\_level\_db}$  
   *(Or identical $E_1.\text{data.epoch\_id} === E_2.\text{data.epoch\_id}$)*
3. **Contradictory Diagnostic Output:**
   - $E_1.\text{data.classification} \neq E_2.\text{data.classification}$ OR
   - $|E_1.\text{data.threshold\_db} - E_2.\text{data.threshold\_db}| > 0$

#### 3. Deterministic Resolution & Tie-Breaking Rule
When `RULE-CAID-001` is applied, the winning diagnostic event is determined through a strict 5-stage cascade:

1. **Step 1 - Confidence Score (`data.confidence`):**
   - Higher numeric confidence score $[0.0, 1.0]$ wins.
   - If $|E_1.\text{data.confidence} - E_2.\text{data.confidence}| < 10^{-6}$ (floating point equivalence), proceed to Step 2.
2. **Step 2 - Model Semantic Version (`data.model_version`):**
   - Higher Semantic Version (SemVer 2.0.0, compared by major.minor.patch) wins.
   - If identical, proceed to Step 3.
3. **Step 3 - Recency of Origin Timestamp (`timestampMs`):**
   - Higher `timestampMs` (most recently produced diagnostic) wins.
   - If tied, proceed to Step 4.
4. **Step 4 - Earliest Server Ingestion (`receivedAtMs`):**
   - Lower `receivedAtMs` (first received by the ingestion gateway) wins.
   - If tied, proceed to Step 5.
5. **Step 5 - Lexicographical Hash (`eventId`):**
   - Lower `eventId` by ASCII/UTF-8 byte value wins.

**Outcome:**
- `winningEventId`: The deterministic winner's `eventId`.
- Non-winning event is marked `"SUPERSEDED"` in the audit record.

#### 4. Worked Example
**Scenario:** Primary Model v2.1.0 and Edge Fallback Model v2.0.4 evaluate the same 2000 Hz Right Ear epoch with differing classifications.

- **Event D1 (Model v2.1.0):**
  - `eventId`: `"d111aaaa"`
  - `data`: `{ epoch_id: "EP-2000-R-01", ear: "RIGHT", frequency_hz: 2000, classification: "NO_RESPONSE", confidence: 0.94, model_version: "2.1.0" }`
  - `timestampMs`: `1786788020000`
  - `receivedAtMs`: `1786788020100`
- **Event D2 (Model v2.0.4):**
  - `eventId`: `"d222bbbb"`
  - `data`: `{ epoch_id: "EP-2000-R-01", ear: "RIGHT", frequency_hz: 2000, classification: "RESPONSE_DETECTED", confidence: 0.88, model_version: "2.0.4" }`
  - `timestampMs`: `1786788020000`
  - `receivedAtMs`: `1786788020090`

**Evaluation:**
1. Detection: Identical `epoch_id` (`"EP-2000-R-01"`), differing `classification` (`"NO_RESPONSE"` vs `"RESPONSE_DETECTED"`). $\rightarrow$ `CONFLICTING_AI_DIAGNOSTIC` detected.
2. Step 1 (Confidence): $D_1.\text{confidence} (0.94) > D_2.\text{confidence} (0.88)$.
3. Winner: $D_1$ (`"d111aaaa"`).
4. Conflict Record:
   - `conflictId`: Deterministic UUID.
   - `type`: `"CONFLICTING_AI_DIAGNOSTIC"`
   - `involvedEventIds`: `["d111aaaa", "d222bbbb"]`
   - `resolutionRuleApplied`: `"RULE-CAID-001"`
   - `resolutionOutcome`: `"RESOLVED_BY_HIGHER_CONFIDENCE_SCORE_0.94_VS_0.88"`
   - `winningEventId`: `"d111aaaa"`

---

## 4. Canonical Edge Case Matrix

| Edge Case | Potential Ambiguity | Explicit Architectural Decision | Rationale |
|---|---|---|---|
| **Simultaneous Equal-Confidence AI Outputs** | Two differing models produce identical confidence (e.g. 0.900000). | Evaluated strictly by SemVer, then `timestampMs`, then `receivedAtMs`, then lexicographical `eventId`. | Guaranteed total ordering without non-deterministic random selection. |
| **Missing Target Keys in AI Data** | Event lacks `epoch_id` or `(frequency_hz, ear)`. | Event is sent to `RejectedEvent` (`"MISSING_DIAGNOSTIC_TARGET_SCHEMA"`). | Strict schema contract protects clinical evaluation safety. |

---

## 5. Proposed Additions (Not Yet Approved / Out of Scope for Phase 0)

The following behaviors are proposed extensions for future phases pending explicit approval:

1. **Identical `eventId` Ingestion Short-Circuit:**
   - *Proposal:* If an incoming payload hashes to an already-accepted `eventId`, acknowledge as `IDEMPOTENT_NOOP` and skip re-triggering conflict detection.
   - *Status:* Out of scope for Phase 0 core contract; reserved for Phase 1 ingestion layer.

2. **Client Clock Skew Threshold Rejection:**
   - *Proposal:* Reject incoming events whose `timestampMs` is $> 5000\text{ ms}$ ahead of server wall-clock `receivedAtMs` with `RejectionReason: "CLIENT_CLOCK_SKEW_EXCEEDED"`.
   - *Status:* Out of scope for Phase 0 core contract; reserved for Phase 1 ingestion layer.
