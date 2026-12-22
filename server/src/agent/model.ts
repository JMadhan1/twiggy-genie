import { google } from "@ai-sdk/google";
import { openai } from "@ai-sdk/openai";
import { wrapLanguageModel, type LanguageModel } from "ai";
import { env } from "../lib/env.js";

/**
 * Each Gemini model has its own quota. When one is exhausted, overloaded or
 * retired, that single request moves to the next model, so tools already run in
 * this turn are never repeated.
 */
// read on each use, so the eval can switch fallbacks off and measure one model
const fallbacks = () =>
  (process.env.LLM_FALLBACK_MODELS ?? "gemini-3.1-flash-lite,gemini-flash-lite-latest,gemini-3.5-flash")
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);

const unavailable = (e: unknown): boolean => {
  const status = (e as { statusCode?: number }).statusCode;
  return status === 404 || status === 429 || status === 503;
};

/** Resolve the configured LLM. Provider + model are set via env (LLM_PROVIDER/LLM_MODEL). */
export function getModel(): LanguageModel {
  if (env.LLM_PROVIDER === "openai") return openai(env.LLM_MODEL);
  const spares = fallbacks().filter((m) => m !== env.LLM_MODEL);
  return wrapLanguageModel({
    model: google(env.LLM_MODEL),
    middleware: {
      specificationVersion: "v4",
      wrapStream: async ({ doStream, params }) => {
        try {
          return await doStream();
        } catch (first) {
          if (!unavailable(first)) throw first;
          for (const id of spares) {
            try {
              console.warn(`[agent] ${env.LLM_MODEL} unavailable, trying ${id}`);
              return await google(id).doStream(params);
            } catch (next) {
              if (!unavailable(next)) throw next;
            }
          }
          throw first;
        }
      },
    },
  });
}
