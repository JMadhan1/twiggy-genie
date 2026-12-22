// OAuth 2.1 sign-in for assistants that add a server by URL (Claude, ChatGPT,
// Cursor). The MCP SDK handles metadata, client registration and PKCE; this file
// supplies the consent page and turns an approved code into the same per-user
// bearer token the rest of the app uses. Plain bearer tokens keep working.
import { randomUUID } from "node:crypto";
import express, { Router, type Response } from "express";
import jwt from "jsonwebtoken";
import { mcpAuthRouter } from "@modelcontextprotocol/sdk/server/auth/router.js";
import type { OAuthServerProvider } from "@modelcontextprotocol/sdk/server/auth/provider.js";
import { InvalidGrantError, InvalidClientMetadataError } from "@modelcontextprotocol/sdk/server/auth/errors.js";
import type { OAuthClientInformationFull } from "@modelcontextprotocol/sdk/shared/auth.js";
import { prisma } from "../db/client.js";
import { env } from "../lib/env.js";
import { signToken, verifyToken } from "../lib/auth.js";
import { tooManyAttempts } from "../lib/limiter.js";
import { createEvalUser, login, HttpError } from "../commerce/users.js";

// A DIFFERENT key from access tokens, so a code or form value can never be used as a bearer token.
const FLOW_SECRET = `${env.JWT_SECRET}:oauth-flow`;
const TOKEN_SECONDS = 30 * 24 * 3600;

interface Pending {
  clientId: string;
  redirectUri: string;
  challenge: string;
  state?: string;
}
interface Code extends Pending {
  userId: string;
  email: string;
  jti: string;
}

const sign = (data: object, expiresIn: "10m" | "5m") => jwt.sign(data, FLOW_SECRET, { expiresIn });
function open<T>(token: string): T {
  try {
    return jwt.verify(token, FLOW_SECRET) as T;
  } catch {
    throw new InvalidGrantError("This sign-in has expired. Start again from your assistant.");
  }
}

const usedCodes = new Set<string>();

/** Web links, loopback and app schemes only. Never a scheme that runs script. */
export function safeRedirect(uri: string): boolean {
  try {
    const u = new URL(uri);
    if (["javascript:", "data:", "vbscript:", "file:", "blob:"].includes(u.protocol)) return false;
    return u.protocol !== "http:" || ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  } catch {
    return false;
  }
}

const provider: OAuthServerProvider = {
  clientsStore: {
    async getClient(clientId) {
      const row = await prisma.oAuthClient.findUnique({ where: { id: clientId } });
      return row ? (row.data as unknown as OAuthClientInformationFull) : undefined;
    },
    async registerClient(client) {
      if (!client.redirect_uris.every((u) => safeRedirect(String(u)))) {
        throw new InvalidClientMetadataError("redirect_uris must be https, loopback or an app scheme");
      }
      const full = { client_id: randomUUID(), ...client } as OAuthClientInformationFull;
      await prisma.oAuthClient.create({ data: { id: full.client_id, data: full as unknown as object } });
      return full;
    },
  },

  async authorize(client, params, res) {
    const pending: Pending = {
      clientId: client.client_id,
      redirectUri: params.redirectUri,
      challenge: params.codeChallenge,
      state: params.state,
    };
    sendConsent(res, client.client_name ?? "An assistant", params.redirectUri, sign(pending, "10m"));
  },

  async challengeForAuthorizationCode(client, authorizationCode) {
    const code = open<Code>(authorizationCode);
    if (code.clientId !== client.client_id) throw new InvalidGrantError("Code was issued to another client");
    return code.challenge;
  },

  async exchangeAuthorizationCode(client, authorizationCode, _verifier, redirectUri) {
    const code = open<Code>(authorizationCode);
    if (code.clientId !== client.client_id || (redirectUri && redirectUri !== code.redirectUri)) {
      throw new InvalidGrantError("Code does not match this request");
    }
    if (usedCodes.has(code.jti)) throw new InvalidGrantError("Code was already used");
    usedCodes.add(code.jti);
    setTimeout(() => usedCodes.delete(code.jti), 6 * 60_000).unref();
    return {
      access_token: signToken({ userId: code.userId, email: code.email }),
      token_type: "bearer",
      expires_in: TOKEN_SECONDS,
    };
  },

  async exchangeRefreshToken() {
    throw new InvalidGrantError("Sign in again to get a new token");
  },

  async verifyAccessToken(token) {
    const p = verifyToken(token);
    if (!p) throw new InvalidGrantError("Invalid token");
    return { token, clientId: "twiggy", scopes: [], extra: { userId: p.userId } };
  },
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const ALLERGENS = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"];
const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];

function sendConsent(res: Response, clientName: string, redirectUri: string, request: string, error = "") {
  const to = new URL(redirectUri);
  res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'");
  res.setHeader("Cache-Control", "no-store");
  res.status(error ? 401 : 200).type("html").send(`<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Connect to Twiggy</title><style>
:root{color-scheme:light}*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:16px;background:#f6f8f4;color:#13231b;font:15px/1.5 system-ui,"Segoe UI",sans-serif}
main{width:min(420px,100%);background:#fff;border-radius:26px;border-top:6px solid #ff4f1f;padding:26px;box-shadow:0 30px 60px -35px rgba(19,35,27,.4)}
h1{margin:0 0 4px;font-size:24px}p{margin:0 0 14px;color:#5b6b62}
label{display:block;font-weight:700;font-size:13px;margin:12px 0 5px}
input,select{width:100%;padding:11px 13px;border:1.5px solid #e2e8e0;border-radius:12px;font:inherit;background:#fff}
fieldset{border:0;padding:0;margin:0;display:flex;flex-wrap:wrap;gap:6px}
fieldset label{margin:0;font-weight:500;border:1.5px solid #e2e8e0;border-radius:99px;padding:4px 11px}
fieldset input{width:auto;margin-right:5px}
button{width:100%;margin-top:16px;border:0;border-radius:99px;padding:13px;font:700 15px system-ui;background:#ff4f1f;color:#fff;cursor:pointer}
details{margin-top:18px;border-top:1px solid #e2e8e0;padding-top:14px}summary{cursor:pointer;font-weight:700}
.err{color:#c81e4a;font-weight:700}
</style></head><body><main>
<h1>Connect ${esc(clientName)}</h1>
<p>It will be able to search food, fill your cart and, after you confirm, order. It returns you to <b>${esc(to.host || to.protocol)}</b>.</p>
${error ? `<p class="err" role="alert">${esc(error)}</p>` : ""}
<form method="post" action="/oauth/consent">
<input type="hidden" name="request" value="${esc(request)}"><input type="hidden" name="mode" value="new">
<label for="diet">Your diet</label>
<select id="diet" name="diet"><option value="veg">Veg</option><option value="eggetarian">Eggetarian</option><option value="nonveg">Non-veg</option><option value="jain">Jain</option></select>
<label>Allergies</label>
<fieldset>${ALLERGENS.map((a) => `<label><input type="checkbox" name="allergens" value="${a}">${a.replace("_", " ")}</label>`).join("")}</fieldset>
<label for="city">City</label><select id="city" name="city">${CITIES.map((c) => `<option>${c}</option>`).join("")}</select>
<label for="budget">Budget ₹</label><input id="budget" name="budget" type="number" min="100" value="500">
<button>Allow access</button>
</form>
<details><summary>Use my Twiggy account instead</summary>
<form method="post" action="/oauth/consent">
<input type="hidden" name="request" value="${esc(request)}"><input type="hidden" name="mode" value="login">
<label for="email">Email</label><input id="email" name="email" type="email" required autocomplete="username">
<label for="password">Password</label><input id="password" name="password" type="password" required autocomplete="current-password">
<button>Sign in and allow</button>
</form></details>
</main></body></html>`);
}

export const oauthRouter = Router();

oauthRouter.post("/oauth/consent", express.urlencoded({ extended: false }), async (req, res) => {
  const body = req.body as Record<string, string | string[] | undefined>;
  const text = (k: string) => (typeof body[k] === "string" ? (body[k] as string) : "");
  const pending = open<Pending>(text("request"));
  const client = await provider.clientsStore.getClient(pending.clientId);
  if (!client) throw new HttpError(400, "Unknown client. Start again from your assistant.");

  let token: string;
  try {
    if (text("mode") === "login") {
      if (tooManyAttempts(`${req.ip}:${text("email").toLowerCase()}`)) throw new HttpError(429, "Too many attempts. Try again in 10 minutes.");
      token = (await login(text("email"), text("password"))).token;
    } else {
      const allergens = ([] as string[]).concat(body.allergens ?? []);
      token = (await createEvalUser({ diet: text("diet"), city: text("city"), budget: Number(text("budget")) || 500, allergens })).token;
    }
  } catch (e) {
    const fresh = sign({ clientId: pending.clientId, redirectUri: pending.redirectUri, challenge: pending.challenge, state: pending.state }, "10m");
    sendConsent(res, client.client_name ?? "An assistant", pending.redirectUri, fresh, (e as Error).message);
    return;
  }

  const user = verifyToken(token)!;
  const code: Code = {
    clientId: pending.clientId, redirectUri: pending.redirectUri, challenge: pending.challenge,
    userId: user.userId, email: user.email, jti: randomUUID(),
  };
  const to = new URL(pending.redirectUri);
  to.searchParams.set("code", sign(code, "5m"));
  if (pending.state) to.searchParams.set("state", pending.state);
  res.redirect(302, to.href);
});

/** Where a client learns how to sign in; sent with every 401 from /mcp. */
export const RESOURCE_METADATA_URL = `${env.PUBLIC_BASE_URL}/.well-known/oauth-protected-resource/mcp`;

oauthRouter.use(
  mcpAuthRouter({
    provider,
    issuerUrl: new URL(env.PUBLIC_BASE_URL),
    resourceServerUrl: new URL(`${env.PUBLIC_BASE_URL}/mcp`),
    resourceName: "Twiggy Genie",
  }),
);
