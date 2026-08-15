import { NormalizedEvent, RejectedEvent } from "./event.js";
import { Conflict } from "./conflict.js";

/**
 * AuditLog represents the comprehensive audit trail for a clinical audiology session.
 * 
 * Required PRD Shape:
 * - session_id: string
 * - events: NormalizedEvent[]
 * - resolved_conflicts: Conflict[]
 * - final_decision: string
 * - audit_timestamp: string (ISO 8601)
 */
export interface AuditLog {
  // --- REQUIRED PRD FIELDS ---
  session_id: string;
  events: NormalizedEvent[];
  resolved_conflicts: Conflict[];
  final_decision: string;
  audit_timestamp: string;

  // --- EXPLAINABILITY EXTENSIONS (Clearly marked beyond core PRD shape) ---
  /**
   * Optional engine-level metadata providing audit verification,
   * processing duration, and rejected event forensics.
   */
  explainability_extensions?: {
    engine_version: string;
    total_events_received: number;
    total_events_normalized: number;
    total_conflicts_detected: number;
    rejected_events: RejectedEvent[];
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
