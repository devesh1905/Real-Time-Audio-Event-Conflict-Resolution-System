/**
 * Supported clinical audiology test types.
 */
export type TestType = "PureTone" | "SpeechInNoise" | "OAE";

/**
 * Supported domain event types in an audiology test stream.
 */
export type EventType = "audio_stimulus" | "patient_response" | "ai_diagnostic";

/**
 * RawEvent represents the exact shape of an incoming payload from POST /events.
 */
export interface RawEvent {
  session_id: string;
  test_type: TestType;
  timestamp: string; // ISO 8601 string, e.g. "2026-08-15T12:00:00.000Z"
  event_type: EventType;
  data: Record<string, unknown>;
  source: string;
}

/**
 * NormalizedEvent represents a validated, enriched event ready for stream processing.
 * 
 * - timestampMs: Numeric epoch millisecond conversion of ISO 8601 timestamp.
 * - eventId: Deterministic SHA-256 (or xxHash64) hash of:
 *   session_id + timestamp + event_type + source + stableCanonicalJson(data).
 * - receivedAtMs: Wall-clock epoch millisecond timestamp when the event reached the server.
 */
export interface NormalizedEvent extends RawEvent {
  eventId: string;
  timestampMs: number;
  receivedAtMs: number;
}

/**
 * RejectedEvent captures malformed, unparseable, or schema-invalid incoming event payloads.
 */
export interface RejectedEvent {
  rawPayload: unknown;
  rejectionReason: string;
  rejectedAtMs: number;
  partialEvent?: Partial<NormalizedEvent>;
}
