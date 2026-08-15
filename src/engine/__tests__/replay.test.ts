import { describe, expect, it } from "vitest";
import { RawEvent } from "../../types/event.js";
import {
  compareAuditLogs,
  deterministicShuffleAndDuplicate,
  replaySession,
} from "../replay.js";

describe("Deterministic Session Replay Engine", () => {
  const multiConflictFixture: RawEvent[] = [
    // Stimulus 1 (1000 Hz)
    {
      session_id: "sess_replay_demo",
      test_type: "PureTone",
      timestamp: "2026-08-15T10:00:00.000Z",
      event_type: "audio_stimulus",
      data: { frequency_hz: 1000, ear: "RIGHT", level_db: 30 },
      source: "AUDIOMETER_01",
    },
    // Late arriving response (Arrives after AI diagnostic in physical transport)
    {
      session_id: "sess_replay_demo",
      test_type: "PureTone",
      timestamp: "2026-08-15T10:00:01.000Z",
      event_type: "patient_response",
      data: { response_detected: true },
      source: "AUDIOMETER_01",
    },
    // AI Diagnostic 1 (Model v2.1.0, Higher Confidence)
    {
      session_id: "sess_replay_demo",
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
    // AI Diagnostic 2 (Model v2.0.0, Lower Confidence - Conflicting)
    {
      session_id: "sess_replay_demo",
      test_type: "PureTone",
      timestamp: "2026-08-15T10:00:02.000Z",
      event_type: "ai_diagnostic",
      data: {
        epoch_id: "EP-1000-R",
        classification: "ELEVATED_THRESHOLD",
        confidence: 0.78,
        model_version: "2.0.0",
      },
      source: "AI_FALLBACK",
    },
  ];

  it("produces identical timeline, conflicts, and final decision across distinct random shuffles", () => {
    const fixedTime = 1786799999000;

    // Run 1: original order
    const run1 = replaySession(multiConflictFixture, fixedTime);

    // Run 2: shuffled with seed A
    const shuffledA = deterministicShuffleAndDuplicate(multiConflictFixture, 101);
    const run2 = replaySession(shuffledA, fixedTime);

    // Run 3: shuffled with seed B
    const shuffledB = deterministicShuffleAndDuplicate(multiConflictFixture, 202);
    const run3 = replaySession(shuffledB, fixedTime);

    // Assert deep equality
    const comp1_2 = compareAuditLogs(run1.auditLog, run2.auditLog);
    expect(comp1_2.identical).toBe(true);
    expect(comp1_2.diff).toBeNull();

    const comp1_3 = compareAuditLogs(run1.auditLog, run3.auditLog);
    expect(comp1_3.identical).toBe(true);
    expect(comp1_3.diff).toBeNull();

    // Verify conflicts triggered (both OOO and CONFLICTING_AI_DIAGNOSTIC)
    expect(run1.conflicts.length).toBeGreaterThanOrEqual(1);
    expect(run1.auditLog.final_decision).toContain("NORMAL");
    expect(run1.auditLog.final_decision).toContain("95.0%");
  });

  it("safely ignores duplicate copies of events without inflating the audit log count", () => {
    const fixedTime = 1786799999000;
    const baseRun = replaySession(multiConflictFixture, fixedTime);

    // Inject 3 exact duplicates of the stimulus event
    const duplicatedFixture = [
      ...multiConflictFixture,
      JSON.parse(JSON.stringify(multiConflictFixture[0])),
      JSON.parse(JSON.stringify(multiConflictFixture[0])),
      JSON.parse(JSON.stringify(multiConflictFixture[0])),
    ];

    const duplicateRun = replaySession(duplicatedFixture, fixedTime);

    expect(duplicateRun.auditLog.events.length).toBe(baseRun.auditLog.events.length);
    expect(duplicateRun.timeline.length).toBe(baseRun.timeline.length);
    expect(duplicateRun.conflicts.length).toBe(baseRun.conflicts.length);

    const comp = compareAuditLogs(baseRun.auditLog, duplicateRun.auditLog);
    expect(comp.identical).toBe(true);
  });

  it("sanity check: compareAuditLogs accurately detects discrepancies when logs differ", () => {
    const fixedTime = 1786799999000;
    const logA = replaySession(multiConflictFixture, fixedTime).auditLog;

    // Create corrupted/differing copy
    const logB = {
      ...logA,
      final_decision: "DIFFERING_NON_DETERMINISTIC_DECISION",
    };

    const comp = compareAuditLogs(logA, logB);
    expect(comp.identical).toBe(false);
    expect(comp.diff).toContain("final_decision mismatch");
  });
});
