import { describe, expect, it } from "vitest";
import { detectAndResolve } from "../conflicts.js";
import { normalizeEvent } from "../normalize.js";
import { NormalizedEvent } from "../../types/event.js";

describe("RULE-OS-001: OVERLAPPING_SESSION Conflict Resolution", () => {
  it("detects and resolves overlapping sessions on the same hardware source within 30s", () => {
    // Session Alpha starts at 10:00:00.000Z on BOOTH_01
    const rawAlpha1 = {
      session_id: "session_alpha",
      test_type: "PureTone",
      timestamp: "2026-08-15T10:00:00.000Z",
      event_type: "audio_stimulus",
      data: { frequency_hz: 1000 },
      source: "BOOTH_01",
    };
    const eAlpha1 = normalizeEvent(rawAlpha1, 100) as NormalizedEvent;

    // Session Beta attempts to start at 10:00:05.000Z on same BOOTH_01
    const rawBeta1 = {
      session_id: "session_beta",
      test_type: "PureTone",
      timestamp: "2026-08-15T10:00:05.000Z",
      event_type: "audio_stimulus",
      data: { frequency_hz: 1000 },
      source: "BOOTH_01",
    };
    const eBeta1 = normalizeEvent(rawBeta1, 150) as NormalizedEvent;

    const { timeline, conflicts } = detectAndResolve([eAlpha1, eBeta1]);

    expect(conflicts).toHaveLength(1);
    const c = conflicts[0];
    expect(c.type).toBe("OVERLAPPING_SESSION");
    expect(c.resolutionRuleApplied).toBe("RULE-OS-001");
    expect(c.winningEventId).toBe(eAlpha1.eventId); // Earliest session start wins
    expect(c.resolutionOutcome).toBe("SESSION_session_alpha_PRIORITIZED");

    // The losing session's events are excluded from active timeline
    expect(timeline).toHaveLength(1);
    expect(timeline[0].session_id).toBe("session_alpha");
  });

  it("breaks ties with receivedAtMs when session start timestamps are identical", () => {
    // Both sessions start at identical timestamp 10:00:00.000Z
    const raw1 = {
      session_id: "session_x",
      test_type: "PureTone",
      timestamp: "2026-08-15T10:00:00.000Z",
      event_type: "audio_stimulus",
      data: { frequency_hz: 500 },
      source: "BOOTH_02",
    };
    const raw2 = {
      session_id: "session_y",
      test_type: "PureTone",
      timestamp: "2026-08-15T10:00:00.000Z",
      event_type: "audio_stimulus",
      data: { frequency_hz: 500 },
      source: "BOOTH_02",
    };

    const eX = normalizeEvent(raw1, 100) as NormalizedEvent;
    const eY = normalizeEvent(raw2, 120) as NormalizedEvent; // arrived later

    const { timeline, conflicts } = detectAndResolve([eX, eY]);

    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].winningEventId).toBe(eX.eventId);
    expect(timeline).toHaveLength(1);
    expect(timeline[0].session_id).toBe("session_x");
  });

  it("does not flag sessions operating on distinct hardware sources", () => {
    const rawA = {
      session_id: "sess_1",
      test_type: "PureTone",
      timestamp: "2026-08-15T10:00:00.000Z",
      event_type: "audio_stimulus",
      data: {},
      source: "ROOM_A",
    };
    const rawB = {
      session_id: "sess_2",
      test_type: "PureTone",
      timestamp: "2026-08-15T10:00:02.000Z",
      event_type: "audio_stimulus",
      data: {},
      source: "ROOM_B",
    };

    const eA = normalizeEvent(rawA, 100) as NormalizedEvent;
    const eB = normalizeEvent(rawB, 110) as NormalizedEvent;

    const { timeline, conflicts } = detectAndResolve([eA, eB]);
    expect(conflicts).toHaveLength(0);
    expect(timeline).toHaveLength(2);
  });
});
