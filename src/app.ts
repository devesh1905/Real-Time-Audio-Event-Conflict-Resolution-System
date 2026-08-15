import express, { Express, NextFunction, Request, Response } from "express";
import { generateAuditLog } from "./engine/audit.js";
import { detectAndResolve } from "./engine/conflicts.js";
import { processEvents } from "./engine/pipeline.js";
import {
  compareAuditLogs,
  deterministicShuffleAndDuplicate,
  replaySession,
} from "./engine/replay.js";
import {
  appendEvent,
  createEventStore,
  EventStore,
  getAllEvents,
  getAllSessions,
  getSessionEvents,
} from "./engine/store.js";
import { isNormalizedEvent, normalizeEvent } from "./engine/normalize.js";
import { buildTimeline } from "./engine/timeline.js";
import {
  generateDiagnosticWithGeminiOrFallback,
  generateSimulatedDiagnostic,
} from "./simulator/geminiDiagnostic.js";
import { RawEvent } from "./types/event.js";

/**
 * Singleton default in-memory store for standard server runtime.
 */
export const defaultStore: EventStore = createEventStore();

/**
 * Express application factory supporting dependency-injected store (useful for testing).
 */
export function createApp(store: EventStore = defaultStore): Express {
  const app = express();

  // Parse JSON payloads with strict error handling for malformed JSON bodies
  app.use(express.json());

  // Error-handling middleware for JSON parsing failures
  app.use(
    (
      err: unknown,
      _req: Request,
      res: Response,
      next: NextFunction
    ) => {
      if (
        err instanceof SyntaxError &&
        "status" in err &&
        (err as { status: number }).status === 400 &&
        "body" in err
      ) {
        return res.status(400).json({
          error: "Malformed JSON payload in request body",
          details: (err as Error).message,
        });
      }
      return next(err);
    }
  );

  /**
   * POST /events
   * Ingests single RawEvent or RawEvent[] array.
   * Runs pipeline normalization, deduplication, and conflict resolution.
   */
  app.post("/events", (req: Request, res: Response) => {
    const body = req.body;

    if (!body || (typeof body !== "object" && !Array.isArray(body))) {
      return res.status(400).json({
        error: "Request body must be a JSON object or array of event objects",
      });
    }

    const rawEvents: unknown[] = Array.isArray(body) ? body : [body];

    if (rawEvents.length === 0) {
      return res.status(400).json({
        error: "Empty event batch provided",
      });
    }

    // Ingress arrival timestamp
    const receivedAtMs = Date.now();
    const result = processEvents(rawEvents, store, receivedAtMs);

    // Identify events that were successfully accepted into store
    const acceptedEventIds = new Set(
      getAllEvents(store).map((e) => e.eventId)
    );
    const accepted = getAllEvents(store).filter((e) =>
      acceptedEventIds.has(e.eventId)
    );

    return res.status(200).json({
      accepted: result.timeline,
      rejected: result.rejected,
    });
  });

  /**
   * GET /sessions
   * Returns summary list of all known sessions with event and conflict counts.
   */
  app.get("/sessions", (_req: Request, res: Response) => {
    const sessionIds = getAllSessions(store);
    const allEvents = getAllEvents(store);
    const { conflicts } = detectAndResolve(allEvents);

    const summaries = sessionIds.map((sessionId) => {
      const sEvents = getSessionEvents(store, sessionId);
      const sConflicts = conflicts.filter(
        (c) =>
          c.sessionId === sessionId ||
          c.involvedEventIds.some((id) => sEvents.some((e) => e.eventId === id))
      );

      return {
        sessionId,
        eventCount: sEvents.length,
        conflictCount: sConflicts.length,
      };
    });

    return res.status(200).json(summaries);
  });

  /**
   * GET /sessions/:sessionId/timeline
   * Returns the chronological TimelineEntry[] for the specified session.
   * Re-evaluates conflicts fresh on every call.
   */
  app.get("/sessions/:sessionId/timeline", (req: Request, res: Response) => {
    const sessionId = Array.isArray(req.params.sessionId)
      ? req.params.sessionId[0]
      : req.params.sessionId;

    if (!sessionId) {
      return res.status(400).json({ error: "Session ID required" });
    }

    const sessionEvents = getSessionEvents(store, sessionId);

    if (sessionEvents.length === 0) {
      return res.status(404).json({
        error: `Session '${sessionId}' not found or contains no events`,
      });
    }

    const allEvents = getAllEvents(store);
    const { conflicts } = detectAndResolve(allEvents);
    const timeline = buildTimeline(sessionEvents, conflicts);

    return res.status(200).json(timeline);
  });

  /**
   * GET /sessions/:sessionId/audit
   * Returns the canonical AuditLog for the specified session.
   */
  app.get("/sessions/:sessionId/audit", (req: Request, res: Response) => {
    const sessionId = Array.isArray(req.params.sessionId)
      ? req.params.sessionId[0]
      : req.params.sessionId;

    if (!sessionId) {
      return res.status(400).json({ error: "Session ID required" });
    }

    const sessionEvents = getSessionEvents(store, sessionId);

    if (sessionEvents.length === 0) {
      return res.status(404).json({
        error: `Session '${sessionId}' not found or contains no events`,
      });
    }

    const allEvents = getAllEvents(store);
    const { conflicts } = detectAndResolve(allEvents);
    const timeline = buildTimeline(sessionEvents, conflicts);

    const auditLog = generateAuditLog(
      sessionId,
      timeline,
      conflicts,
      Date.now()
    );

    return res.status(200).json(auditLog);
  });

  /**
   * POST /sessions/:sessionId/replay
   * Demonstrates order-independence and duplicate-safety in a single call.
   * Runs the session once, then runs it again with deterministic shuffle + duplicate injection.
   */
  app.post("/sessions/:sessionId/replay", (req: Request, res: Response) => {
    const sessionId = Array.isArray(req.params.sessionId)
      ? req.params.sessionId[0]
      : req.params.sessionId;

    if (!sessionId) {
      return res.status(400).json({ error: "Session ID required" });
    }

    const body = req.body;
    let rawEvents: any[] = [];

    if (body && Array.isArray(body.events)) {
      rawEvents = body.events;
    } else if (Array.isArray(body)) {
      rawEvents = body;
    } else if (body && typeof body === "object") {
      rawEvents = [body];
    }

    if (rawEvents.length === 0) {
      // Fall back to events currently stored in the server store for this session if body is empty
      const stored = getSessionEvents(store, sessionId);
      if (stored.length === 0) {
        return res.status(400).json({
          error: "No events provided in body and no existing session events found to replay",
        });
      }
      rawEvents = stored;
    }

    // Ensure session_id matches route parameter
    const normalizedRawEvents = rawEvents.map((e) => ({
      ...e,
      session_id: e.session_id || sessionId,
    }));

    const fixedTime = Date.now();
    const firstRun = replaySession(normalizedRawEvents, fixedTime);
    const shuffledAndDuplicated = deterministicShuffleAndDuplicate(normalizedRawEvents, 42);
    const secondRun = replaySession(shuffledAndDuplicated, fixedTime);

    const { identical, diff } = compareAuditLogs(
      firstRun.auditLog,
      secondRun.auditLog
    );

    return res.status(200).json({
      firstRun: firstRun.auditLog,
      secondRunShuffledWithDuplicates: secondRun.auditLog,
      identical,
      diff,
    });
  });

  /**
   * POST /sessions/:sessionId/simulate-diagnostic
   * Dev/Demo simulator endpoint generating Gemini-response-shaped AI diagnostic events.
   */
  app.post(
    "/sessions/:sessionId/simulate-diagnostic",
    async (req: Request, res: Response) => {
      const sessionId = Array.isArray(req.params.sessionId)
        ? req.params.sessionId[0]
        : req.params.sessionId;

      if (!sessionId) {
        return res.status(400).json({ error: "Session ID required" });
      }

      const body = req.body || {};
      const testType = body.testType || "PureTone";
      const epochId = body.epochId;
      const ear = body.ear;
      const frequencyHz = body.frequencyHz;
      const stimulusLevelDb = body.stimulusLevelDb;
      const seed = typeof body.seed === "number" ? body.seed : Date.now();

      // Generate diagnostic data (via Gemini API if configured or deterministic local templates)
      const diagnosticData = await generateDiagnosticWithGeminiOrFallback({
        testType,
        epochId,
        ear,
        frequencyHz,
        stimulusLevelDb,
        seed,
      });

      // Wrap in RawEvent
      const rawEvent: RawEvent = {
        session_id: sessionId,
        test_type: testType,
        timestamp: new Date().toISOString(),
        event_type: "ai_diagnostic",
        data: diagnosticData,
        source: body.source || "GEMINI_AI_SIMULATOR",
      };

      // Feed through existing normalize & append pipeline
      const receivedAtMs = Date.now();
      const result = normalizeEvent(rawEvent, receivedAtMs);

      if (isNormalizedEvent(result)) {
        appendEvent(store, result);
        return res.status(200).json({
          accepted: [result],
          rejected: [],
        });
      } else {
        return res.status(400).json({
          accepted: [],
          rejected: [result],
        });
      }
    }
  );

  return app;
}
