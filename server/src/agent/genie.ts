import { streamText, stepCountIs, tool, type ModelMessage, type ToolSet } from "ai";
import { z } from "zod";
import { getModel } from "./model.js";
import { buildSystemPrompt } from "./prompt.js";
import { tools as coreTools, agentExtraTools } from "../mcp/tools.js";
import { getUser, toProfile, HttpError } from "../commerce/users.js";
import { getCartView } from "../commerce/cart.js";
import { getPendingConfirmation, listOrders } from "../commerce/orders.js";

export interface GenieMessage {
  role: "user" | "assistant";
  content: string;
}

export type GenieEvent =
  | { type: "text"; delta: string }
  | { type: "tool-call"; toolName: string; args: unknown }
  | { type: "tool-result"; toolName: string; result: unknown; isError: boolean }
  | { type: "done"; text: string; toolCalls: number; usage: GenieUsage }
  | { type: "error"; message: string };

export interface GenieUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface GenieResult {
  text: string;
  trace: { name: string; args: unknown; result: unknown; isError: boolean }[];
  usage: GenieUsage;
  steps: number;
}

const MAX_STEPS = 12;

export async function runGenie(opts: {
  userId: string;
  messages: GenieMessage[];
  onEvent?: (e: GenieEvent) => void;
}): Promise<GenieResult> {
  const { userId, messages, onEvent } = opts;
  const profile = toProfile(await getUser(userId));
  // Chat history is plain text, so give the model the server's current state:
  // without it, a follow-up "yes" or "make it two" has no dish or confirmation ids.
  const [cart, pending, past] = await Promise.all([
    getCartView(userId),
    getPendingConfirmation(userId),
    listOrders(userId, 3),
  ]);
  const system = `${buildSystemPrompt(profile)}

## Current server state (trusted)
Cart: ${JSON.stringify(cart.items.map((i) => ({ dishId: i.dishId, name: i.name, qty: i.qty, ...(i.guest ? { for: i.guest } : {}) })))} (total ₹${cart.total})
Pending confirmation id the user has been shown: ${pending ?? "none"}
If the user's latest message agrees to that preview, call place_order with that id. Do not preview again.
Past orders, newest first (for "my usual" or "same as last time"): ${JSON.stringify(
    past.map((o) => ({ restaurantId: o.restaurantId, restaurant: o.restaurantName, items: o.items.map((i) => ({ dishId: i.dishId, name: i.name, qty: i.qty })) })),
  )}`;
  // Confirmations minted during THIS turn: the user cannot have seen them yet.
  const previewedThisTurn = new Set<string>();
  // High-value ids already refused this turn: the second yes must come from the user.
  const askedAgainThisTurn = new Set<string>();
  const trace: GenieResult["trace"] = [];

  // Wrap every core + agent-only tool for the AI SDK. Each execute emits trace
  // events and converts guardrail errors into structured results the model can
  // reason about (so it recovers instead of crashing).
  const aiTools: ToolSet = {};
  for (const t of [...coreTools, ...agentExtraTools]) {
    aiTools[t.name] = tool({
      description: t.description,
      inputSchema: z.object(t.inputShape),
      execute: async (args: Record<string, unknown>) => {
        onEvent?.({ type: "tool-call", toolName: t.name, args });
        try {
          // CODE GATE: preview and place can never happen in the same turn.
          if (t.name === "place_order" && previewedThisTurn.has(String(args.confirmationId))) {
            throw new HttpError(409, "The user has not seen this preview yet. Show it and wait for their yes.");
          }
          if (t.name === "place_order" && askedAgainThisTurn.has(String(args.confirmationId))) {
            throw new HttpError(409, "Ask the user to confirm again, and wait for their reply.");
          }
          const result = await t.handler(userId, args ?? {});
          if (t.name === "preview_order") {
            previewedThisTurn.add((result as { confirmationId: string }).confirmationId);
          }
          onEvent?.({ type: "tool-result", toolName: t.name, result, isError: false });
          trace.push({ name: t.name, args, result, isError: false });
          return result;
        } catch (e) {
          const message = e instanceof HttpError ? e.message : (e as Error).message;
          if (t.name === "place_order" && /Ask the user to confirm again/.test(message)) {
            askedAgainThisTurn.add(String(args.confirmationId));
          }
          const errResult = { ok: false, error: message };
          onEvent?.({ type: "tool-result", toolName: t.name, result: errResult, isError: true });
          trace.push({ name: t.name, args, result: errResult, isError: true });
          return errResult;
        }
      },
    });
  }

  const modelMessages: ModelMessage[] = messages.map((m) => ({
    role: m.role,
    content: m.content,
  }));

  let fullText = "";
  let usage: GenieUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
  let steps = 0;

  // streamText reports failures here and just ends the text stream, so keep them
  let streamError: unknown;
  try {
    const result = streamText({
      onError: ({ error }) => { streamError = error; },
      maxRetries: 1,
      model: getModel(),
      system,
      messages: modelMessages,
      tools: aiTools,
      stopWhen: stepCountIs(MAX_STEPS),
      // Never run out of steps silently: the last one must answer in words.
      prepareStep: ({ stepNumber }) => (stepNumber === MAX_STEPS - 1 ? { toolChoice: "none" } : {}),
    });

    for await (const delta of result.textStream) {
      fullText += delta;
      onEvent?.({ type: "text", delta });
    }
    if (streamError) throw streamError;

    // A silent turn helps nobody: say what happened and what to do next.
    if (!fullText.trim()) {
      const refused = [...trace].reverse().find((t) => t.isError);
      fullText = refused
        ? `I couldn't do that: ${(refused.result as { error: string }).error} Want me to suggest something else?`
        : "I didn't find a safe match for that. Could you tell me another dish or cuisine you'd like?";
      onEvent?.({ type: "text", delta: fullText });
    }

    const finalUsage = await result.usage;
    usage = normalizeUsage(finalUsage);
    steps = (await result.steps).length;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    onEvent?.({ type: "error", message });
    throw e;
  }

  onEvent?.({ type: "done", text: fullText, toolCalls: trace.length, usage });
  return { text: fullText, trace, usage, steps };
}

function normalizeUsage(u: unknown): GenieUsage {
  const anyU = (u ?? {}) as Record<string, number | undefined>;
  const inputTokens = anyU.inputTokens ?? anyU.promptTokens ?? 0;
  const outputTokens = anyU.outputTokens ?? anyU.completionTokens ?? 0;
  const totalTokens = anyU.totalTokens ?? inputTokens + outputTokens;
  return { inputTokens, outputTokens, totalTokens };
}
