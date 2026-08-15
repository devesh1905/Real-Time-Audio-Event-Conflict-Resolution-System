import { describe, expect, it } from "vitest";
import { detectAndResolve } from "../conflicts.js";
import { normalizeEvent } from "../normalize.js";
import { NormalizedEvent } from "../../types/event.js";

describe("RULE-CAID-001: CONFLICTING_AI_DIAGNOSTIC Conflict Resolution", () => {
  it("resolves contradictory AI diagnostics by preferring higher confidence score", () => {
    const rawD1 = {
      session_id: "sess_ai_1",
      test_type: "PureTone",
      timestamp: "2026-08-15T10:00:10.000Z",
      event_type: "ai_diagnostic",
      data: {
        epoch_id: "EP-1000-L",
        classification: "RESPONSE_DETECTED",
        confidence: 0.95,
        model_version: "2.0.0",
      },
      source: "AI_WORKER_1",
    };
    const rawD2 = {
      session_id: "sess_ai_1",
      test_type: "PureTone",
      timestamp: "2026-08-15T10:00:10.000Z",
      event_type: "ai_diagnostic",
      data: {
        epoch_id: "EP-1000-L",
        classification: "NO_RESPONSE",
        confidence: 0.82,
        model_version: "2.1.0",
      },
      source: "AI_WORKER_2",
    };

    const d1 = normalizeEvent(rawD1, 100) as NormalizedEvent;
    const d2 = normalizeEvent(rawD2, 110) as NormalizedEvent;

    const { timeline, conflicts } = detectAndResolve([d1, d2]);

    expect(conflicts).toHaveLength(1);
    const c = conflicts[0];
    expect(c.type).toBe("CONFLICTING_AI_DIAGNOSTIC");
    expect(c.resolutionRuleApplied).toBe("RULE-CAID-001");
    expect(c.winningEventId).toBe(d1.eventId); // 0.95 > 0.82

    // Timeline only includes winning event
    expect(timeline).toHaveLength(1);
    expect(timeline[0].eventId).toBe(d1.eventId);
  });

  it("breaks tie with model_version (SemVer) when confidence is equal", () => {
    const rawD1 = {
      session_id: "sess_ai_2",
      test_type: "PureTone",
      timestamp: "2026-08-15T10:00:10.000Z",
      event_type: "ai_diagnostic",
      data: {
        epoch_id: "EP-2000-R",
        classification: "RESPONSE_DETECTED",
        confidence: 0.90,
        model_version: "2.1.0",
      },
      source: "AI_WORKER_1",
    };
    const rawD2 = {
      session_id: "sess_ai_2",
      test_type: "PureTone",
      timestamp: "2026-08-15T10:00:10.000Z",
      event_type: "ai_diagnostic",
      data: {
        epoch_id: "EP-2000-R",
        classification: "NO_RESPONSE",
        confidence: 0.90,
        model_version: "2.0.4",
      },
      source: "AI_WORKER_2",
    };

    const d1 = normalizeEvent(rawD1, 100) as NormalizedEvent;
    const d2 = normalizeEvent(rawD2, 110) as NormalizedEvent;

    const { timeline, conflicts } = detectAndResolve([d1, d2]);

    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].winningEventId).toBe(d1.eventId); // v2.1.0 > v2.0.4
    expect(timeline).toHaveLength(1);
    expect(timeline[0].eventId).toBe(d1.eventId);
  });

  it("does not flag non-contradictory diagnostics for different epochs", () => {
    const raw1 = {
      session_id: "sess_ai_3",
      test_type: "PureTone",
      timestamp: "2026-08-15T10:00:10.000Z",
      event_type: "ai_diagnostic",
      data: { epoch_id: "EP-1", classification: "NORMAL", confidence: 0.9 },
      source: "AI_WORKER_1",
    };
    const raw2 = {
      session_id: "sess_ai_3",
      test_type: "PureTone",
      timestamp: "2026-08-15T10:00:15.000Z",
      event_type: "ai_diagnostic",
      data: { epoch_id: "EP-2", classification: "MILD_LOSS", confidence: 0.9 },
      source: "AI_WORKER_1",
    };

    const e1 = normalizeEvent(raw1, 100) as NormalizedEvent;
    const e2 = normalizeEvent(raw2, 150) as NormalizedEvent;

    const { timeline, conflicts } = detectAndResolve([e1, e2]);
    expect(conflicts).toHaveLength(0);
    expect(timeline).toHaveLength(2);
  });
});
