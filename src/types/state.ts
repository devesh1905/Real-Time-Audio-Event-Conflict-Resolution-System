/**
 * ============================================================================
 * CLINICAL AUDIOLOGY SESSION STATE MACHINE SPECIFICATION
 * ============================================================================
 * 
 * Supported States:
 * 1. UNINITIALIZED: Virtual state before any events are processed for the session.
 * 2. SESSION_STARTED: Initialized upon processing the first event for a session.
 * 3. STIMULUS_SENT: Triggered when an 'audio_stimulus' event is applied.
 * 4. RESPONSE_RECORDED: Triggered when a 'patient_response' event is applied following a stimulus.
 * 5. AI_ANALYSIS_COMPLETE: Triggered when an 'ai_diagnostic' event is applied.
 * 6. SESSION_CLOSED: Terminal state when a session completes or reaches conclusion.
 * 
 * State Transition Rules & Expected Event Patterns:
 * - (UNINITIALIZED) -> SESSION_STARTED: First valid event of any type.
 * - SESSION_STARTED -> STIMULUS_SENT: Upon 'audio_stimulus'.
 * - STIMULUS_SENT -> RESPONSE_RECORDED: Upon 'patient_response'.
 * - STIMULUS_SENT -> STIMULUS_SENT: Successive stimuli (e.g., threshold search bracket).
 * - RESPONSE_RECORDED -> AI_ANALYSIS_COMPLETE: Upon 'ai_diagnostic'.
 * - AI_ANALYSIS_COMPLETE -> STIMULUS_SENT: Next stimulus epoch in multi-frequency test.
 * - AI_ANALYSIS_COMPLETE -> SESSION_CLOSED: Final diagnostic epoch recorded.
 * 
 * Anomaly Handling (Out-of-Sequence Events):
 * When an incoming event does NOT match the expected clinical sequence:
 * - Example: 'patient_response' with no preceding 'audio_stimulus'.
 * - Example: 'ai_diagnostic' emitted directly without stimulus or response.
 * 
 * Rule: The event is NEVER silently dropped. It is applied to the timeline,
 * an explicit StateTransition is recorded indicating the unexpected jump,
 * and an `anomaly` warning string is attached to both the transition and the
 * TimelineEntry for audit visibility and clinician explainability.
 * ============================================================================
 */

export type SessionState =
  | "SESSION_STARTED"
  | "STIMULUS_SENT"
  | "RESPONSE_RECORDED"
  | "AI_ANALYSIS_COMPLETE"
  | "SESSION_CLOSED";

/**
 * Represents an individual state machine transition triggered by an event.
 */
export interface StateTransition {
  fromState: SessionState | "UNINITIALIZED";
  toState: SessionState;
  triggeringEventId: string;
  timestampMs: number;
  sessionId: string;
  anomaly?: string;
}

/**
 * Effective status of an event on the reconstructed timeline.
 * - applied: The event was active and contributed to the session state.
 * - superseded: The event was involved in a conflict and lost to a winning alternative.
 * - rejected: The event belonged to a quarantined or rejected session/payload.
 */
export type EffectiveStatus = "applied" | "superseded" | "rejected";

/**
 * Detailed timeline entry representing an event within the session sequence.
 */
export interface TimelineEntry {
  event: import("./event.js").NormalizedEvent;
  stateTransition?: StateTransition;
  conflictId?: string;
  effectiveStatus: EffectiveStatus;
  anomaly?: string;
}
