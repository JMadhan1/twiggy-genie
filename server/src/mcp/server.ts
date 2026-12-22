// ===========================================================================
// Twiggy MCP server — remote, Streamable HTTP, authenticated per user.
// Mounted at POST/GET/DELETE /mcp. Works with Claude Desktop, Cursor and the
// MCP Inspector. Auth: a Bearer token (the same JWT the web app uses, or one
// from POST /api/eval/token) is required on every request and bound to the
// session at initialize time, so each MCP session acts as exactly one user.
// ===========================================================================

import { randomUUID } from "node:crypto";
import type { Request, Response } from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { tools } from "./tools.js";
import { outputShapes } from "./schemas.js";
import { RESOURCE_METADATA_URL } from "./oauth.js";
import { CARD_HTML, CARD_MIME, CARD_URI } from "./card.js";
import { bearerFromHeader, verifyToken } from "../lib/auth.js";
import { HttpError } from "../commerce/users.js";

interface Session {
  transport: StreamableHTTPServerTransport;
  userId: string;
}
const sessions = new Map<string, Session>();

const READ_ONLY = new Set(["search_restaurants", "get_menu", "view_cart", "track_order"]);
const CARD_TOOLS = new Set(["view_cart", "preview_order", "place_order", "track_order"]);

function buildServer(userId: string): McpServer {
  const server = new McpServer(
    { name: "twiggy-mcp", version: "1.0.0" },
    { capabilities: { tools: {}, resources: {} } },
  );

  server.registerResource(
    "order-card",
    CARD_URI,
    { title: "Twiggy order card", mimeType: CARD_MIME },
    async () => ({
      contents: [{ uri: CARD_URI, mimeType: CARD_MIME, text: CARD_HTML, _meta: { ui: { prefersBorder: false } } }],
    }),
  );

  for (const t of tools) {
    server.registerTool(
      t.name,
      {
        title: t.title,
        description: t.description,
        inputSchema: t.inputShape,
        outputSchema: z.looseObject(outputShapes[t.name]!),
        annotations: {
          readOnlyHint: READ_ONLY.has(t.name),
          destructiveHint: t.name === "place_order" || t.name === "cancel_order",
          openWorldHint: false,
        },
        // hosts that support MCP Apps draw the order card for these tools
        ...(CARD_TOOLS.has(t.name) ? { _meta: { ui: { resourceUri: CARD_URI } } } : {}),
      },
      async (args: Record<string, unknown>) => {
        try {
          const result = await t.handler(userId, args ?? {});
          return {
            content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
            structuredContent: (Array.isArray(result) ? { results: result } : result) as Record<string, unknown>,
          };
        } catch (e) {
          const msg = e instanceof HttpError ? e.message : (e as Error).message;
          return {
            content: [{ type: "text" as const, text: `Error: ${msg}` }],
            isError: true,
          };
        }
      },
    );
  }
  return server;
}

function authUserId(req: Request, res: Response): string | null {
  const token = bearerFromHeader(req.headers.authorization);
  const payload = token ? verifyToken(token) : null;
  if (!payload) {
    // tells OAuth-capable clients where to sign in
    res.setHeader("WWW-Authenticate", `Bearer resource_metadata="${RESOURCE_METADATA_URL}"`);
    res.status(401).json({
      jsonrpc: "2.0",
      error: { code: -32001, message: "Unauthorized: a valid Bearer token is required" },
      id: null,
    });
    return null;
  }
  return payload.userId;
}

/** POST /mcp — JSON-RPC: initialize, tools/list, tools/call, ... */
export async function handleMcpPost(req: Request, res: Response): Promise<void> {
  const userId = authUserId(req, res);
  if (!userId) return;

  const sessionId = req.headers["mcp-session-id"] as string | undefined;
  let transport: StreamableHTTPServerTransport;

  if (sessionId && sessions.has(sessionId)) {
    const session = sessions.get(sessionId)!;
    if (session.userId !== userId) {
      res.status(403).json({
        jsonrpc: "2.0",
        error: { code: -32003, message: "Session belongs to a different user" },
        id: null,
      });
      return;
    }
    transport = session.transport;
  } else if (sessionId) {
    // unknown session (for example after a restart): 404 tells the client to start a new one
    res.status(404).json({ jsonrpc: "2.0", error: { code: -32001, message: "Session not found" }, id: null });
    return;
  } else if (isInitializeRequest(req.body)) {
    transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      enableDnsRebindingProtection: false,
      onsessioninitialized: (sid) => {
        // oldest sessions make way, so abandoned clients cannot fill memory
        if (sessions.size >= 500) void sessions.values().next().value!.transport.close();
        sessions.set(sid, { transport, userId });
      },
    });
    transport.onclose = () => {
      if (transport.sessionId) sessions.delete(transport.sessionId);
    };
    const server = buildServer(userId);
    await server.connect(transport);
  } else {
    res.status(400).json({
      jsonrpc: "2.0",
      error: { code: -32000, message: "Bad Request: no valid session id, and not an initialize request" },
      id: null,
    });
    return;
  }

  await transport.handleRequest(req, res, req.body);
}

/** GET /mcp (server->client SSE stream) and DELETE /mcp (end session). */
export async function handleMcpSessionRequest(req: Request, res: Response): Promise<void> {
  const userId = authUserId(req, res);
  if (!userId) return;

  const sessionId = req.headers["mcp-session-id"] as string | undefined;
  if (!sessionId || !sessions.has(sessionId)) {
    res.status(sessionId ? 404 : 400).send("Invalid or missing session id");
    return;
  }
  const session = sessions.get(sessionId)!;
  if (session.userId !== userId) {
    res.status(403).send("Session belongs to a different user");
    return;
  }
  await session.transport.handleRequest(req, res);
}
