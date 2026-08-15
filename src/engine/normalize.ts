import { createHash } from "node:crypto";
import {
  EventType,
  NormalizedEvent,
  RawEvent,
  RejectedEvent,
  TestType,
} from "../types/event.js";

const VALID_TEST_TYPES: ReadonlySet<TestType> = new Set([
  "PureTone",
  "SpeechInNoise",
  "OAE",
]);

const VALID_EVENT_TYPES: ReadonlySet<EventType> = new Set([
  "audio_stimulus",
  "patient_response",
  "ai_diagnostic",
]);

/**
 * Deterministically serializes a JS object by recursively sorting its keys.
 * Ensures consistent hashing across environments regardless of key insertion order.
 */
export function canonicalJsonStringify(obj: unknown): string {
  if (obj === null || typeof obj !== "object") {
    return JSON.stringify(obj);
  }

  if (Array.isArray(obj)) {
    return "[" + obj.map((item) => canonicalJsonStringify(item)).join(",") + "]";
  }

  const record = obj as Record<string, unknown>;
  const sortedKeys = Object.keys(record).sort();
  const entries = sortedKeys.map(
    (key) => `${JSON.stringify(key)}:${canonicalJsonStringify(record[key])}`
  );
  return "{" + entries.join(",") + "}";
}

/**
 * Computes a deterministic SHA-256 event ID based on canonical event contents.
 */
export function computeDeterministicEventId(
  sessionId: string,
  timestamp: string,
  eventType: string,
  source: string,
  data: Record<string, unknown>
): string {
  const payload = [
    sessionId,
    timestamp,
    eventType,
    source,
    canonicalJsonStringify(data),
  ].join("|");

  return createHash("sha256").update(payload, "utf8").digest("hex");
}

/**
 * Type guard for NormalizedEvent
 */
export function isNormalizedEvent(
  event: NormalizedEvent | RejectedEvent
): event is NormalizedEvent {
  return !("rejectionReason" in event);
}

/**
 * Type guard for RejectedEvent
 */
export function isRejectedEvent(
  event: NormalizedEvent | RejectedEvent
): event is RejectedEvent {
  return "rejectionReason" in event;
}

/**
 * Validates and normalizes an incoming event payload.
 * 
 * PURE FUNCTION:
 * - No direct I/O or Date.now() calls.
 * - `receivedAtMs` must be passed explicitly to ensure replay-safety and determinism.
 * 
 * DESIGN DECISION:
 * - If `timestamp` is missing, malformed, or unparseable, the event is strictly REJECTED.
 * - We do NOT default missing/invalid timestamps to server wall-clock time (`Date.now()`).
 *   Doing so would break determinism because replaying the same payload at two different
 *   times would produce different timestamps, differing `timestampMs`, different event hashes,
 *   and non-deterministic conflict evaluations.
 */
export function normalizeEvent(
  raw: unknown,
  receivedAtMs: number = 0
): NormalizedEvent | RejectedEvent {
  if (!raw || typeof raw !== "object") {
    return {
      rawPayload: raw,
      rejectionReason: "Payload must be a non-null JSON object",
      rejectedAtMs: receivedAtMs,
    };
  }

  const payload = raw as Partial<RawEvent>;

  // 1. Validate session_id
  if (
    typeof payload.session_id !== "string" ||
    payload.session_id.trim().length === 0
  ) {
    return {
      rawPayload: raw,
      rejectionReason: "Missing or invalid required field 'session_id' (must be non-empty string)",
      rejectedAtMs: receivedAtMs,
    };
  }

  // 2. Validate test_type
  if (
    typeof payload.test_type !== "string" ||
    !VALID_TEST_TYPES.has(payload.test_type as TestType)
  ) {
    return {
      rawPayload: raw,
      rejectionReason: `Invalid test_type '${payload.test_type}'. Expected one of: PureTone, SpeechInNoise, OAE`,
      rejectedAtMs: receivedAtMs,
    };
  }

  // 3. Validate timestamp
  if (typeof payload.timestamp !== "string") {
    return {
      rawPayload: raw,
      rejectionReason: "Missing required field 'timestamp' (must be ISO 8601 string)",
      rejectedAtMs: receivedAtMs,
    };
  }

  const parsedMs = Date.parse(payload.timestamp);
  if (Number.isNaN(parsedMs)) {
    return {
      rawPayload: raw,
      rejectionReason: `Malformed timestamp '${payload.timestamp}'. Must be a valid ISO 8601 string`,
      rejectedAtMs: receivedAtMs,
    };
  }

  // 4. Validate event_type
  if (
    typeof payload.event_type !== "string" ||
    !VALID_EVENT_TYPES.has(payload.event_type as EventType)
  ) {
    return {
      rawPayload: raw,
      rejectionReason: `Invalid event_type '${payload.event_type}'. Expected one of: audio_stimulus, patient_response, ai_diagnostic`,
      rejectedAtMs: receivedAtMs,
    };
  }

  // 5. Validate data payload
  if (
    !payload.data ||
    typeof payload.data !== "object" ||
    Array.isArray(payload.data)
  ) {
    return {
      rawPayload: raw,
      rejectionReason: "Missing or invalid required field 'data' (must be a JSON object record)",
      rejectedAtMs: receivedAtMs,
    };
  }

  // 6. Validate source
  if (typeof payload.source !== "string" || payload.source.trim().length === 0) {
    return {
      rawPayload: raw,
      rejectionReason: "Missing or invalid required field 'source' (must be non-empty string)",
      rejectedAtMs: receivedAtMs,
    };
  }

  const eventId = computeDeterministicEventId(
    payload.session_id,
    payload.timestamp,
    payload.event_type,
    payload.source,
    payload.data
  );

  return {
    session_id: payload.session_id,
    test_type: payload.test_type as TestType,
    timestamp: payload.timestamp,
    event_type: payload.event_type as EventType,
    data: payload.data,
    source: payload.source,
    eventId,
    timestampMs: parsedMs,
    receivedAtMs,
  };
}
