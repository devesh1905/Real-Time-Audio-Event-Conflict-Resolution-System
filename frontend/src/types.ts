export type TestType = "PureTone" | "SpeechInNoise" | "OAE";
export type EventType = "audio_stimulus" | "patient_response" | "ai_diagnostic";
export type EffectiveStatus = "applied" | "superseded" | "rejected";
export type SessionState =
  | "SESSION_STARTED"
  | "STIMULUS_SENT"
  | "RESPONSE_RECORDED"
  | "AI_ANALYSIS_COMPLETE"
  | "SESSION_CLOSED";

export interface NormalizedEvent {
  session_id: string;
  test_type: TestType;
  timestamp: string;
  event_type: EventType;
  data: Record<string, unknown>;
  source: string;
  eventId: string;
  timestampMs: number;
  receivedAtMs: number;
}

export interface Conflict {
  conflictId: string;
  type: "OUT_OF_ORDER" | "OVERLAPPING_SESSION" | "CONFLICTING_AI_DIAGNOSTIC";
  sessionId: string;
  involvedEventIds: string[];
  detectedAtMs: number;
  description: string;
  resolutionRuleApplied: string;
  resolutionOutcome: string;
  winningEventId: string | null;
}

export interface StateTransition {
  fromState: SessionState | "UNINITIALIZED";
  toState: SessionState;
  triggeringEventId: string;
  timestampMs: number;
  sessionId: string;
  anomaly?: string;
}

export interface TimelineEntry {
  event: NormalizedEvent;
  effectiveStatus: EffectiveStatus;
  conflictId?: string;
  stateTransition?: StateTransition;
  anomaly?: string;
}

export interface AuditLog {
  session_id: string;
  events: NormalizedEvent[];
  resolved_conflicts: Conflict[];
  final_decision: string;
  audit_timestamp: string;
  explainability_extensions?: {
    engine_version: string;
    total_events_received: number;
    total_events_normalized: number;
    total_conflicts_detected: number;
    rejected_events?: unknown[];
    session_start_ms: number;
    session_end_ms: number;
    processing_duration_ms: number;
    summary_of_resolutions: Array<{
      conflict_id: string;
      conflict_type: string;
      rule_applied: string;
      outcome_summary: string;
    }>;
  };
}

export interface SessionSummary {
  sessionId: string;
  eventCount: number;
  conflictCount: number;
}

export interface ReplayResponse {
  firstRun: AuditLog;
  secondRunShuffledWithDuplicates: AuditLog;
  identical: boolean;
  diff: string | null;
}
