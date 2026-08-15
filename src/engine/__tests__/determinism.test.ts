import { describe, expect, it } from "vitest";
import { processEvents } from "../pipeline.js";
import { createEventStore } from "../store.js";

describe("Pipeline Total Determinism", () => {
  it("produces identical timeline and conflict resolution results regardless of event ingestion array ordering", () => {
    const rawEvents = [
      {
        session_id: "sess_det_1",
        test_type: "PureTone",
        timestamp: "2026-08-15T10:00:00.000Z",
        event_type: "audio_stimulus",
        data: { frequency_hz: 1000, ear: "RIGHT" },
        source: "DEVICE_ALPHA",
      },
      {
        session_id: "sess_det_1",
        test_type: "PureTone",
        timestamp: "2026-08-15T10:00:01.000Z",
        event_type: "patient_response",
        data: { response_detected: true },
        source: "DEVICE_ALPHA",
      },
      {
        session_id: "sess_det_1",
        test_type: "PureTone",
        timestamp: "2026-08-15T10:00:02.000Z",
        event_type: "ai_diagnostic",
        data: {
          epoch_id: "EP-1000-R",
          classification: "NORMAL",
          confidence: 0.95,
          model_version: "2.1.0",
        },
        source: "AI_PRIMARY",
      },
      {
        session_id: "sess_det_1",
        test_type: "PureTone",
        timestamp: "2026-08-15T10:00:02.000Z",
        event_type: "ai_diagnostic",
        data: {
          epoch_id: "EP-1000-R",
          classification: "ELEVATED_THRESHOLD",
          confidence: 0.80,
          model_version: "2.0.0",
        },
        source: "AI_FALLBACK",
      },
    ];

    // Baseline: Ingest in standard order
    const store1 = createEventStore();
    const baselineResult = processEvents(rawEvents, store1, 1000);

    // Permutation 1: Reversed array
    const store2 = createEventStore();
    const reversedResult = processEvents([...rawEvents].reverse(), store2, 1000);

    // Permutation 2: Shuffled array order
    const shuffled = [
      rawEvents[2],
      rawEvents[0],
      rawEvents[3],
      rawEvents[1],
    ];
    const store3 = createEventStore();
    const shuffledResult = processEvents(shuffled, store3, 1000);

    // Assert that the final resolved timeline and conflicts are identical across all permutations
    expect(reversedResult.timeline).toEqual(baselineResult.timeline);
    expect(shuffledResult.timeline).toEqual(baselineResult.timeline);

    expect(reversedResult.conflicts).toEqual(baselineResult.conflicts);
    expect(shuffledResult.conflicts).toEqual(baselineResult.conflicts);
  });
});
