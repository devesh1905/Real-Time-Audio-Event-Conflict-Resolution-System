import { describe, expect, it } from "vitest";
import { processEvents } from "../pipeline.js";
import { createEventStore } from "../store.js";

describe("Pipeline Idempotency", () => {
  it("produces identical output and no duplicate events or conflicts when re-processing the same fixture batch", () => {
    const store = createEventStore();

    const fixtureBatch = [
      {
        session_id: "sess_idem_1",
        test_type: "PureTone",
        timestamp: "2026-08-15T10:00:00.000Z",
        event_type: "audio_stimulus",
        data: { frequency_hz: 1000, ear: "LEFT", level_db: 40 },
        source: "CLINIC_DEVICE_01",
      },
      {
        session_id: "sess_idem_1",
        test_type: "PureTone",
        timestamp: "2026-08-15T10:00:01.500Z",
        event_type: "patient_response",
        data: { response_detected: true },
        source: "CLINIC_DEVICE_01",
      },
      {
        session_id: "sess_idem_1",
        test_type: "PureTone",
        timestamp: "2026-08-15T10:00:02.000Z",
        event_type: "ai_diagnostic",
        data: {
          epoch_id: "EP-1000-L",
          classification: "NORMAL",
          confidence: 0.96,
          model_version: "2.1.0",
        },
        source: "AI_WORKER_1",
      },
    ];

    // First ingestion run
    const result1 = processEvents(fixtureBatch, store, 1000);

    expect(result1.rejected).toHaveLength(0);
    expect(result1.timeline).toHaveLength(3);
    expect(result1.conflicts).toHaveLength(0);

    // Second ingestion run with identical payloads on the same store
    const result2 = processEvents(fixtureBatch, store, 1000);

    // Deep equality verification
    expect(result2).toEqual(result1);
    expect(result2.timeline).toHaveLength(3);
    expect(result2.conflicts).toHaveLength(0);
    expect(result2.rejected).toHaveLength(0);
  });
});
