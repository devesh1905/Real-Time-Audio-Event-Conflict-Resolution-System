import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../../app.js";
import { createEventStore } from "../../engine/store.js";

describe("HTTP API Endpoints", () => {
  it("POST /events accepts valid events, and GET /timeline & GET /audit return valid shapes matching Phase 0 contracts", async () => {
    const store = createEventStore();
    const app = createApp(store);

    const rawBatch = [
      {
        session_id: "api_session_1",
        test_type: "PureTone",
        timestamp: "2026-08-15T10:00:00.000Z",
        event_type: "audio_stimulus",
        data: { frequency_hz: 1000, ear: "RIGHT" },
        source: "CLINICAL_TABLET_1",
      },
      {
        session_id: "api_session_1",
        test_type: "PureTone",
        timestamp: "2026-08-15T10:00:01.000Z",
        event_type: "patient_response",
        data: { button_pressed: true },
        source: "PATIENT_HANDSWITCH",
      },
      {
        session_id: "api_session_1",
        test_type: "PureTone",
        timestamp: "2026-08-15T10:00:02.000Z",
        event_type: "ai_diagnostic",
        data: {
          epoch_id: "EP-1000-R",
          classification: "NORMAL",
          confidence: 0.97,
          model_version: "2.1.0",
        },
        source: "AI_INFERENCE_ENGINE",
      },
    ];

    // 1. POST /events
    const postRes = await request(app)
      .post("/events")
      .send(rawBatch)
      .expect(200);

    expect(postRes.body.accepted).toBeDefined();
    expect(postRes.body.accepted).toHaveLength(3);
    expect(postRes.body.rejected).toHaveLength(0);

    // 2. GET /sessions/:sessionId/timeline
    const timelineRes = await request(app)
      .get("/sessions/api_session_1/timeline")
      .expect(200);

    expect(Array.isArray(timelineRes.body)).toBe(true);
    expect(timelineRes.body).toHaveLength(3);
    expect(timelineRes.body[0].event.session_id).toBe("api_session_1");
    expect(timelineRes.body[0].effectiveStatus).toBe("applied");
    expect(timelineRes.body[0].stateTransition).toBeDefined();

    // 3. GET /sessions/:sessionId/audit
    const auditRes = await request(app)
      .get("/sessions/api_session_1/audit")
      .expect(200);

    expect(auditRes.body.session_id).toBe("api_session_1");
    expect(auditRes.body.events).toHaveLength(3);
    expect(auditRes.body.resolved_conflicts).toBeDefined();
    expect(auditRes.body.final_decision).toContain("PureTone");
    expect(auditRes.body.final_decision).toContain("NORMAL");
    expect(auditRes.body.audit_timestamp).toBeDefined();

    // 4. GET /sessions
    const sessionsRes = await request(app)
      .get("/sessions")
      .expect(200);

    expect(sessionsRes.body).toHaveLength(1);
    expect(sessionsRes.body[0].sessionId).toBe("api_session_1");
    expect(sessionsRes.body[0].eventCount).toBe(3);
  });

  it("guarantees idempotency via API: re-POSTing identical events does not duplicate events in audit log", async () => {
    const store = createEventStore();
    const app = createApp(store);

    const event = {
      session_id: "api_session_idem",
      test_type: "PureTone",
      timestamp: "2026-08-15T10:00:00.000Z",
      event_type: "audio_stimulus",
      data: { frequency_hz: 500 },
      source: "AUDIOMETER_MAIN",
    };

    // First POST
    await request(app).post("/events").send(event).expect(200);

    // Second POST with identical payload
    await request(app).post("/events").send(event).expect(200);

    // Audit log should only contain 1 event
    const auditRes = await request(app)
      .get("/sessions/api_session_idem/audit")
      .expect(200);

    expect(auditRes.body.events).toHaveLength(1);
  });

  it("handles malformed JSON body with HTTP 400 instead of crashing (500)", async () => {
    const store = createEventStore();
    const app = createApp(store);

    const res = await request(app)
      .post("/events")
      .set("Content-Type", "application/json")
      .send("{ invalid json text ")
      .expect(400);

    expect(res.body.error).toContain("Malformed JSON payload");
  });

  it("returns HTTP 404 when querying timeline or audit for an unknown session_id", async () => {
    const store = createEventStore();
    const app = createApp(store);

    await request(app)
      .get("/sessions/non_existent_session/timeline")
      .expect(404);

    await request(app)
      .get("/sessions/non_existent_session/audit")
      .expect(404);
  });

  it("POST /sessions/:sessionId/replay returns identical=true and null diff across shuffled and duplicated runs", async () => {
    const store = createEventStore();
    const app = createApp(store);

    const fixture = [
      {
        session_id: "sess_replay_api",
        test_type: "PureTone",
        timestamp: "2026-08-15T10:00:00.000Z",
        event_type: "audio_stimulus",
        data: { frequency_hz: 1000, ear: "LEFT" },
        source: "AUDIOMETER_1",
      },
      {
        session_id: "sess_replay_api",
        test_type: "PureTone",
        timestamp: "2026-08-15T10:00:01.000Z",
        event_type: "patient_response",
        data: { response_detected: true },
        source: "AUDIOMETER_1",
      },
      {
        session_id: "sess_replay_api",
        test_type: "PureTone",
        timestamp: "2026-08-15T10:00:02.000Z",
        event_type: "ai_diagnostic",
        data: {
          epoch_id: "EP-1000-L",
          classification: "NORMAL",
          confidence: 0.95,
          model_version: "2.1.0",
        },
        source: "AI_PRIMARY",
      },
      {
        session_id: "sess_replay_api",
        test_type: "PureTone",
        timestamp: "2026-08-15T10:00:02.000Z",
        event_type: "ai_diagnostic",
        data: {
          epoch_id: "EP-1000-L",
          classification: "MILD_LOSS",
          confidence: 0.70,
          model_version: "2.0.0",
        },
        source: "AI_FALLBACK",
      },
    ];

    const replayRes = await request(app)
      .post("/sessions/sess_replay_api/replay")
      .send({ events: fixture })
      .expect(200);

    expect(replayRes.body.identical).toBe(true);
    expect(replayRes.body.diff).toBeNull();
    expect(replayRes.body.firstRun.session_id).toBe("sess_replay_api");
    expect(replayRes.body.secondRunShuffledWithDuplicates.events.length).toBe(
      replayRes.body.firstRun.events.length
    );
  });
});
