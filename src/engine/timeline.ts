import { Conflict } from "../types/conflict.js";
import { NormalizedEvent } from "../types/event.js";
import { EffectiveStatus, SessionState, StateTransition, TimelineEntry } from "../types/state.js";
import { canonicalEventSort } from "./conflicts.js";

/**
 * Builds a stateful, explainable chronological timeline for a given session's events.
 * 
 * PURE FUNCTION:
 * - Deterministic output given identical sessionEvents and conflicts.
 * - Preserves ALL events (both winning and superseded/losing) with their effectiveStatus.
 * - Tracks state transitions step-by-step and flags sequence anomalies.
 */
export function buildTimeline(
  sessionEvents: NormalizedEvent[],
  conflicts: Conflict[]
): TimelineEntry[] {
  if (sessionEvents.length === 0) {
    return [];
  }

  // 1. Sort events chronologically by canonical total ordering
  const sortedEvents = [...sessionEvents].sort(canonicalEventSort);

  // 2. Index conflicts to assign effectiveStatus and conflict references
  const conflictMapByEventId = new Map<
    string,
    { conflictId: string; status: EffectiveStatus }
  >();

  for (const conflict of conflicts) {
    if (conflict.type === "CONFLICTING_AI_DIAGNOSTIC") {
      const winnerId = conflict.winningEventId;
      for (const eventId of conflict.involvedEventIds) {
        if (eventId !== winnerId) {
          // Losing AI diagnostic is superseded
          conflictMapByEventId.set(eventId, {
            conflictId: conflict.conflictId,
            status: "superseded",
          });
        } else {
          // Winning AI diagnostic is applied with conflict reference
          conflictMapByEventId.set(eventId, {
            conflictId: conflict.conflictId,
            status: "applied",
          });
        }
      }
    } else if (conflict.type === "OVERLAPPING_SESSION") {
      const winnerId = conflict.winningEventId;
      for (const eventId of conflict.involvedEventIds) {
        if (eventId !== winnerId) {
          conflictMapByEventId.set(eventId, {
            conflictId: conflict.conflictId,
            status: "rejected",
          });
        } else {
          conflictMapByEventId.set(eventId, {
            conflictId: conflict.conflictId,
            status: "applied",
          });
        }
      }
    } else if (conflict.type === "OUT_OF_ORDER") {
      for (const eventId of conflict.involvedEventIds) {
        // Late arriving events are applied once ordered
        if (!conflictMapByEventId.has(eventId)) {
          conflictMapByEventId.set(eventId, {
            conflictId: conflict.conflictId,
            status: "applied",
          });
        }
      }
    }
  }

  // 3. Walk the chronological stream and evaluate state transitions
  const timeline: TimelineEntry[] = [];
  let currentState: SessionState | "UNINITIALIZED" = "UNINITIALIZED";

  for (const event of sortedEvents) {
    const conflictMeta = conflictMapByEventId.get(event.eventId);
    const effectiveStatus: EffectiveStatus = conflictMeta
      ? conflictMeta.status
      : "applied";
    const conflictId = conflictMeta?.conflictId;

    let stateTransition: StateTransition | undefined;
    let anomaly: string | undefined;

    if (effectiveStatus === "applied") {
      let nextState: SessionState;

      switch (event.event_type) {
        case "audio_stimulus":
          nextState = "STIMULUS_SENT";
          break;

        case "patient_response":
          nextState = "RESPONSE_RECORDED";
          if (currentState !== "STIMULUS_SENT") {
            anomaly = `Anomaly: 'patient_response' received in state '${currentState}' without preceding stimulus`;
          }
          break;

        case "ai_diagnostic":
          nextState = "AI_ANALYSIS_COMPLETE";
          if (
            currentState !== "RESPONSE_RECORDED" &&
            currentState !== "STIMULUS_SENT"
          ) {
            anomaly = `Anomaly: 'ai_diagnostic' emitted in state '${currentState}' without prior stimulus or response`;
          }
          break;

        default:
          nextState = "SESSION_STARTED";
          break;
      }

      stateTransition = {
        fromState: currentState,
        toState: nextState,
        triggeringEventId: event.eventId,
        timestampMs: event.timestampMs,
        sessionId: event.session_id,
        anomaly,
      };

      currentState = nextState;
    }

    timeline.push({
      event,
      effectiveStatus,
      conflictId,
      stateTransition,
      anomaly,
    });
  }

  return timeline;
}
