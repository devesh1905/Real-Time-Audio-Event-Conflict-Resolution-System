import { NormalizedEvent } from "../types/event.js";

/**
 * In-memory append-only event store state representation.
 */
export interface EventStore {
  /**
   * Events grouped by session_id in the order they were successfully appended.
   */
  readonly sessions: Map<string, NormalizedEvent[]>;

  /**
   * Set of seen event IDs per session for O(1) deduplication / idempotency.
   */
  readonly seenEventIds: Map<string, Set<string>>;
}

/**
 * Creates a fresh, empty in-memory EventStore.
 */
export function createEventStore(): EventStore {
  return {
    sessions: new Map(),
    seenEventIds: new Map(),
  };
}

/**
 * Appends a normalized event to the store for its session.
 * 
 * IDEMPOTENCY GUARANTEE:
 * If an event with the identical deterministic `eventId` has already been appended
 * to this session's log, this operation is a complete NO-OP and returns `false`.
 * Otherwise, it appends the event and returns `true`.
 */
export function appendEvent(
  store: EventStore,
  event: NormalizedEvent
): boolean {
  const sessionId = event.session_id;

  let sessionEvents = store.sessions.get(sessionId);
  let sessionSeenIds = store.seenEventIds.get(sessionId);

  if (!sessionEvents || !sessionSeenIds) {
    sessionEvents = [];
    sessionSeenIds = new Set<string>();
    store.sessions.set(sessionId, sessionEvents);
    store.seenEventIds.set(sessionId, sessionSeenIds);
  }

  // Idempotency check
  if (sessionSeenIds.has(event.eventId)) {
    return false;
  }

  sessionSeenIds.add(event.eventId);
  sessionEvents.push(event);
  return true;
}

/**
 * Returns a shallow copy of all events recorded for a given session.
 */
export function getSessionEvents(
  store: EventStore,
  sessionId: string
): NormalizedEvent[] {
  const events = store.sessions.get(sessionId);
  return events ? [...events] : [];
}

/**
 * Returns all recorded session IDs.
 */
export function getAllSessions(store: EventStore): string[] {
  return Array.from(store.sessions.keys());
}

/**
 * Returns all events across all sessions, ordered deterministically by:
 * 1. timestampMs ASC
 * 2. receivedAtMs ASC
 * 3. eventId ASC
 */
export function getAllEvents(store: EventStore): NormalizedEvent[] {
  const all: NormalizedEvent[] = [];
  for (const events of store.sessions.values()) {
    for (const e of events) {
      all.push(e);
    }
  }

  return all.sort(canonicalEventComparator);
}

/**
 * Canonical total ordering comparator for NormalizedEvents.
 */
export function canonicalEventComparator(
  a: NormalizedEvent,
  b: NormalizedEvent
): number {
  if (a.timestampMs !== b.timestampMs) {
    return a.timestampMs - b.timestampMs;
  }
  if (a.receivedAtMs !== b.receivedAtMs) {
    return a.receivedAtMs - b.receivedAtMs;
  }
  return a.eventId.localeCompare(b.eventId);
}
