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
import { tools } from "./tools.js";
import { bearerFromHeader, verifyToken } from "../lib/auth.js";
import { HttpError } from "../commerce/users.js";

interface Session {
  transport: StreamableHTTPServerTransport;
  userId: string;
}
const sessions = new Map<string, Session>();

function buildServer(userId: string): McpServer {
  const server = new McpServer(
    { name: "twiggy-mcp", version: "1.0.0" },
    { capabilities: { tools: {} } },
  );

  for (const t of tools) {
    server.registerTool(
      t.name,
      { title: t.title, description: t.description, inputSchema: t.inputShape },
      async (args: Record<string, unknown>) => {
        try {
          const result = await t.handler(userId, args ?? {});
          return {
            content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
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
  } else if (!sessionId && isInitializeRequest(req.body)) {
    transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      enableDnsRebindingProtection: false,
      onsessioninitialized: (sid) => {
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
    res.status(400).send("Invalid or missing session id");
    return;
  }
  const session = sessions.get(sessionId)!;
  if (session.userId !== userId) {
    res.status(403).send("Session belongs to a different user");
    return;
  }
  await session.transport.handleRequest(req, res);
}
