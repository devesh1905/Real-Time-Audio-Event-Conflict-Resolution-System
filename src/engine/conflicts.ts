import { createHash } from "node:crypto";
import { Conflict, ConflictType } from "../types/conflict.js";
import { NormalizedEvent } from "../types/event.js";

/**
 * Result structure returned by conflict detection and resolution.
 */
export interface ResolutionResult {
  timeline: NormalizedEvent[];
  conflicts: Conflict[];
}

/**
 * Deterministic hash generator for Conflict IDs.
 */
function createConflictId(ruleId: string, contextKey: string): string {
  return createHash("sha256")
    .update(`${ruleId}|${contextKey}`, "utf8")
    .digest("hex")
    .slice(0, 32);
}

/**
 * Canonical total ordering comparator for input normalization.
 * 
 * Order definition:
 * 1. timestampMs ASC (chronological progression)
 * 2. receivedAtMs ASC (server observation order)
 * 3. eventId ASC (lexicographical ASCII code-point tie-break)
 */
export function canonicalEventSort(a: NormalizedEvent, b: NormalizedEvent): number {
  if (a.timestampMs !== b.timestampMs) {
    return a.timestampMs - b.timestampMs;
  }
  if (a.receivedAtMs !== b.receivedAtMs) {
    return a.receivedAtMs - b.receivedAtMs;
  }
  return a.eventId.localeCompare(b.eventId);
}

/**
 * Ingestion arrival comparator for simulating streaming arrival sequence.
 */
export function ingestionOrderSort(a: NormalizedEvent, b: NormalizedEvent): number {
  if (a.receivedAtMs !== b.receivedAtMs) {
    return a.receivedAtMs - b.receivedAtMs;
  }
  if (a.timestampMs !== b.timestampMs) {
    return a.timestampMs - b.timestampMs;
  }
  return a.eventId.localeCompare(b.eventId);
}

/**
 * Robust SemVer comparator for Model Version comparison (major.minor.patch).
 * Returns > 0 if verA > verB, < 0 if verA < verB, 0 if equal.
 */
export function compareSemVer(verA?: unknown, verB?: unknown): number {
  const strA = typeof verA === "string" ? verA.replace(/^v/, "") : "0.0.0";
  const strB = typeof verB === "string" ? verB.replace(/^v/, "") : "0.0.0";

  const partsA = strA.split(".").map((p) => parseInt(p, 10) || 0);
  const partsB = strB.split(".").map((p) => parseInt(p, 10) || 0);

  for (let i = 0; i < 3; i++) {
    const diff = (partsA[i] || 0) - (partsB[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * Extracts target epoch identifier for an AI diagnostic event.
 */
function getEpochKey(data: Record<string, unknown>): string {
  if (typeof data.epoch_id === "string" && data.epoch_id.length > 0) {
    return data.epoch_id;
  }
  const freq = data.frequency_hz ?? "unknown_freq";
  const ear = data.ear ?? "unknown_ear";
  const level = data.stimulus_level_db ?? "unknown_level";
  return `${ear}_${freq}Hz_${level}dB`;
}

/**
 * Detects and resolves conflicts across the provided set of normalized events.
 * 
 * CRITICAL FOR DETERMINISM:
 * 1. Events are first canonically ordered so evaluation is completely independent
 *    of the order in which events were passed into the array.
 * 2. Detection passes execute in a STRICT, FIXED sequence:
 *    - Pass 1: OUT_OF_ORDER (RULE-OOO-001)
 *    - Pass 2: OVERLAPPING_SESSION (RULE-OS-001)
 *    - Pass 3: CONFLICTING_AI_DIAGNOSTIC (RULE-CAID-001)
 * 3. Each detected conflict produces an explainable, human-readable Conflict object
 *    with an exact rule reference and winning event identifier.
 */
export function detectAndResolve(events: NormalizedEvent[]): ResolutionResult {
  if (events.length === 0) {
    return { timeline: [], conflicts: [] };
  }

  // 1. Initial canonical sort guarantees deterministic starting point
  const canonicalEvents = [...events].sort(canonicalEventSort);
  const conflicts: Conflict[] = [];

  // Group events by session for session-level evaluation
  const sessionMap = new Map<string, NormalizedEvent[]>();
  for (const event of canonicalEvents) {
    let list = sessionMap.get(event.session_id);
    if (!list) {
      list = [];
      sessionMap.set(event.session_id, list);
    }
    list.push(event);
  }

  // ---------------------------------------------------------------------------
  // PASS 1: OUT_OF_ORDER (RULE-OOO-001)
  // Evaluates pairwise watermark violations per session based on ingestion arrival.
  // ---------------------------------------------------------------------------
  const sortedSessionIds = Array.from(sessionMap.keys()).sort();
  for (const sessionId of sortedSessionIds) {
    const sessionEvents = sessionMap.get(sessionId)!;
    // Order by arrival sequence to detect out-of-order delivery
    const arrivalStream = [...sessionEvents].sort(ingestionOrderSort);

    let maxTimestampSeen = -Infinity;
    let watermarkEvent: NormalizedEvent | null = null;

    for (const incoming of arrivalStream) {
      if (watermarkEvent !== null && incoming.timestampMs < maxTimestampSeen) {
        // Trigger out-of-order conflict
        const conflictId = createConflictId(
          "RULE-OOO-001",
          `${sessionId}:${incoming.eventId}:${watermarkEvent.eventId}`
        );

        conflicts.push({
          conflictId,
          type: "OUT_OF_ORDER",
          sessionId,
          involvedEventIds: [incoming.eventId, watermarkEvent.eventId],
          detectedAtMs: incoming.receivedAtMs,
          description: `Late-arriving event '${incoming.eventId}' (${incoming.event_type} at ${incoming.timestamp}) arrived after watermark event '${watermarkEvent.eventId}' (${watermarkEvent.event_type} at ${watermarkEvent.timestamp})`,
          resolutionRuleApplied: "RULE-OOO-001",
          resolutionOutcome: "ACCEPTED_LATE_ARRIVING_EVENT",
          winningEventId: incoming.eventId,
        });
      }

      if (incoming.timestampMs > maxTimestampSeen) {
        maxTimestampSeen = incoming.timestampMs;
        watermarkEvent = incoming;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // PASS 2: OVERLAPPING_SESSION (RULE-OS-001)
  // Detects concurrent active sessions competing on the same physical hardware channel.
  // ---------------------------------------------------------------------------
  const quarantinedSessionIds = new Set<string>();

  // Group sessions by source
  const sourceToSessionsMap = new Map<string, string[]>();
  for (const [sessionId, sEvents] of sessionMap.entries()) {
    if (sEvents.length === 0) continue;
    const source = sEvents[0].source;
    let sList = sourceToSessionsMap.get(source);
    if (!sList) {
      sList = [];
      sourceToSessionsMap.set(source, sList);
    }
    sList.push(sessionId);
  }

  const sortedSources = Array.from(sourceToSessionsMap.keys()).sort();
  for (const source of sortedSources) {
    const sessionIds = sourceToSessionsMap.get(source)!.sort();
    if (sessionIds.length < 2) continue;

    // Compare all distinct session pairs deterministically
    for (let i = 0; i < sessionIds.length; i++) {
      for (let j = i + 1; j < sessionIds.length; j++) {
        const sIdA = sessionIds[i];
        const sIdB = sessionIds[j];

        const eventsA = sessionMap.get(sIdA)!;
        const eventsB = sessionMap.get(sIdB)!;

        if (eventsA.length === 0 || eventsB.length === 0) continue;

        // Earliest events
        const initA = eventsA.reduce((min, e) =>
          e.timestampMs < min.timestampMs ? e : min
        );
        const initB = eventsB.reduce((min, e) =>
          e.timestampMs < min.timestampMs ? e : min
        );

        // Max timestamps (LastActiveMs)
        const lastActiveA = Math.max(...eventsA.map((e) => e.timestampMs));
        const lastActiveB = Math.max(...eventsB.map((e) => e.timestampMs));

        // Check if sessions overlap within 30,000 ms lease window
        const isOverlapping =
          Math.abs(initB.timestampMs - lastActiveA) < 30_000 ||
          Math.abs(initA.timestampMs - lastActiveB) < 30_000;

        if (isOverlapping) {
          // Tie-breaking cascade:
          // Tier 1: Earliest timestampMs
          // Tier 2: Earliest receivedAtMs
          // Tier 3: Lexicographical session_id ASC
          let winnerSessionId: string;
          let loserSessionId: string;
          let winnerInitEvent: NormalizedEvent;
          let loserInitEvent: NormalizedEvent;

          if (initA.timestampMs !== initB.timestampMs) {
            if (initA.timestampMs < initB.timestampMs) {
              winnerSessionId = sIdA;
              loserSessionId = sIdB;
              winnerInitEvent = initA;
              loserInitEvent = initB;
            } else {
              winnerSessionId = sIdB;
              loserSessionId = sIdA;
              winnerInitEvent = initB;
              loserInitEvent = initA;
            }
          } else if (initA.receivedAtMs !== initB.receivedAtMs) {
            if (initA.receivedAtMs < initB.receivedAtMs) {
              winnerSessionId = sIdA;
              loserSessionId = sIdB;
              winnerInitEvent = initA;
              loserInitEvent = initB;
            } else {
              winnerSessionId = sIdB;
              loserSessionId = sIdA;
              winnerInitEvent = initB;
              loserInitEvent = initA;
            }
          } else {
            if (sIdA.localeCompare(sIdB) <= 0) {
              winnerSessionId = sIdA;
              loserSessionId = sIdB;
              winnerInitEvent = initA;
              loserInitEvent = initB;
            } else {
              winnerSessionId = sIdB;
              loserSessionId = sIdA;
              winnerInitEvent = initB;
              loserInitEvent = initA;
            }
          }

          quarantinedSessionIds.add(loserSessionId);

          const conflictId = createConflictId(
            "RULE-OS-001",
            `${source}:${winnerSessionId}:${loserSessionId}`
          );

          conflicts.push({
            conflictId,
            type: "OVERLAPPING_SESSION",
            sessionId: loserSessionId,
            involvedEventIds: [loserInitEvent.eventId, winnerInitEvent.eventId],
            detectedAtMs: Math.max(initA.receivedAtMs, initB.receivedAtMs),
            description: `Channel collision on source '${source}' between active session '${winnerSessionId}' and session '${loserSessionId}' within 30000ms active window`,
            resolutionRuleApplied: "RULE-OS-001",
            resolutionOutcome: `SESSION_${winnerSessionId}_PRIORITIZED`,
            winningEventId: winnerInitEvent.eventId,
          });
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // PASS 3: CONFLICTING_AI_DIAGNOSTIC (RULE-CAID-001)
  // Evaluates contradictory diagnostic predictions for identical test epochs.
  // ---------------------------------------------------------------------------
  const supersededEventIds = new Set<string>();

  for (const sessionId of sortedSessionIds) {
    if (quarantinedSessionIds.has(sessionId)) continue;

    const sessionEvents = sessionMap.get(sessionId)!;
    const aiEvents = sessionEvents.filter((e) => e.event_type === "ai_diagnostic");

    // Group by target epoch
    const epochMap = new Map<string, NormalizedEvent[]>();
    for (const aiEvent of aiEvents) {
      const epochKey = getEpochKey(aiEvent.data);
      let list = epochMap.get(epochKey);
      if (!list) {
        list = [];
        epochMap.set(epochKey, list);
      }
      list.push(aiEvent);
    }

    const sortedEpochs = Array.from(epochMap.keys()).sort();
    for (const epochKey of sortedEpochs) {
      const candidates = epochMap.get(epochKey)!;
      if (candidates.length < 2) continue;

      // Check if contradictory: classifications differ or thresholds differ
      const hasContradiction = candidates.some((c, _, arr) => {
        return arr.some(
          (other) =>
            c.data.classification !== other.data.classification ||
            (typeof c.data.threshold_db === "number" &&
              typeof other.data.threshold_db === "number" &&
              c.data.threshold_db !== other.data.threshold_db)
        );
      });

      if (!hasContradiction) continue;

      // Deterministic Cascade Sort:
      const sortedCandidates = [...candidates].sort((a, b) => {
        const confA =
          typeof a.data.confidence === "number"
            ? a.data.confidence
            : typeof a.data.confidence_score === "number"
            ? a.data.confidence_score
            : 0;
        const confB =
          typeof b.data.confidence === "number"
            ? b.data.confidence
            : typeof b.data.confidence_score === "number"
            ? b.data.confidence_score
            : 0;

        if (Math.abs(confA - confB) >= 1e-6) {
          return confB - confA; // Higher confidence wins
        }

        const semverDiff = compareSemVer(
          a.data.model_version,
          b.data.model_version
        );
        if (semverDiff !== 0) {
          return -semverDiff; // Higher SemVer wins
        }

        if (a.timestampMs !== b.timestampMs) {
          return b.timestampMs - a.timestampMs; // Later timestampMs wins
        }

        if (a.receivedAtMs !== b.receivedAtMs) {
          return a.receivedAtMs - b.receivedAtMs; // Earlier receivedAtMs wins
        }

        return a.eventId.localeCompare(b.eventId);
      });

      const winner = sortedCandidates[0];
      const losers = sortedCandidates.slice(1);

      for (const loser of losers) {
        supersededEventIds.add(loser.eventId);

        const conflictId = createConflictId(
          "RULE-CAID-001",
          `${sessionId}:${epochKey}:${loser.eventId}:${winner.eventId}`
        );

        const winnerConf = winner.data.confidence ?? winner.data.confidence_score ?? "N/A";
        const loserConf = loser.data.confidence ?? loser.data.confidence_score ?? "N/A";
        const winnerModel = winner.data.model_version ?? "unknown";
        const loserModel = loser.data.model_version ?? "unknown";

        conflicts.push({
          conflictId,
          type: "CONFLICTING_AI_DIAGNOSTIC",
          sessionId,
          involvedEventIds: [loser.eventId, winner.eventId],
          detectedAtMs: Math.max(loser.receivedAtMs, winner.receivedAtMs),
          description: `Contradictory AI diagnostic for epoch '${epochKey}': Winner '${winner.data.classification}' (confidence: ${winnerConf}, model: ${winnerModel}) supersedes '${loser.data.classification}' (confidence: ${loserConf}, model: ${loserModel})`,
          resolutionRuleApplied: "RULE-CAID-001",
          resolutionOutcome: `RESOLVED_BY_HIGHER_CONFIDENCE_OR_VERSION`,
          winningEventId: winner.eventId,
        });
      }
    }
  }

  // ---------------------------------------------------------------------------
  // FINAL TIMELINE RECONSTRUCTION
  // Excludes quarantined sessions and superseded events.
  // ---------------------------------------------------------------------------
  const timeline = canonicalEvents.filter((e) => {
    if (quarantinedSessionIds.has(e.session_id)) {
      return false;
    }
    if (supersededEventIds.has(e.eventId)) {
      return false;
    }
    return true;
  });

  return {
    timeline,
    conflicts,
  };
}
