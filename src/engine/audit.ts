import { AuditLog } from "../types/audit.js";
import { Conflict } from "../types/conflict.js";
import { TimelineEntry } from "../types/state.js";

/**
 * Synthesizes a human-readable final clinical decision string
 * summarizing the net winning diagnostic findings from the timeline.
 */
export function generateFinalDecisionString(timeline: TimelineEntry[]): string {
  const appliedDiagnostics = timeline.filter(
    (entry) =>
      entry.effectiveStatus === "applied" &&
      entry.event.event_type === "ai_diagnostic"
  );

  if (appliedDiagnostics.length === 0) {
    return "No conclusive diagnostic recorded";
  }

  const findings = appliedDiagnostics.map((entry) => {
    const data = entry.event.data;
    const testType = entry.event.test_type;
    const classification = data.classification ?? "UNKNOWN";
    const target = data.epoch_id
      ? `Epoch ${data.epoch_id}`
      : `${data.ear ?? "Bilateral"} ${data.frequency_hz ? `${data.frequency_hz}Hz` : ""} ${data.stimulus_level_db ? `@ ${data.stimulus_level_db}dB` : ""}`.trim();
    const conf =
      typeof data.confidence === "number"
        ? ` (Confidence: ${(data.confidence * 100).toFixed(1)}%)`
        : typeof data.confidence_score === "number"
        ? ` (Confidence: ${(data.confidence_score * 100).toFixed(1)}%)`
        : "";
    const model = data.model_version ? ` [Model ${data.model_version}]` : "";

    return `${testType} - ${target}: ${classification}${conf}${model}`;
  });

  return findings.join("; ");
}

/**
 * Generates the canonical AuditLog for a clinical audiology session.
 * 
 * PURE & REPLAY-SAFE:
 * - `audit_timestamp` is strictly derived from `currentTimeMs` (ISO 8601 string).
 * - No internal calls to Date.now() or external clocks.
 * - Preserves all processed events (both winning and superseded).
 */
export function generateAuditLog(
  sessionId: string,
  timeline: TimelineEntry[],
  conflicts: Conflict[],
  currentTimeMs: number
): AuditLog {
  const allEvents = timeline.map((entry) => entry.event);

  // Filter conflicts relevant to this session
  const sessionConflicts = conflicts.filter(
    (c) =>
      c.sessionId === sessionId ||
      c.involvedEventIds.some((id) => allEvents.some((e) => e.eventId === id))
  );

  const final_decision = generateFinalDecisionString(timeline);
  const audit_timestamp = new Date(currentTimeMs).toISOString();

  const startMs = allEvents.length > 0
    ? Math.min(...allEvents.map((e) => e.timestampMs))
    : currentTimeMs;
  const endMs = allEvents.length > 0
    ? Math.max(...allEvents.map((e) => e.timestampMs))
    : currentTimeMs;

  return {
    session_id: sessionId,
    events: allEvents,
    resolved_conflicts: sessionConflicts,
    final_decision,
    audit_timestamp,
    explainability_extensions: {
      engine_version: "2.0.0",
      total_events_received: allEvents.length,
      total_events_normalized: allEvents.length,
      total_conflicts_detected: sessionConflicts.length,
      rejected_events: [],
      session_start_ms: startMs,
      session_end_ms: endMs,
      processing_duration_ms: Math.max(0, endMs - startMs),
      summary_of_resolutions: sessionConflicts.map((c) => ({
        conflict_id: c.conflictId,
        conflict_type: c.type,
        rule_applied: c.resolutionRuleApplied,
        outcome_summary: c.resolutionOutcome,
      })),
    },
  };
}
