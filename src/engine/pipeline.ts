import { Conflict } from "../types/conflict.js";
import { NormalizedEvent, RejectedEvent } from "../types/event.js";
import { detectAndResolve } from "./conflicts.js";
import { isNormalizedEvent, normalizeEvent } from "./normalize.js";
import { appendEvent, EventStore, getAllEvents } from "./store.js";

export interface PipelineResult {
  timeline: NormalizedEvent[];
  conflicts: Conflict[];
  rejected: RejectedEvent[];
}

/**
 * End-to-end processing pipeline for incoming event batches:
 * 1. Normalizes and validates each raw payload.
 * 2. Collects rejected payloads into `rejected`.
 * 3. Appends valid normalized events into the append-only `store` (idempotently deduplicated).
 * 4. Pulls all current events from the store and executes multi-pass deterministic conflict resolution.
 * 
 * IDEMPOTENCY & DETERMINISM GUARANTEE:
 * Calling `processEvents` multiple times with the same inputs against the same or fresh store
 * produces byte-identical, deterministic results.
 */
export function processEvents(
  rawEvents: unknown[],
  store: EventStore,
  receivedAtMs: number = 0
): PipelineResult {
  const rejected: RejectedEvent[] = [];

  for (const raw of rawEvents) {
    const result = normalizeEvent(raw, receivedAtMs);
    if (isNormalizedEvent(result)) {
      appendEvent(store, result);
    } else {
      rejected.push(result);
    }
  }

  const allStoredEvents = getAllEvents(store);
  const { timeline, conflicts } = detectAndResolve(allStoredEvents);

  return {
    timeline,
    conflicts,
    rejected,
  };
}
