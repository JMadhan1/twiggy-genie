import "dotenv/config";

function required(name: string): string {
  const v = process.env[name];
  if (!v || v.trim() === "") {
    throw new Error(`Missing required env var: ${name}. See server/.env.example`);
  }
  return v;
}

function optional(name: string, fallback: string): string {
  const v = process.env[name];
  return v && v.trim() !== "" ? v : fallback;
}

export const env = {
  DATABASE_URL: required("DATABASE_URL"),
  JWT_SECRET: optional("JWT_SECRET", "dev-insecure-secret-change-me"),
  LLM_PROVIDER: optional("LLM_PROVIDER", "google") as "google" | "openai",
  LLM_MODEL: optional("LLM_MODEL", "gemini-3.5-flash-lite"),
  GOOGLE_GENERATIVE_AI_API_KEY: optional("GOOGLE_GENERATIVE_AI_API_KEY", ""),
  OPENAI_API_KEY: optional("OPENAI_API_KEY", ""),
  PORT: Number(optional("PORT", "8080")),
  PUBLIC_BASE_URL: optional("PUBLIC_BASE_URL", "http://localhost:8080"),
  CORS_ORIGINS: optional("CORS_ORIGINS", "*"),
  SIM_STAGE_SECONDS: Number(optional("SIM_STAGE_SECONDS", "8")),
};

if (process.env.NODE_ENV === "production" && env.JWT_SECRET === "dev-insecure-secret-change-me") {
  throw new Error("JWT_SECRET must be set in production");
}

/** True when a usable LLM key is configured for the selected provider. */
export function llmConfigured(): boolean {
  if (env.LLM_PROVIDER === "google") return env.GOOGLE_GENERATIVE_AI_API_KEY !== "";
  if (env.LLM_PROVIDER === "openai") return env.OPENAI_API_KEY !== "";
  return false;
}
