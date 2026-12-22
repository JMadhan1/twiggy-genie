import { Router } from "express";
import type { Request, Response } from "express";
import { z } from "zod";
import { requireAuth } from "./middleware.js";
import { runGenie } from "../agent/genie.js";
import { orderEvents } from "../commerce/simulator.js";
import { verifyToken, bearerFromHeader } from "../lib/auth.js";
import { llmConfigured } from "../lib/env.js";

export const genieRouter = Router();

const chatSchema = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string() }))
    .min(1),
});

/** POST /api/genie/chat — streams the agent's reply + tool-call trace as SSE. */
genieRouter.post("/chat", requireAuth, async (req: Request, res: Response) => {
  if (!llmConfigured()) {
    res.status(503).json({
      error:
        "No LLM API key configured. Set GOOGLE_GENERATIVE_AI_API_KEY (or OPENAI_API_KEY) in the server env.",
    });
    return;
  }
  const { messages } = chatSchema.parse(req.body);

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();

  const send = (event: unknown) => res.write(`data: ${JSON.stringify(event)}\n\n`);

  try {
    await runGenie({
      userId: req.userId!,
      messages,
      onEvent: (e) => { if (e.type !== "error") send(e); },
    });
  } catch (e) {
    const raw = e instanceof Error ? e.message : "agent error";
    const busy = /quota|rate.?limit|429|overloaded|high demand/i.test(raw);
    send({ type: "error", message: busy ? "Genie is busy right now. Please try again in a minute." : raw });
  } finally {
    res.write("event: end\ndata: {}\n\n");
    res.end();
  }
});

/**
 * GET /api/genie/orders/stream?token=... — SSE feed of this user's live order
 * status changes (G3). EventSource can't set headers, so a token query param is
 * accepted here in addition to the Authorization header.
 */
genieRouter.get("/orders/stream", (req: Request, res: Response) => {
  const token =
    bearerFromHeader(req.headers.authorization) ??
    (typeof req.query.token === "string" ? req.query.token : null);
  const payload = token ? verifyToken(token) : null;
  if (!payload) {
    res.status(401).end();
    return;
  }
  const userId = payload.userId;

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();
  res.write(`data: ${JSON.stringify({ type: "connected" })}\n\n`);

  const onUpdate = (payloadEvt: { userId: string; orderId: string; status: string }) => {
    if (payloadEvt.userId !== userId) return;
    res.write(`data: ${JSON.stringify({ type: "order-update", ...payloadEvt })}\n\n`);
  };
  orderEvents.on("update", onUpdate);

  const keepAlive = setInterval(() => res.write(": ping\n\n"), 15000);
  keepAlive.unref?.();

  req.on("close", () => {
    clearInterval(keepAlive);
    orderEvents.off("update", onUpdate);
  });
});
