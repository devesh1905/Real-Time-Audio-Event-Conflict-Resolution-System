import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { replaySession } from "../engine/replay.js";
import { AuditLog } from "../types/audit.js";
import { RawEvent } from "../types/event.js";

function loadFixture(name: string): { input: RawEvent[]; expected: AuditLog } {
  const inputPath = resolve(process.cwd(), "fixtures", `${name}.json`);
  const expectedPath = resolve(process.cwd(), "fixtures", "expected", `${name}.expected.json`);

  const input = JSON.parse(readFileSync(inputPath, "utf8")) as RawEvent[];
  const expected = JSON.parse(readFileSync(expectedPath, "utf8")) as AuditLog;

  return { input, expected };
}

function stripTimestamps(log: AuditLog): Record<string, unknown> {
  const copy = JSON.parse(JSON.stringify(log));
  delete copy.audit_timestamp;
  return copy;
}

describe("Fixture Dataset & Spec Compliance", () => {
  it("01-out-of-order.json matches 01-out-of-order.expected.json", () => {
    const { input, expected } = loadFixture("01-out-of-order");
    const result = replaySession(input, 1786790000000);

    expect(stripTimestamps(result.auditLog)).toEqual(stripTimestamps(expected));
  });

  it("02-overlapping-sessions.json matches 02-overlapping-sessions.expected.json", () => {
    const { input, expected } = loadFixture("02-overlapping-sessions");
    const result = replaySession(input, 1786790000000);

    expect(stripTimestamps(result.auditLog)).toEqual(stripTimestamps(expected));
  });

  it("03-conflicting-ai-diagnostics.json matches 03-conflicting-ai-diagnostics.expected.json", () => {
    const { input, expected } = loadFixture("03-conflicting-ai-diagnostics");
    const result = replaySession(input, 1786790000000);

    expect(stripTimestamps(result.auditLog)).toEqual(stripTimestamps(expected));
  });

  it("04-duplicates-and-replay.json matches 04-duplicates-and-replay.expected.json", () => {
    const { input, expected } = loadFixture("04-duplicates-and-replay");
    const result = replaySession(input, 1786790000000);

    expect(stripTimestamps(result.auditLog)).toEqual(stripTimestamps(expected));
  });

  it("05-malformed-and-missing-fields.json matches 05-malformed-and-missing-fields.expected.json", () => {
    const { input, expected } = loadFixture("05-malformed-and-missing-fields");
    const result = replaySession(input, 1786790000000);

    expect(stripTimestamps(result.auditLog)).toEqual(stripTimestamps(expected));
    expect(result.rejected).toHaveLength(3);
  });

  it("06-combined-edge-case.json matches 06-combined-edge-case.expected.json", () => {
    const { input, expected } = loadFixture("06-combined-edge-case");
    const result = replaySession(input, 1786790000000);

    expect(stripTimestamps(result.auditLog)).toEqual(stripTimestamps(expected));
  });
});
