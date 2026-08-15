import { describe, expect, it } from "vitest";
import { generateAuditLog } from "../audit.js";
import { detectAndResolve } from "../conflicts.js";
import { normalizeEvent } from "../normalize.js";
import { buildTimeline } from "../timeline.js";
import { NormalizedEvent } from "../../types/event.js";

describe("Audit Log Generation", () => {
  it("populates the canonical AuditLog shape with events, resolved conflicts, and a human-readable final decision", () => {
    const rawStimulus = {
      session_id: "sess_audit_1",
      test_type: "PureTone",
      timestamp: "2026-08-15T10:00:00.000Z",
      event_type: "audio_stimulus",
      data: { frequency_hz: 1000, ear: "RIGHT", level_db: 20 },
      source: "AUDIOMETER_01",
    };
    const rawDiagnosticWinner = {
      session_id: "sess_audit_1",
      test_type: "PureTone",
      timestamp: "2026-08-15T10:00:02.000Z",
      event_type: "ai_diagnostic",
      data: {
        epoch_id: "EP-1000-R-20",
        classification: "THRESHOLD_MATCH",
        confidence: 0.96,
        model_version: "2.1.0",
      },
      source: "AI_PRIMARY",
    };
    const rawDiagnosticLoser = {
      session_id: "sess_audit_1",
      test_type: "PureTone",
      timestamp: "2026-08-15T10:00:02.000Z",
      event_type: "ai_diagnostic",
      data: {
        epoch_id: "EP-1000-R-20",
        classification: "INCONCLUSIVE",
        confidence: 0.70,
        model_version: "2.0.0",
      },
      source: "AI_FALLBACK",
    };

    const eStim = normalizeEvent(rawStimulus, 100) as NormalizedEvent;
    const eDiagWin = normalizeEvent(rawDiagnosticWinner, 200) as NormalizedEvent;
    const eDiagLose = normalizeEvent(rawDiagnosticLoser, 210) as NormalizedEvent;

    const events = [eStim, eDiagWin, eDiagLose];
    const { conflicts } = detectAndResolve(events);
    const timeline = buildTimeline(events, conflicts);

    const currentTimeMs = 1786790000000;
    const auditLog = generateAuditLog("sess_audit_1", timeline, conflicts, currentTimeMs);

    // Required PRD fields verification
    expect(auditLog.session_id).toBe("sess_audit_1");
    expect(auditLog.events).toHaveLength(3);
    expect(auditLog.resolved_conflicts).toHaveLength(1);
    expect(auditLog.audit_timestamp).toBe(new Date(currentTimeMs).toISOString());
    expect(auditLog.final_decision).toContain("PureTone");
    expect(auditLog.final_decision).toContain("THRESHOLD_MATCH");
    expect(auditLog.final_decision).toContain("96.0%");

    // Explainability metadata
    expect(auditLog.explainability_extensions).toBeDefined();
    expect(auditLog.explainability_extensions?.total_conflicts_detected).toBe(1);
    expect(auditLog.explainability_extensions?.summary_of_resolutions[0].rule_applied).toBe("RULE-CAID-001");
  });

  it("produces byte-identical audit logs when called twice with identical input", () => {
    const rawStimulus = {
      session_id: "sess_replay_safe",
      test_type: "OAE",
      timestamp: "2026-08-15T10:00:00.000Z",
      event_type: "audio_stimulus",
      data: { frequency_hz: 4000, ear: "LEFT" },
      source: "OAE_PROBE_01",
    };
    const eStim = normalizeEvent(rawStimulus, 100) as NormalizedEvent;
    const timeline = buildTimeline([eStim], []);
    const fixedTime = 1786791234567;

    const log1 = generateAuditLog("sess_replay_safe", timeline, [], fixedTime);
    const log2 = generateAuditLog("sess_replay_safe", timeline, [], fixedTime);

    expect(JSON.stringify(log1)).toBe(JSON.stringify(log2));
    expect(log1).toEqual(log2);
  });
});
