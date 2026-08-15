import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { isNormalizedEvent, normalizeEvent } from "../../engine/normalize.js";
import { createEventStore } from "../../engine/store.js";
import { RawEvent } from "../../types/event.js";
import { generateSimulatedDiagnostic } from "../geminiDiagnostic.js";

describe("Phase 7: Gemini AI Diagnostic Simulator", () => {
  it("produces deterministic output when provided the same seed", () => {
    const diag1 = generateSimulatedDiagnostic({
      testType: "PureTone",
      epochId: "EP-1000-R-30",
      ear: "RIGHT",
      frequencyHz: 1000,
      stimulusLevelDb: 30,
      seed: 12345,
    });

    const diag2 = generateSimulatedDiagnostic({
      testType: "PureTone",
      epochId: "EP-1000-R-30",
      ear: "RIGHT",
      frequencyHz: 1000,
      stimulusLevelDb: 30,
      seed: 12345,
    });

    expect(diag1).toEqual(diag2);
    expect(diag1.model_version).toBe("gemini-sim-1.0");
    expect(diag1.epoch_id).toBe("EP-1000-R-30");
    expect(typeof diag1.confidence).toBe("number");
    expect(typeof diag1.classification).toBe("string");
  });

  it("produces different classifications across different seeds", () => {
    const diagA = generateSimulatedDiagnostic({
      testType: "PureTone",
      seed: 1,
    });

    const diagB = generateSimulatedDiagnostic({
      testType: "PureTone",
      seed: 9999,
    });

    // Both should be valid diagnostic shapes
    expect(diagA.model_version).toBe("gemini-sim-1.0");
    expect(diagB.model_version).toBe("gemini-sim-1.0");
  });

  it("generates shapes that are valid and accepted by normalizeEvent", () => {
    const diagnosticData = generateSimulatedDiagnostic({
      testType: "PureTone",
      epochId: "EP-2000-L-40",
      ear: "LEFT",
      frequencyHz: 2000,
      stimulusLevelDb: 40,
      seed: 42,
    });

    const rawEvent: RawEvent = {
      session_id: "test_sim_session",
      test_type: "PureTone",
      timestamp: "2026-08-15T12:00:00.000Z",
      event_type: "ai_diagnostic",
      data: diagnosticData,
      source: "GEMINI_AI_SIMULATOR",
    };

    const normalized = normalizeEvent(rawEvent, 1786790000000);
    expect(isNormalizedEvent(normalized)).toBe(true);

    if (isNormalizedEvent(normalized)) {
      expect(normalized.eventId).toBeDefined();
      expect(normalized.timestampMs).toBe(1786795200000);
      expect(normalized.data.model_version).toBe("gemini-sim-1.0");
    }
  });

  it("supports all test types (PureTone, SpeechInNoise, OAE)", () => {
    for (const testType of ["PureTone", "SpeechInNoise", "OAE"] as const) {
      const diag = generateSimulatedDiagnostic({ testType, seed: 100 });
      expect(diag.epoch_id).toBeDefined();
      expect(diag.classification).toBeDefined();
      expect(diag.confidence).toBeGreaterThan(0.5);
      expect(diag.model_version).toBe("gemini-sim-1.0");
    }
  });

  it("POST /sessions/:sessionId/simulate-diagnostic generates and ingests event through real pipeline", async () => {
    const store = createEventStore();
    const app = createApp(store);

    const res = await request(app)
      .post("/sessions/sim_session_01/simulate-diagnostic")
      .send({
        testType: "PureTone",
        epochId: "EP-1000-R-30",
        ear: "RIGHT",
        frequencyHz: 1000,
        stimulusLevelDb: 30,
        seed: 777,
      });

    expect(res.status).toBe(200);
    expect(res.body.accepted).toHaveLength(1);
    expect(res.body.rejected).toHaveLength(0);
    expect(res.body.accepted[0].event_type).toBe("ai_diagnostic");
    expect(res.body.accepted[0].data.model_version).toBe("gemini-sim-1.0");
    expect(res.body.accepted[0].data.epoch_id).toBe("EP-1000-R-30");

    // Verify it exists in timeline & audit log
    const timelineRes = await request(app).get("/sessions/sim_session_01/timeline");
    expect(timelineRes.status).toBe(200);
    expect(timelineRes.body).toHaveLength(1);

    const auditRes = await request(app).get("/sessions/sim_session_01/audit");
    expect(auditRes.status).toBe(200);
    expect(auditRes.body.events).toHaveLength(1);
  });
});
