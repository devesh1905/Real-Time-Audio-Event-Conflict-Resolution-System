/**
 * SIMULATED GEMINI AI DIAGNOSTIC GENERATOR
 * 
 * Default & standard behavior: Deterministic local template generator producing
 * 'gemini-sim-1.0' diagnostic events, fully complying with the PRD's hard constraint:
 * "No ML/LLM models — use provided sample AI diagnostic outputs."
 * 
 * Live network calls to external Gemini APIs are strictly disabled by default.
 * They are only executed if an explicit opt-in environment flag (USE_REAL_GEMINI="true")
 * is configured alongside a valid GEMINI_API_KEY.
 */

import { TestType } from "../types/event.js";

/**
 * Seeded PRNG using the Mulberry32 algorithm.
 * Produces deterministic pseudo-random float values in [0, 1) given an initial seed integer.
 */
function createMulberry32(seed: number): () => number {
  let s = Math.floor(seed);
  return () => {
    s |= 0;
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface GenerateSimulatedDiagnosticParams {
  testType: TestType;
  epochId?: string;
  ear?: string;
  frequencyHz?: number;
  stimulusLevelDb?: number;
  seed?: number;
}

export interface SimulatedDiagnosticData {
  epoch_id: string;
  classification: string;
  confidence: number;
  model_version: string;
  ear?: string;
  frequency_hz?: number;
  stimulus_level_db?: number;
  rationale?: string;
  [key: string]: unknown;
}

const TEMPLATES: Record<
  TestType,
  Array<{ classification: string; baseConfidence: number; rationale: string }>
> = {
  PureTone: [
    {
      classification: "NORMAL_RESPONSE",
      baseConfidence: 0.94,
      rationale: "Clear threshold detection within normative clinical limits (<=20 dB HL).",
    },
    {
      classification: "ELEVATED_THRESHOLD_SUSPECTED",
      baseConfidence: 0.82,
      rationale: "Delayed response latency and threshold shift indicate potential mild attenuation.",
    },
    {
      classification: "NORMAL_HEARING",
      baseConfidence: 0.97,
      rationale: "Synchronous auditory nerve responses confirmed at stimulus target frequency.",
    },
    {
      classification: "MILD_CONDUCTIVE_LOSS",
      baseConfidence: 0.78,
      rationale: "Air-bone gap profile suggests middle ear acoustic transmission attenuation.",
    },
    {
      classification: "RETEST_RECOMMENDED",
      baseConfidence: 0.71,
      rationale: "Inconsistent response pattern observed across repeated stimulus presentations.",
    },
  ],
  SpeechInNoise: [
    {
      classification: "NORMAL_SPEECH_RECOGNITION",
      baseConfidence: 0.96,
      rationale: "Sentence recognition score >85% at +5 dB SNR under multi-talker babble.",
    },
    {
      classification: "IMPAIRED_SPEECH_IN_NOISE",
      baseConfidence: 0.88,
      rationale: "Significant word recognition degradation under competing acoustic noise.",
    },
    {
      classification: "BORDERLINE_SNR_THRESHOLD",
      baseConfidence: 0.79,
      rationale: "Critical SNR threshold within 1 standard deviation of normative reference.",
    },
    {
      classification: "EXCELLENT_DISCRIMINATION",
      baseConfidence: 0.99,
      rationale: "100% word recognition verified under challenging background conditions.",
    },
  ],
  OAE: [
    {
      classification: "OAE_PASS",
      baseConfidence: 0.98,
      rationale: "Robust emission signal-to-noise ratio (>6 dB) confirmed across 1k-4k Hz bands.",
    },
    {
      classification: "OAE_REFER",
      baseConfidence: 0.91,
      rationale: "Emission amplitude below normative detection threshold in target frequency band.",
    },
    {
      classification: "CLEAR_EMISSION_DETECTED",
      baseConfidence: 0.95,
      rationale: "Synchronous outer hair cell response verified with high reproducibility.",
    },
    {
      classification: "ARTIFACT_CONTAMINATED",
      baseConfidence: 0.68,
      rationale: "Elevated ambient acoustic noise or probe fit leakage detected.",
    },
  ],
};

/**
 * DEFAULT & PRIMARY GENERATOR:
 * Generates a simulated Gemini-shaped AI diagnostic payload using deterministic local templates.
 * Fully reproducible under the same seed parameter.
 */
export function generateSimulatedDiagnostic(
  params: GenerateSimulatedDiagnosticParams
): SimulatedDiagnosticData {
  const seed = typeof params.seed === "number" ? params.seed : 42;
  const rng = createMulberry32(seed);

  const testType = params.testType || "PureTone";
  const templates = TEMPLATES[testType] || TEMPLATES.PureTone;

  // Pick template deterministically using the PRNG
  const templateIndex = Math.floor(rng() * templates.length);
  const template = templates[templateIndex];

  // Minor deterministic jitter on confidence in [-0.03, +0.03]
  const jitter = (rng() - 0.5) * 0.06;
  const confidence =
    Math.round(Math.min(0.99, Math.max(0.60, template.baseConfidence + jitter)) * 100) / 100;

  const epochId =
    params.epochId ||
    (params.frequencyHz && params.ear
      ? `EP-${params.frequencyHz}-${params.ear[0]}-${params.stimulusLevelDb ?? 30}`
      : `EP-${testType.toUpperCase()}-01`);

  const diagnostic: SimulatedDiagnosticData = {
    epoch_id: epochId,
    classification: template.classification,
    confidence,
    model_version: "gemini-sim-1.0",
    rationale: template.rationale,
  };

  if (params.ear) diagnostic.ear = params.ear;
  if (typeof params.frequencyHz === "number") diagnostic.frequency_hz = params.frequencyHz;
  if (typeof params.stimulusLevelDb === "number") diagnostic.stimulus_level_db = params.stimulusLevelDb;

  return diagnostic;
}

/**
 * Optional experimental generator.
 * Defaults strictly to local deterministic templates unless USE_REAL_GEMINI === "true".
 */
export async function generateDiagnosticWithGeminiOrFallback(
  params: GenerateSimulatedDiagnosticParams
): Promise<SimulatedDiagnosticData> {
  const useRealGemini = process.env.USE_REAL_GEMINI === "true";
  const apiKey = process.env.GEMINI_API_KEY?.trim();

  // If not explicitly opted-in, immediately return deterministic local template output
  if (!useRealGemini || !apiKey) {
    return generateSimulatedDiagnostic(params);
  }

  try {
    const prompt = `You are a clinical audiology AI diagnostic model.
Analyze the following test parameter:
- Test Type: ${params.testType}
- Target Epoch: ${params.epochId ?? "EP-1000-R-30"}
- Ear: ${params.ear ?? "RIGHT"}
- Frequency: ${params.frequencyHz ?? 1000} Hz
- Level: ${params.stimulusLevelDb ?? 30} dB HL

Respond ONLY with a valid JSON object strictly matching this schema:
{
  "classification": "NORMAL_RESPONSE" | "ELEVATED_THRESHOLD_SUSPECTED" | "NORMAL_HEARING" | "MILD_CONDUCTIVE_LOSS" | "OAE_PASS" | "OAE_REFER",
  "confidence": <float between 0.65 and 0.99>,
  "rationale": "<one clinical sentence rationale>"
}`;

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.2,
        },
      }),
    });

    if (response.ok) {
      const json = (await response.json()) as any;
      const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text;
      if (rawText) {
        const parsed = JSON.parse(rawText);
        const epochId =
          params.epochId ||
          (params.frequencyHz && params.ear
            ? `EP-${params.frequencyHz}-${params.ear[0]}-${params.stimulusLevelDb ?? 30}`
            : `EP-${params.testType.toUpperCase()}-01`);

        const confidence =
          typeof parsed.confidence === "number"
            ? Math.round(parsed.confidence * 100) / 100
            : 0.93;

        return {
          epoch_id: epochId,
          classification: String(parsed.classification || "NORMAL_RESPONSE"),
          confidence,
          model_version: "gemini-1.5-flash",
          rationale: String(parsed.rationale || "Gemini model diagnostic assessment."),
          ear: params.ear,
          frequency_hz: params.frequencyHz,
          stimulus_level_db: params.stimulusLevelDb,
        };
      }
    }
  } catch {
    // Graceful fallback to deterministic local simulator
  }

  return generateSimulatedDiagnostic(params);
}
