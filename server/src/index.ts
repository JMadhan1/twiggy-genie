import express from "express";
import cors from "cors";
import path from "node:path";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { env, llmConfigured } from "./lib/env.js";
import { authRouter } from "./routes/auth.js";
import { commerceRouter } from "./routes/commerce.js";
import { genieRouter } from "./routes/genie.js";
import { errorHandler } from "./routes/middleware.js";
import { handleMcpPost, handleMcpSessionRequest } from "./mcp/server.js";
import { startSimulator } from "./commerce/simulator.js";
import { oauthRouter } from "./mcp/oauth.js";
import { tools } from "./mcp/tools.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIST = path.resolve(__dirname, "../../web/dist");

const app = express();
app.disable("x-powered-by");
// one proxy in front (Render), so req.ip is the caller and not the proxy
app.set("trust proxy", 1);

const origins = env.CORS_ORIGINS === "*" ? true : env.CORS_ORIGINS.split(",").map((s) => s.trim());
app.use(
  cors({
    origin: origins,
    exposedHeaders: ["mcp-session-id", "www-authenticate"],
    allowedHeaders: ["content-type", "authorization", "mcp-session-id", "mcp-protocol-version", "last-event-id"],
    // browser-based MCP clients need to read the sign-in hint

  }),
);
app.use(express.json({ limit: "1mb" }));

// ---- Health & info ----
app.get("/health", (_req, res) => {
  res.json({ status: "ok", llm: llmConfigured(), provider: env.LLM_PROVIDER });
});

app.get("/api/info", (_req, res) => {
  res.json({
    name: "Twiggy Genie",
    mcpEndpoint: `${env.PUBLIC_BASE_URL}/mcp`,
    evalTokenEndpoint: `${env.PUBLIC_BASE_URL}/api/eval/token`,
    tools: tools.map((t) => t.name),
    howToGetTestToken:
      "POST /api/eval/token with { diet, allergens, city, budget } -> { token }. Use it as the MCP Bearer token.",
  });
});

// ---- OAuth sign-in for assistants ----
app.use(oauthRouter);

// ---- MCP (Streamable HTTP) ----
app.post("/mcp", handleMcpPost);
app.get("/mcp", handleMcpSessionRequest);
app.delete("/mcp", handleMcpSessionRequest);

// ---- REST API ----
app.use("/api/auth", authRouter);
app.use("/api/genie", genieRouter);
app.use("/api", commerceRouter);

// ---- Serve the built web app (single live link) ----
if (existsSync(WEB_DIST)) {
  app.use(express.static(WEB_DIST));
  app.use((req, res, next) => {
    if (req.method !== "GET") return next();
    if (req.path.startsWith("/api") || req.path.startsWith("/mcp")) return next();
    res.sendFile(path.join(WEB_DIST, "index.html"));
  });
} else {
  app.get("/", (_req, res) => {
    res.type("text").send(
      "Twiggy Genie server is running. Web build not found (run `npm run build` in /web). API at /api, MCP at /mcp.",
    );
  });
}

app.use(errorHandler);

startSimulator();
app.listen(env.PORT, () => {
  console.log(`\n🍜 Twiggy Genie server on http://localhost:${env.PORT}`);
  console.log(`   MCP:   ${env.PUBLIC_BASE_URL}/mcp`);
  console.log(`   LLM:   ${env.LLM_PROVIDER} / ${env.LLM_MODEL} ${llmConfigured() ? "✅" : "⚠️  (no key)"}`);
});
