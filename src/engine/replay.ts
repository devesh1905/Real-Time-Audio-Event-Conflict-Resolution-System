import { AuditLog } from "../types/audit.js";
import { Conflict } from "../types/conflict.js";
import { RawEvent, RejectedEvent } from "../types/event.js";
import { TimelineEntry } from "../types/state.js";
import { generateAuditLog } from "./audit.js";
import { detectAndResolve } from "./conflicts.js";
import { isNormalizedEvent, normalizeEvent } from "./normalize.js";
import { appendEvent, createEventStore, getAllEvents, getSessionEvents } from "./store.js";
import { buildTimeline } from "./timeline.js";

export interface ReplayResult {
  timeline: TimelineEntry[];
  conflicts: Conflict[];
  auditLog: AuditLog;
  rejected: RejectedEvent[];
}

/**
 * Executes a deterministic, isolated replay of a session's events from scratch.
 * 
 * Uses a fresh in-memory store (isolated from server state), runs through:
 * normalize -> append -> detectAndResolve -> buildTimeline -> generateAuditLog
 * with an explicitly supplied fixed currentTimeMs for replay safety.
 */
export function replaySession(
  rawEvents: RawEvent[],
  currentTimeMs: number = 1786790000000
): ReplayResult {
  const freshStore = createEventStore();
  const rejected: RejectedEvent[] = [];

  for (const raw of rawEvents) {
    const arrivalTime =
      typeof (raw as any).receivedAtMs === "number"
        ? (raw as any).receivedAtMs
        : currentTimeMs;

    const result = normalizeEvent(raw, arrivalTime);
    if (isNormalizedEvent(result)) {
      appendEvent(freshStore, result);
    } else {
      rejected.push(result);
    }
  }

  const allEvents = getAllEvents(freshStore);
  const { conflicts } = detectAndResolve(allEvents);

  // Extract session ID from first event (or fallback to default if empty)
  const sessionId = rawEvents.length > 0 && rawEvents[0].session_id
    ? rawEvents[0].session_id
    : "replay_session";

  const sessionEvents = getSessionEvents(freshStore, sessionId);
  const timeline = buildTimeline(sessionEvents, conflicts);
  const auditLog = generateAuditLog(sessionId, timeline, conflicts, currentTimeMs);

  return {
    timeline,
    conflicts,
    auditLog,
    rejected,
  };
}

/**
 * Simple deterministic pseudorandom number generator (Mulberry32).
 * Guarantees bit-for-bit identical shuffle sequences across platforms with a fixed seed.
 */
export function createSeededRandom(seed: number = 42): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministically shuffles an array of RawEvents and injects duplicate copies.
 */
export function deterministicShuffleAndDuplicate(
  events: RawEvent[],
  seed: number = 42
): RawEvent[] {
  if (events.length === 0) return [];

  const rand = createSeededRandom(seed);
  const workingList = [...events];

  // Inject duplicate copies of selected elements
  if (events.length > 0) {
    const duplicateCount = Math.min(3, events.length);
    for (let i = 0; i < duplicateCount; i++) {
      const idx = Math.floor(rand() * events.length);
      workingList.push(JSON.parse(JSON.stringify(events[idx])));
    }
  }

  // Fisher-Yates deterministic shuffle
  for (let i = workingList.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const temp = workingList[i];
    workingList[i] = workingList[j];
    workingList[j] = temp;
  }

  return workingList;
}

/**
 * Compares two AuditLogs for exact semantic equivalence, ignoring only the audit_timestamp metadata.
 */
export function compareAuditLogs(
  logA: AuditLog,
  logB: AuditLog
): { identical: boolean; diff: string | null } {
  // Strip audit_timestamp for semantic comparison
  const strippedA = {
    ...logA,
    audit_timestamp: undefined,
  };
  const strippedB = {
    ...logB,
    audit_timestamp: undefined,
  };

  const jsonA = JSON.stringify(strippedA);
  const jsonB = JSON.stringify(strippedB);

  if (jsonA === jsonB) {
    return { identical: true, diff: null };
  }

  // Build human-readable diff explanation
  const diffs: string[] = [];

  if (logA.session_id !== logB.session_id) {
    diffs.push(`session_id mismatch: '${logA.session_id}' vs '${logB.session_id}'`);
  }

  if (logA.events.length !== logB.events.length) {
    diffs.push(`event count mismatch: ${logA.events.length} vs ${logB.events.length}`);
  } else {
    for (let i = 0; i < logA.events.length; i++) {
      if (logA.events[i].eventId !== logB.events[i].eventId) {
        diffs.push(`event[${i}] eventId mismatch: '${logA.events[i].eventId}' vs '${logB.events[i].eventId}'`);
      }
    }
  }

  if (logA.resolved_conflicts.length !== logB.resolved_conflicts.length) {
    diffs.push(`conflicts count mismatch: ${logA.resolved_conflicts.length} vs ${logB.resolved_conflicts.length}`);
  }

  if (logA.final_decision !== logB.final_decision) {
    diffs.push(`final_decision mismatch: '${logA.final_decision}' vs '${logB.final_decision}'`);
  }

  return {
    identical: false,
    diff: diffs.length > 0 ? diffs.join("; ") : "Structural metadata discrepancy",
  };
}
