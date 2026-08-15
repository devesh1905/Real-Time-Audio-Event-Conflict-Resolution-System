import { describe, expect, it } from "vitest";
import { detectAndResolve } from "../conflicts.js";
import { normalizeEvent } from "../normalize.js";
import { NormalizedEvent } from "../../types/event.js";

describe("RULE-OOO-001: OUT_OF_ORDER Conflict Resolution", () => {
  it("detects when a late-arriving event has an earlier timestamp than the watermark event", () => {
    // Event A (Stimulus) arrived at t=100
    const rawA = {
      session_id: "sess_ooo_1",
      test_type: "PureTone",
      timestamp: "2026-08-15T10:00:05.000Z",
      event_type: "ai_diagnostic",
      data: { epoch_id: "EP-1", classification: "NORMAL" },
      source: "AUDIOMETER_01",
    };
    const eventA = normalizeEvent(rawA, 100) as NormalizedEvent;

    // Event B (Late patient response) arrived at t=200, but has timestamp at 10:00:02.000Z
    const rawB = {
      session_id: "sess_ooo_1",
      test_type: "PureTone",
      timestamp: "2026-08-15T10:00:02.000Z",
      event_type: "patient_response",
      data: { response_time_ms: 250 },
      source: "AUDIOMETER_01",
    };
    const eventB = normalizeEvent(rawB, 200) as NormalizedEvent;

    const { timeline, conflicts } = detectAndResolve([eventA, eventB]);

    expect(conflicts).toHaveLength(1);
    const c = conflicts[0];
    expect(c.type).toBe("OUT_OF_ORDER");
    expect(c.resolutionRuleApplied).toBe("RULE-OOO-001");
    expect(c.involvedEventIds).toEqual([eventB.eventId, eventA.eventId]);
    expect(c.winningEventId).toBe(eventB.eventId);
    expect(c.resolutionOutcome).toBe("ACCEPTED_LATE_ARRIVING_EVENT");

    // Timeline is sorted chronologically
    expect(timeline).toHaveLength(2);
    expect(timeline[0].eventId).toBe(eventB.eventId);
    expect(timeline[1].eventId).toBe(eventA.eventId);
  });

  it("does not flag events that arrive in strict chronological order", () => {
    const raw1 = {
      session_id: "sess_in_order",
      test_type: "PureTone",
      timestamp: "2026-08-15T10:00:01.000Z",
      event_type: "audio_stimulus",
      data: { frequency_hz: 1000 },
      source: "AUDIOMETER_01",
    };
    const raw2 = {
      session_id: "sess_in_order",
      test_type: "PureTone",
      timestamp: "2026-08-15T10:00:02.000Z",
      event_type: "patient_response",
      data: { response_detected: true },
      source: "AUDIOMETER_01",
    };

    const e1 = normalizeEvent(raw1, 100) as NormalizedEvent;
    const e2 = normalizeEvent(raw2, 200) as NormalizedEvent;

    const { timeline, conflicts } = detectAndResolve([e1, e2]);
    expect(conflicts).toHaveLength(0);
    expect(timeline).toHaveLength(2);
  });
});
