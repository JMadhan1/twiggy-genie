import { google } from "@ai-sdk/google";
import { openai } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";
import { env } from "../lib/env.js";

/** Resolve the configured LLM. Provider + model are set via env (LLM_PROVIDER/LLM_MODEL). */
export function getModel(): LanguageModel {
  if (env.LLM_PROVIDER === "openai") return openai(env.LLM_MODEL);
  return google(env.LLM_MODEL);
}
