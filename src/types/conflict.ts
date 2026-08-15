/**
 * Closed set of detectable conflict types in audiology workflows.
 */
export type ConflictType =
  | "OUT_OF_ORDER"
  | "OVERLAPPING_SESSION"
  | "CONFLICTING_AI_DIAGNOSTIC";

/**
 * Conflict represents a detected contradiction or anomaly in the event stream
 * along with its deterministic resolution metadata.
 */
export interface Conflict {
  conflictId: string;
  type: ConflictType;
  sessionId: string;
  involvedEventIds: string[];
  detectedAtMs: number;
  description: string;
  resolutionRuleApplied: string;
  resolutionOutcome: string;
  winningEventId: string | null;
}
