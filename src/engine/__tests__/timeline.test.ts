import { describe, expect, it } from "vitest";
import { detectAndResolve } from "../conflicts.js";
import { normalizeEvent } from "../normalize.js";
import { buildTimeline } from "../timeline.js";
import { NormalizedEvent } from "../../types/event.js";

describe("Timeline Reconstruction & State Machine", () => {
  it("transitions through the standard clinical state machine: UNINITIALIZED -> STIMULUS_SENT -> RESPONSE_RECORDED -> AI_ANALYSIS_COMPLETE", () => {
    const rawStimulus = {
      session_id: "sess_standard",
      test_type: "PureTone",
      timestamp: "2026-08-15T10:00:00.000Z",
      event_type: "audio_stimulus",
      data: { frequency_hz: 1000, ear: "LEFT", level_db: 40 },
      source: "AUDIOMETER_01",
    };
    const rawResponse = {
      session_id: "sess_standard",
      test_type: "PureTone",
      timestamp: "2026-08-15T10:00:01.500Z",
      event_type: "patient_response",
      data: { response_detected: true, response_latency_ms: 320 },
      source: "AUDIOMETER_01",
    };
    const rawDiagnostic = {
      session_id: "sess_standard",
      test_type: "PureTone",
      timestamp: "2026-08-15T10:00:02.000Z",
      event_type: "ai_diagnostic",
      data: {
        epoch_id: "EP-1000-L-40",
        classification: "RESPONSE_CONFIRMED",
        confidence: 0.98,
        model_version: "2.1.0",
      },
      source: "AI_INFERENCE_PRIMARY",
    };

    const eStim = normalizeEvent(rawStimulus, 100) as NormalizedEvent;
    const eResp = normalizeEvent(rawResponse, 200) as NormalizedEvent;
    const eDiag = normalizeEvent(rawDiagnostic, 300) as NormalizedEvent;

    const { conflicts } = detectAndResolve([eStim, eResp, eDiag]);
    const timeline = buildTimeline([eStim, eResp, eDiag], conflicts);

    expect(timeline).toHaveLength(3);

    // Entry 1: Stimulus
    expect(timeline[0].effectiveStatus).toBe("applied");
    expect(timeline[0].stateTransition).toBeDefined();
    expect(timeline[0].stateTransition?.fromState).toBe("UNINITIALIZED");
    expect(timeline[0].stateTransition?.toState).toBe("STIMULUS_SENT");
    expect(timeline[0].stateTransition?.anomaly).toBeUndefined();

    // Entry 2: Response
    expect(timeline[1].effectiveStatus).toBe("applied");
    expect(timeline[1].stateTransition?.fromState).toBe("STIMULUS_SENT");
    expect(timeline[1].stateTransition?.toState).toBe("RESPONSE_RECORDED");
    expect(timeline[1].stateTransition?.anomaly).toBeUndefined();

    // Entry 3: Diagnostic
    expect(timeline[2].effectiveStatus).toBe("applied");
    expect(timeline[2].stateTransition?.fromState).toBe("RESPONSE_RECORDED");
    expect(timeline[2].stateTransition?.toState).toBe("AI_ANALYSIS_COMPLETE");
    expect(timeline[2].stateTransition?.anomaly).toBeUndefined();
  });

  it("records out-of-sequence events as anomalies on the timeline without dropping them", () => {
    // Patient response received with no prior audio stimulus
    const rawUnprovokedResponse = {
      session_id: "sess_anomaly",
      test_type: "PureTone",
      timestamp: "2026-08-15T10:00:00.000Z",
      event_type: "patient_response",
      data: { button_pressed: true },
      source: "PATIENT_BUTTON",
    };
    const eResp = normalizeEvent(rawUnprovokedResponse, 100) as NormalizedEvent;

    const timeline = buildTimeline([eResp], []);

    expect(timeline).toHaveLength(1);
    expect(timeline[0].effectiveStatus).toBe("applied");
    expect(timeline[0].anomaly).toBeDefined();
    expect(timeline[0].anomaly).toContain("without preceding stimulus");
    expect(timeline[0].stateTransition?.anomaly).toContain("without preceding stimulus");
    expect(timeline[0].stateTransition?.toState).toBe("RESPONSE_RECORDED");
  });

  it("marks superseded (losing) events with 'superseded' status and links conflictId", () => {
    const rawD1 = {
      session_id: "sess_superseded",
      test_type: "PureTone",
      timestamp: "2026-08-15T10:00:05.000Z",
      event_type: "ai_diagnostic",
      data: {
        epoch_id: "EP-500-R",
        classification: "NORMAL",
        confidence: 0.95,
        model_version: "2.1.0",
      },
      source: "AI_PRIMARY",
    };
    const rawD2 = {
      session_id: "sess_superseded",
      test_type: "PureTone",
      timestamp: "2026-08-15T10:00:05.000Z",
      event_type: "ai_diagnostic",
      data: {
        epoch_id: "EP-500-R",
        classification: "MILD_LOSS",
        confidence: 0.75,
        model_version: "2.0.0",
      },
      source: "AI_SECONDARY",
    };

    const d1 = normalizeEvent(rawD1, 100) as NormalizedEvent;
    const d2 = normalizeEvent(rawD2, 110) as NormalizedEvent;

    const { conflicts } = detectAndResolve([d1, d2]);
    const timeline = buildTimeline([d1, d2], conflicts);

    expect(timeline).toHaveLength(2);
    expect(conflicts).toHaveLength(1);

    const winnerEntry = timeline.find((t) => t.event.eventId === d1.eventId);
    const loserEntry = timeline.find((t) => t.event.eventId === d2.eventId);

    expect(winnerEntry).toBeDefined();
    expect(winnerEntry?.effectiveStatus).toBe("applied");
    expect(winnerEntry?.conflictId).toBe(conflicts[0].conflictId);
    expect(winnerEntry?.stateTransition).toBeDefined();

    expect(loserEntry).toBeDefined();
    expect(loserEntry?.effectiveStatus).toBe("superseded");
    expect(loserEntry?.conflictId).toBe(conflicts[0].conflictId);
    expect(loserEntry?.stateTransition).toBeUndefined(); // Superseded events do not advance state
  });
});
