import OpenAI from "openai";
import { wrapOpenAI } from "langsmith/wrappers/openai";

// The one place the AI client is constructed. A client built anywhere else
// would work and silently go untraced, so nothing else imports "openai".

// Exact snapshots, never a moving alias: an alias changes the model under a
// cached answer without changing its key. Each model is part of its own
// tasks' cache keys, so re-pinning one invalidates only its own answers.
export const MODELS = {
  explain: "openai/gpt-oss-120b",
  classify: "openai/gpt-oss-20b",
} as const;

export type TracingStatus = { on: true; project: string } | { on: false; reason: string };

// An absent key looks exactly like a working setup with no traffic, so the
// state is reported with every answer instead of being inferred.
export function tracingStatus(): TracingStatus {
  if (process.env.LANGSMITH_TRACING?.trim() !== "true") return { on: false, reason: "LANGSMITH_TRACING isn't \"true\"" };
  if (!process.env.LANGSMITH_API_KEY?.trim()) return { on: false, reason: "LANGSMITH_API_KEY isn't set" };
  return { on: true, project: process.env.LANGSMITH_PROJECT?.trim() || "default" };
}

let primaryClient: OpenAI | null = null;
let fallbackClient: OpenAI | null = null;

function buildGroqClient(apiKey: string): OpenAI {
  return wrapOpenAI(
    new OpenAI({ apiKey, baseURL: "https://api.groq.com/openai/v1" }),
    { tracingEnabled: tracingStatus().on },
  );
}

// Built on first use rather than at import, so a missing key fails the call
// that needed it with a message saying so, not the server's boot.
export function ai(): OpenAI {
  if (primaryClient) return primaryClient;
  const apiKey = process.env.GROQ_API_KEY?.trim() || process.env.GROQ_API_KEY_FALLBACK?.trim();
  if (!apiKey) throw new Error("GROQ_API_KEY isn't set in .env.local, so nothing can be explained");
  primaryClient = buildGroqClient(apiKey);
  return primaryClient;
}

function fallbackAi(): OpenAI | null {
  if (fallbackClient) return fallbackClient;
  const primaryKey = process.env.GROQ_API_KEY?.trim();
  const fallbackKey = process.env.GROQ_API_KEY_FALLBACK?.trim();
  if (!primaryKey || !fallbackKey || fallbackKey === primaryKey) return null;
  fallbackClient = buildGroqClient(fallbackKey);
  return fallbackClient;
}

const FALLBACK_STATUSES = new Set([401, 402, 403, 429, 500, 502, 503]);

/**
 * Runs an AI call with `GROQ_API_KEY` and automatically falls back to
 * `GROQ_API_KEY_FALLBACK` (when configured) on auth, quota, rate-limit, or 5xx errors.
 */
export async function withGroqFallback<T>(run: (client: OpenAI) => Promise<T>): Promise<T> {
  try {
    return await run(ai());
  } catch (error) {
    const status = typeof error === "object" && error !== null && "status" in error ? Number(error.status) : NaN;
    const backup = fallbackAi();
    if (backup && FALLBACK_STATUSES.has(status)) {
      console.warn(`Primary Groq key failed (${status}); retrying with GROQ_API_KEY_FALLBACK.`);
      return await run(backup);
    }
    throw error;
  }
}

/**
 * How every traced step is recorded. Whatever runs inside it, the cache read
 * included, is one run, so a cache hit shows up as a run with no model call
 * under it. With tracing off the function runs exactly the same, untraced.
 */
export function traceConfig(name: string) {
  return { name, run_type: "chain", tracingEnabled: tracingStatus().on } as const;
}
