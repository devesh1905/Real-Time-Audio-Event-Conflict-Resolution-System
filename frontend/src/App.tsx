import { useEffect, useState } from "react";
import type {
  AuditLog,
  Conflict,
  ReplayResponse,
  SessionSummary,
  TimelineEntry,
} from "./types";

// Complete manifest of all 6 standard benchmark fixtures in numeric order
const DEMO_FIXTURES: Record<string, { label: string; file: string; events: any[] }> = {
  "1": {
    label: "1. Out-of-Order Watermark",
    file: "01-out-of-order.json",
    events: [
      {
        session_id: "sess_ooo_01",
        test_type: "PureTone",
        timestamp: "2026-08-15T10:00:02.000Z",
        event_type: "patient_response",
        data: { response_detected: true, latency_ms: 350 },
        source: "AUDIOMETER_01",
      },
      {
        session_id: "sess_ooo_01",
        test_type: "PureTone",
        timestamp: "2026-08-15T10:00:00.000Z",
        event_type: "audio_stimulus",
        data: { frequency_hz: 1000, ear: "RIGHT", level_db: 30 },
        source: "AUDIOMETER_01",
      },
    ],
  },
  "2": {
    label: "2. Overlapping Booth Sessions",
    file: "02-overlapping-sessions.json",
    events: [
      {
        session_id: "session_alpha",
        test_type: "PureTone",
        timestamp: "2026-08-15T10:00:00.000Z",
        event_type: "audio_stimulus",
        data: { frequency_hz: 1000, ear: "LEFT", level_db: 40 },
        source: "CLINICAL_BOOTH_01",
      },
      {
        session_id: "session_beta",
        test_type: "PureTone",
        timestamp: "2026-08-15T10:00:02.000Z",
        event_type: "audio_stimulus",
        data: { frequency_hz: 1000, ear: "LEFT", level_db: 40 },
        source: "CLINICAL_BOOTH_01",
      },
    ],
  },
  "3": {
    label: "3. Conflicting AI Diagnostics",
    file: "03-conflicting-ai-diagnostics.json",
    events: [
      {
        session_id: "sess_ai_conflict",
        test_type: "PureTone",
        timestamp: "2026-08-15T10:00:00.000Z",
        event_type: "audio_stimulus",
        data: { frequency_hz: 2000, ear: "RIGHT", level_db: 35 },
        source: "AUDIOMETER_01",
      },
      {
        session_id: "sess_ai_conflict",
        test_type: "PureTone",
        timestamp: "2026-08-15T10:00:01.000Z",
        event_type: "patient_response",
        data: { response_detected: true },
        source: "AUDIOMETER_01",
      },
      {
        session_id: "sess_ai_conflict",
        test_type: "PureTone",
        timestamp: "2026-08-15T10:00:02.000Z",
        event_type: "ai_diagnostic",
        data: {
          epoch_id: "EP-2000-R-35",
          ear: "RIGHT",
          frequency_hz: 2000,
          stimulus_level_db: 35,
          classification: "NORMAL_RESPONSE",
          confidence: 0.94,
          model_version: "2.1.0",
        },
        source: "AI_PRIMARY_ENGINE",
      },
      {
        session_id: "sess_ai_conflict",
        test_type: "PureTone",
        timestamp: "2026-08-15T10:00:02.000Z",
        event_type: "ai_diagnostic",
        data: {
          epoch_id: "EP-2000-R-35",
          ear: "RIGHT",
          frequency_hz: 2000,
          stimulus_level_db: 35,
          classification: "ELEVATED_THRESHOLD_SUSPECTED",
          confidence: 0.72,
          model_version: "2.0.0",
        },
        source: "AI_FALLBACK_ENGINE",
      },
    ],
  },
  "4": {
    label: "4. Duplicates & Replay",
    file: "04-duplicates-and-replay.json",
    events: [
      {
        session_id: "sess_dup_04",
        test_type: "SpeechInNoise",
        timestamp: "2026-08-15T10:00:00.000Z",
        event_type: "audio_stimulus",
        data: { snr_db: 5, list_id: "LIST_A" },
        source: "SPEECH_STATION_01",
      },
      {
        session_id: "sess_dup_04",
        test_type: "SpeechInNoise",
        timestamp: "2026-08-15T10:00:00.000Z",
        event_type: "audio_stimulus",
        data: { snr_db: 5, list_id: "LIST_A" },
        source: "SPEECH_STATION_01",
      },
      {
        session_id: "sess_dup_04",
        test_type: "SpeechInNoise",
        timestamp: "2026-08-15T10:00:02.000Z",
        event_type: "patient_response",
        data: { words_correct: 4, words_total: 5 },
        source: "SPEECH_STATION_01",
      },
      {
        session_id: "sess_dup_04",
        test_type: "SpeechInNoise",
        timestamp: "2026-08-15T10:00:00.000Z",
        event_type: "audio_stimulus",
        data: { snr_db: 5, list_id: "LIST_A" },
        source: "SPEECH_STATION_01",
      },
      {
        session_id: "sess_dup_04",
        test_type: "SpeechInNoise",
        timestamp: "2026-08-15T10:00:03.000Z",
        event_type: "ai_diagnostic",
        data: {
          epoch_id: "SP-SNR-5",
          classification: "NORMAL_SPEECH_RECOGNITION",
          confidence: 0.98,
          model_version: "2.1.0",
        },
        source: "AI_SPEECH_PRIMARY",
      },
      {
        session_id: "sess_dup_04",
        test_type: "SpeechInNoise",
        timestamp: "2026-08-15T10:00:02.000Z",
        event_type: "patient_response",
        data: { words_correct: 4, words_total: 5 },
        source: "SPEECH_STATION_01",
      },
    ],
  },
  "5": {
    label: "5. Malformed & Missing Fields",
    file: "05-malformed-and-missing-fields.json",
    events: [
      {
        session_id: "sess_malformed_05",
        test_type: "OAE",
        timestamp: "2026-08-15T10:00:00.000Z",
        event_type: "audio_stimulus",
        data: { click_rate_hz: 50, ear: "LEFT" },
        source: "OAE_PROBE_01",
      },
      {
        session_id: "sess_malformed_05",
        test_type: "OAE",
        event_type: "patient_response",
        data: { artifact_rejection: false },
        source: "OAE_PROBE_01",
      },
      {
        test_type: "OAE",
        timestamp: "2026-08-15T10:00:01.000Z",
        event_type: "patient_response",
        data: { response_detected: true },
        source: "OAE_PROBE_01",
      },
      {
        session_id: "sess_malformed_05",
        test_type: "INVALID_TEST_TYPE_XYZ",
        timestamp: "2026-08-15T10:00:02.000Z",
        event_type: "ai_diagnostic",
        data: { emission_detected: true },
        source: "OAE_AI_ENGINE",
      },
      {
        session_id: "sess_malformed_05",
        test_type: "OAE",
        timestamp: "2026-08-15T10:00:03.000Z",
        event_type: "ai_diagnostic",
        data: {
          epoch_id: "OAE-4000-L",
          classification: "OAE_PASS",
          confidence: 0.99,
          model_version: "2.1.0",
        },
        source: "OAE_AI_ENGINE",
      },
    ],
  },
  "6": {
    label: "6. Combined Multi-Conflict (Demo)",
    file: "06-combined-edge-case.json",
    events: [
      {
        session_id: "session_main",
        test_type: "PureTone",
        timestamp: "2026-08-15T10:00:00.000Z",
        event_type: "audio_stimulus",
        data: { frequency_hz: 1000, ear: "RIGHT", level_db: 30 },
        source: "CLINIC_BOOTH_01",
      },
      {
        session_id: "session_main",
        test_type: "PureTone",
        timestamp: "2026-08-15T10:00:03.000Z",
        event_type: "ai_diagnostic",
        data: {
          epoch_id: "EP-1000-R-30",
          ear: "RIGHT",
          frequency_hz: 1000,
          classification: "NORMAL_HEARING",
          confidence: 0.97,
          model_version: "2.1.0",
        },
        source: "AI_PRIMARY_ENGINE",
      },
      {
        session_id: "session_main",
        test_type: "PureTone",
        timestamp: "2026-08-15T10:00:03.000Z",
        event_type: "ai_diagnostic",
        data: {
          epoch_id: "EP-1000-R-30",
          ear: "RIGHT",
          frequency_hz: 1000,
          classification: "MILD_CONDUCTIVE_LOSS",
          confidence: 0.68,
          model_version: "2.0.0",
        },
        source: "AI_FALLBACK_ENGINE",
      },
      {
        session_id: "session_main",
        test_type: "PureTone",
        timestamp: "2026-08-15T10:00:01.500Z",
        event_type: "patient_response",
        data: { response_detected: true, latency_ms: 290 },
        source: "CLINIC_BOOTH_01",
      },
      {
        session_id: "session_concurrent",
        test_type: "PureTone",
        timestamp: "2026-08-15T10:00:02.000Z",
        event_type: "audio_stimulus",
        data: { frequency_hz: 1000, ear: "RIGHT", level_db: 30 },
        source: "CLINIC_BOOTH_01",
      },
    ],
  },
};

export default function App() {
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [activeFixtureKey, setActiveFixtureKey] = useState<string | null>(null);
  const [timeline, setTimeline] = useState<TimelineEntry[]>([]);
  const [auditLog, setAuditLog] = useState<AuditLog | null>(null);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [replayBanner, setReplayBanner] = useState<ReplayResponse | null>(null);
  const [isReplaying, setIsReplaying] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Fetch known sessions
  const fetchSessions = async () => {
    try {
      setIsLoading(true);
      const res = await fetch("/sessions");
      if (res.ok) {
        const data = await res.json();
        setSessions(data);
      }
    } catch (err) {
      console.error("Failed to fetch sessions:", err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchSessions();
  }, []);

  // Fetch session details (Timeline + Audit Log)
  const openSession = async (sessionId: string) => {
    setSelectedSessionId(sessionId);
    setSelectedEventId(null);
    setReplayBanner(null);
    try {
      setIsLoading(true);
      const [tRes, aRes] = await Promise.all([
        fetch(`/sessions/${sessionId}/timeline`),
        fetch(`/sessions/${sessionId}/audit`),
      ]);

      if (tRes.ok && aRes.ok) {
        const tData = await tRes.json();
        const aData = await aRes.json();
        setTimeline(tData);
        setAuditLog(aData);
        if (tData.length > 0) {
          setSelectedEventId(tData[0].event.eventId);
        }
      }
    } catch (err) {
      console.error("Failed to load session:", err);
    } finally {
      setIsLoading(false);
    }
  };

  // Ingest a benchmark fixture & mark active
  const loadFixture = async (key: string) => {
    const fixture = DEMO_FIXTURES[key];
    if (!fixture) return;

    setActiveFixtureKey(key);
    try {
      setIsLoading(true);
      const res = await fetch("/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fixture.events),
      });

      if (res.ok) {
        setStatusMessage(`Ingested fixture '${fixture.label}' successfully`);
        await fetchSessions();
        const targetSessionId = fixture.events[0]?.session_id;
        if (targetSessionId) {
          openSession(targetSessionId);
        }
      }
    } catch (err) {
      console.error("Failed to ingest fixture:", err);
    } finally {
      setIsLoading(false);
    }
  };

  // Replay session for determinism proof
  const handleReplay = async () => {
    if (!selectedSessionId || !auditLog) return;
    try {
      setIsReplaying(true);
      const rawEvents = auditLog.events;
      const res = await fetch(`/sessions/${selectedSessionId}/replay`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ events: rawEvents }),
      });

      if (res.ok) {
        const data: ReplayResponse = await res.json();
        setReplayBanner(data);
      }
    } catch (err) {
      console.error("Replay failed:", err);
    } finally {
      setIsReplaying(false);
    }
  };

  // Phase 7: Simulate New Gemini AI Diagnostic event
  const [isSimulating, setIsSimulating] = useState<boolean>(false);
  const handleSimulateDiagnostic = async () => {
    if (!selectedSessionId || timeline.length === 0) return;
    try {
      setIsSimulating(true);
      // Derive context from timeline: prefer existing AI diagnostic epoch or stimulus
      const aiEvent = timeline.find((e) => e.event.event_type === "ai_diagnostic");
      const stimEvent = timeline.find((e) => e.event.event_type === "audio_stimulus");
      const sampleEvent = aiEvent || stimEvent || timeline[0];
      const data = sampleEvent ? sampleEvent.event.data : {};

      const epochId =
        data.epoch_id ||
        (data.frequency_hz && data.ear
          ? `EP-${data.frequency_hz}-${String(data.ear)[0]}-${
              data.level_db ?? 30
            }`
          : undefined);

      const res = await fetch(
        `/sessions/${selectedSessionId}/simulate-diagnostic`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            testType: sampleEvent.event.test_type,
            epochId,
            ear: data.ear,
            frequencyHz: data.frequency_hz,
            stimulusLevelDb: data.level_db,
            source: "GEMINI_AI_SIMULATOR",
            seed: Date.now(),
          }),
        }
      );

      if (res.ok) {
        setStatusMessage("Simulated Gemini AI diagnostic received and processed.");
        await fetchSessions();
        await openSession(selectedSessionId);
      } else {
        const errJson = await res.json();
        console.error("Simulation failed response:", errJson);
        setStatusMessage(
          "Failed to ingest simulated diagnostic: " +
            (errJson.error || "Unknown error")
        );
      }
    } catch (err) {
      console.error("Simulation failed:", err);
      setStatusMessage("Simulation request error");
    } finally {
      setIsSimulating(false);
    }
  };

  // Find selected entry and associated conflict
  const selectedEntry = timeline.find((e) => e.event.eventId === selectedEventId);
  const selectedConflict: Conflict | undefined = auditLog?.resolved_conflicts.find(
    (c) =>
      c.conflictId === selectedEntry?.conflictId ||
      c.involvedEventIds.includes(selectedEntry?.event.eventId || "")
  );

  // Helper to find inline conflict comparison for timeline card
  const renderInlineComparisonTag = (entry: TimelineEntry) => {
    const conflict = auditLog?.resolved_conflicts.find(
      (c) =>
        c.conflictId === entry.conflictId ||
        c.involvedEventIds.includes(entry.event.eventId)
    );

    if (!conflict) return null;

    if (conflict.type === "CONFLICTING_AI_DIAGNOSTIC") {
      const winnerEvent = timeline.find((t) => t.event.eventId === conflict.winningEventId);
      const winnerConf =
        winnerEvent?.event.data.confidence ?? winnerEvent?.event.data.confidence_score;
      const curConf =
        entry.event.data.confidence ?? entry.event.data.confidence_score;

      if (typeof winnerConf === "number" && typeof curConf === "number") {
        if (entry.event.eventId === conflict.winningEventId) {
          return (
            <span className="badge-winner-tag">
              {winnerConf} ✓ Winner
            </span>
          );
        }
        return (
          <span className="badge-inline-comparison">
            {winnerConf} ✓ vs {curConf}
          </span>
        );
      }
      return (
        <span className="badge-inline-comparison">
          Superseded by Model {String(winnerEvent?.event.data.model_version ?? "tier")}
        </span>
      );
    }

    if (conflict.type === "OVERLAPPING_SESSION") {
      return (
        <span className="badge-inline-comparison">
          won on: earlier receivedAtMs
        </span>
      );
    }

    if (conflict.type === "OUT_OF_ORDER") {
      return (
        <span className="badge-inline-comparison">
          re-inserted: timestamp sequence
        </span>
      );
    }

    return (
      <span className="badge-inline-comparison">
        {conflict.resolutionRuleApplied}
      </span>
    );
  };

  // Generate plain English explanation for the selected event
  const renderExplainabilityText = (entry: TimelineEntry, conflict?: Conflict) => {
    if (!conflict) {
      return `This event was successfully processed and applied to the session state without any conflict.`;
    }

    const isWinner = conflict.winningEventId === entry.event.eventId;

    if (conflict.type === "CONFLICTING_AI_DIAGNOSTIC") {
      if (isWinner) {
        return `This diagnostic was selected as the canonical winner per ${conflict.resolutionRuleApplied} because it demonstrated superior confidence score or higher model version tier over competing models.`;
      }
      return `This diagnostic event was superseded because a competing AI inference model for the same test epoch produced a higher-confidence determination, per rule ${conflict.resolutionRuleApplied}.`;
    }

    if (conflict.type === "OUT_OF_ORDER") {
      return `This event arrived out of chronological sequence after a later event had already reached the server. Per rule ${conflict.resolutionRuleApplied}, it was accepted and deterministically re-inserted into its proper chronological position.`;
    }

    if (conflict.type === "OVERLAPPING_SESSION") {
      if (isWinner) {
        return `This session was prioritized on source channel '${entry.event.source}' per rule ${conflict.resolutionRuleApplied} due to earlier session initiation.`;
      }
      return `This event belongs to a session that was quarantined due to concurrent collision on channel '${entry.event.source}' with an active session, per rule ${conflict.resolutionRuleApplied}.`;
    }

    return conflict.description;
  };

  // Render Full-Width Determinism Replay Banner with exact branched copy
  const renderReplayBanner = () => {
    if (!replayBanner) return null;

    const N = replayBanner.firstRun.events.length;
    const M = replayBanner.firstRun.resolved_conflicts.length;
    const R =
      replayBanner.firstRun.explainability_extensions?.rejected_events?.length ?? 0;
    const identical = replayBanner.identical;
    const diff = replayBanner.diff;

    // Case 1: Zero events
    if (N === 0) {
      return (
        <div className="replay-full-banner replay-full-banner-neutral">
          <div className="replay-banner-content">
            <span className="replay-banner-icon">ℹ</span>
            <div className="replay-banner-text">
              <h3>Replay Result</h3>
              <p>No events to replay for this session.</p>
            </div>
          </div>
          <button className="replay-banner-dismiss" onClick={() => setReplayBanner(null)}>✕</button>
        </div>
      );
    }

    // Case 2: Failure (identical === false)
    if (!identical) {
      return (
        <div className="replay-full-banner replay-full-banner-failure">
          <div className="replay-banner-content">
            <span className="replay-banner-icon">✗</span>
            <div className="replay-banner-text">
              <h3>MISMATCH DETECTED</h3>
              <p>
                ✗ MISMATCH DETECTED — replay produced different output.{" "}
                {diff || "State discrepancy found."}
              </p>
              <div className="replay-banner-note">
                This should not happen under normal operation — see console/audit for details.
              </div>
            </div>
          </div>
          <button className="replay-banner-dismiss" onClick={() => setReplayBanner(null)}>✕</button>
        </div>
      );
    }

    // Case 3: Success with rejected events
    if (R > 0) {
      return (
        <div className="replay-full-banner replay-full-banner-success">
          <div className="replay-banner-content">
            <span className="replay-banner-icon">✓</span>
            <div className="replay-banner-text">
              <h3>DETERMINISM VERIFIED</h3>
              <p>
                ✓ IDENTICAL — {N} accepted events, {M} conflicts, {R} events
                rejected on both runs for the same reasons. Full match.
              </p>
            </div>
          </div>
          <button className="replay-banner-dismiss" onClick={() => setReplayBanner(null)}>✕</button>
        </div>
      );
    }

    // Case 4: Success with conflicts present
    if (M > 0) {
      return (
        <div className="replay-full-banner replay-full-banner-success">
          <div className="replay-banner-content">
            <span className="replay-banner-icon">✓</span>
            <div className="replay-banner-text">
              <h3>DETERMINISM VERIFIED</h3>
              <p>
                ✓ IDENTICAL — {N} events, {M} conflicts resolved identically
                across shuffled + duplicated replay.
              </p>
            </div>
          </div>
          <button className="replay-banner-dismiss" onClick={() => setReplayBanner(null)}>✕</button>
        </div>
      );
    }

    // Case 5: Success with zero conflicts
    return (
      <div className="replay-full-banner replay-full-banner-success">
        <div className="replay-banner-content">
          <span className="replay-banner-icon">✓</span>
          <div className="replay-banner-text">
            <h3>DETERMINISM VERIFIED</h3>
            <p>
              ✓ IDENTICAL — {N} events replayed in shuffled order with
              duplicates injected; no conflicts existed in this session, and
              final output matched exactly.
            </p>
          </div>
        </div>
        <button className="replay-banner-dismiss" onClick={() => setReplayBanner(null)}>✕</button>
      </div>
    );
  };

  return (
    <div className="app-container">
      {/* App Header */}
      <header className="app-header">
        <div className="header-title-area">
          <h1>Clinical Audiology Event Conflict Resolution Engine</h1>
          <p>Real-time deterministic event linearization, conflict arbitration, and audit explainability</p>
        </div>
        <div className="header-actions">
          {selectedSessionId && (
            <button className="btn-secondary" onClick={() => setSelectedSessionId(null)}>
              ← Back to Sessions
            </button>
          )}
          <button className="btn-secondary" onClick={fetchSessions}>
            ↻ Refresh
          </button>
        </div>
      </header>

      {/* Framing Hero Text for Judges & Viewers - Calm neutral context */}
      <div className="framing-hero">
        Clinical audio events can arrive late, out of order, or duplicated. This engine proves that no matter how they arrive, the same events always resolve to the same clinical conclusion — and shows exactly why.
      </div>

      {/* Quick Load Benchmarks Bar with Persistent Active State */}
      <div className="quick-fixtures-bar">
        <span className="quick-fixtures-label">Quick-Load Demo Fixtures:</span>
        {Object.entries(DEMO_FIXTURES).map(([key, f]) => {
          const isActive = activeFixtureKey === key;
          return (
            <button
              key={key}
              className={`btn-fixture ${isActive ? "active" : ""}`}
              onClick={() => loadFixture(key)}
              disabled={isLoading}
            >
              {f.label}
            </button>
          );
        })}
      </div>

      {/* Main Content Area */}
      <main className="main-content">
        {!selectedSessionId ? (
          /* SESSIONS LIST SCREEN */
          <div className="sessions-card">
            <div className="card-header">
              <h2>Recorded Test Sessions ({sessions.length})</h2>
              {statusMessage && <span style={{ color: "#0F9D6D", fontSize: "12px", fontWeight: 600 }}>{statusMessage}</span>}
            </div>

            {sessions.length === 0 ? (
              <div style={{ padding: "32px", textAlign: "center", color: "var(--text-secondary)" }}>
                No sessions found in memory. Click any of the Quick-Load buttons above to load test data.
              </div>
            ) : (
              <table className="sessions-table">
                <thead>
                  <tr>
                    <th>Session ID</th>
                    <th>Events Count</th>
                    <th>Conflict Count</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {sessions.map((s) => (
                    <tr
                      key={s.sessionId}
                      className="session-row"
                      onClick={() => openSession(s.sessionId)}
                    >
                      <td style={{ fontWeight: 600, fontFamily: "monospace" }}>{s.sessionId}</td>
                      <td>
                        <span className="badge badge-neutral">{s.eventCount} events</span>
                      </td>
                      <td>
                        {s.conflictCount > 0 ? (
                          <span className="badge badge-conflict">
                            ⚠ {s.conflictCount} conflicts
                          </span>
                        ) : (
                          <span className="badge badge-neutral">no conflicts</span>
                        )}
                      </td>
                      <td>
                        <button className="btn-primary" style={{ padding: "4px 10px", fontSize: "12px" }}>
                          Open Timeline →
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : (
          /* SESSION DETAIL TWO-PANE SCREEN */
          <div>
            {/* Prominent Full-Width Replay Result Banner */}
            {renderReplayBanner()}

            {/* Header with Replay and Simulate Actions */}
            <div className="session-detail-header">
              <div>
                <h2 style={{ fontSize: "17px", fontWeight: 700 }}>
                  Session: <span style={{ fontFamily: "monospace" }}>{selectedSessionId}</span>
                </h2>
              </div>
              <div style={{ display: "flex", gap: "8px" }}>
                <button
                  className="btn-secondary"
                  onClick={handleSimulateDiagnostic}
                  disabled={isSimulating}
                  title="Simulate a new Gemini API diagnostic response for this session's test epoch"
                >
                  {isSimulating ? "Simulating..." : "⚡ Simulate New AI Diagnostic"}
                </button>
                <button className="btn-replay" onClick={handleReplay} disabled={isReplaying}>
                  {isReplaying ? "Replaying..." : "▶ Replay & Verify Determinism"}
                </button>
              </div>
            </div>

            {/* Bolder Net Clinical Decision Banner */}
            {auditLog && (
              <div className="decision-banner">
                <span className="decision-label">Net Clinical Decision:</span>
                <span className="decision-text">{auditLog.final_decision}</span>
              </div>
            )}

            {/* Two-Pane Layout */}
            <div className="two-pane-container">
              {/* LEFT PANE: Chronological Timeline */}
              <div className="pane">
                <div className="pane-header">
                  <span>Chronological Timeline ({timeline.length} events)</span>
                  <span style={{ fontSize: "11px", color: "var(--text-muted)" }}>Ordered by timestampMs</span>
                </div>
                <div className="pane-body">
                  <div className="timeline-list">
                    {timeline.map((entry) => {
                      const isSelected = entry.event.eventId === selectedEventId;
                      const hasConflict = !!entry.conflictId;
                      const statusClass =
                        entry.effectiveStatus === "applied"
                          ? "status-applied"
                          : entry.effectiveStatus === "superseded"
                          ? "status-superseded"
                          : "status-rejected";

                      const statusBadgeClass =
                        entry.effectiveStatus === "applied"
                          ? "badge-status-applied"
                          : entry.effectiveStatus === "superseded"
                          ? "badge-status-superseded"
                          : "badge-status-rejected";

                      return (
                        <div
                          key={entry.event.eventId}
                          className={`timeline-card ${statusClass} ${
                            isSelected ? "selected" : ""
                          }`}
                          onClick={() => setSelectedEventId(entry.event.eventId)}
                        >
                          <div className="card-top">
                            <span className="card-title">
                              {entry.event.event_type} ({entry.event.test_type})
                            </span>
                            <span className="card-timestamp">{entry.event.timestamp}</span>
                          </div>

                          <div className="card-middle">
                            {/* Dominant Status Badge */}
                            <span className={`badge-status ${statusBadgeClass}`}>
                              {entry.effectiveStatus}
                            </span>

                            {/* Inline Conflict Numeric / Tiebreak Comparison */}
                            {renderInlineComparisonTag(entry)}

                            {hasConflict && (
                              <span className="badge-secondary-conflict">
                                ⚠ Conflict
                              </span>
                            )}

                            {entry.stateTransition && (
                              <span className="badge badge-neutral" style={{ fontSize: "10px" }}>
                                → {entry.stateTransition.toState}
                              </span>
                            )}

                            {entry.anomaly && (
                              <span className="tag-anomaly">Sequence Anomaly</span>
                            )}
                          </div>

                          <div className="card-bottom">
                            Source: <strong>{entry.event.source}</strong> | Epoch/Data:{" "}
                            <code>
                              {String(
                                entry.event.data.epoch_id ||
                                entry.event.data.frequency_hz
                                  ? `${entry.event.data.frequency_hz}Hz`
                                  : JSON.stringify(entry.event.data).slice(0, 35)
                              )}
                            </code>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* RIGHT PANE: Event Forensics & Explainability Story */}
              <div className="pane">
                <div className="pane-header">
                  <span>Event Forensics & Resolution Explainability</span>
                  {selectedEntry && (
                    <span style={{ fontSize: "11px", fontFamily: "monospace" }}>
                      ID: {selectedEntry.event.eventId.slice(0, 8)}...
                    </span>
                  )}
                </div>
                <div className="pane-body">
                  {selectedEntry ? (
                    <div>
                      {/* Explainability Story Box */}
                      <div className="explainability-section">
                        <div className="explainability-title">
                          <span>Clinical Explainability Summary</span>
                        </div>
                        <p className="explainability-sentence">
                          {renderExplainabilityText(selectedEntry, selectedConflict)}
                        </p>
                        {selectedConflict && (
                          <div className="explainability-meta">
                            <div>
                              <strong>Conflict Type:</strong> {selectedConflict.type}
                            </div>
                            <div>
                              <strong>Rule Applied:</strong> {selectedConflict.resolutionRuleApplied}
                            </div>
                            <div>
                              <strong>Resolution Outcome:</strong> {selectedConflict.resolutionOutcome}
                            </div>
                            <div>
                              <strong>Winning Event ID:</strong>{" "}
                              <code style={{ fontSize: "10px" }}>{selectedConflict.winningEventId}</code>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* State Transition Forensics */}
                      {selectedEntry.stateTransition && (
                        <div
                          style={{
                            padding: "10px",
                            backgroundColor: "var(--bg-surface-elevated)",
                            borderRadius: "6px",
                            marginBottom: "14px",
                            fontSize: "12px",
                          }}
                        >
                          <strong>State Transition:</strong>{" "}
                          <code>{selectedEntry.stateTransition.fromState}</code> →{" "}
                          <code>{selectedEntry.stateTransition.toState}</code>
                          {selectedEntry.anomaly && (
                            <div style={{ color: "#b91c1c", marginTop: "4px" }}>
                              ⚠ {selectedEntry.anomaly}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Normalized Event JSON Viewer */}
                      <h4 style={{ fontSize: "12px", marginBottom: "6px", color: "var(--text-secondary)" }}>
                        NormalizedEvent JSON
                      </h4>
                      <pre className="json-viewer">
                        {JSON.stringify(selectedEntry.event, null, 2)}
                      </pre>
                    </div>
                  ) : (
                    <div style={{ textAlign: "center", color: "var(--text-muted)", marginTop: "40px" }}>
                      Select an event from the timeline to view forensics.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
