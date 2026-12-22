// Signs in the way an assistant does: discover, register, consent, exchange, call a tool.
import { createHash, randomBytes } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const BASE = process.env.MCP_BASE ?? "http://localhost:8080";
let fail = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : " :: " + detail}`);
  if (!ok) fail++;
};
const form = (body: Record<string, string>) => ({
  method: "POST", redirect: "manual" as const,
  headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body),
});

const unauth = await fetch(`${BASE}/mcp`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
const metaUrl = /resource_metadata="([^"]+)"/.exec(unauth.headers.get("www-authenticate") ?? "")?.[1];
check("401 points to the resource metadata", unauth.status === 401 && !!metaUrl);
const resource = (await (await fetch(metaUrl!)).json()) as { authorization_servers: string[] };
const server = (await (await fetch(new URL("/.well-known/oauth-authorization-server", resource.authorization_servers[0]))).json()) as Record<string, string>;
check("authorization server metadata is published", !!server.registration_endpoint && !!server.token_endpoint);

const redirect = "http://localhost:9999/callback";
const register = (uri: string) => fetch(server.registration_endpoint!, {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ client_name: "smoke", redirect_uris: [uri], token_endpoint_auth_method: "none" }),
});
check("a script redirect is refused at registration", (await register("javascript:alert(1)")).status === 400);
const { client_id } = (await (await register(redirect)).json()) as { client_id: string };
check("client registers itself", !!client_id);

const verifier = randomBytes(32).toString("base64url");
const url = new URL(server.authorization_endpoint!);
url.search = new URLSearchParams({
  response_type: "code", client_id, redirect_uri: redirect, state: "s1",
  code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
}).toString();
const page = await (await fetch(url)).text();
const request = /name="request" value="([^"]+)"/.exec(page)?.[1] ?? "";
check("consent page is shown", !!request);
const sneaky = await fetch(`${BASE}/api/cart`, { headers: { Authorization: `Bearer ${request}` } });
check("a sign-in form value is not a bearer token", sneaky.status === 401, String(sneaky.status));

const consent = await fetch(`${BASE}/oauth/consent`, form({ request, mode: "new", diet: "veg", city: "Bengaluru", budget: "500", allergens: "peanut" }));
const back = new URL(consent.headers.get("location") ?? "http://x");
const code = back.searchParams.get("code") ?? "";
check("approval returns a code and the state", !!code && back.searchParams.get("state") === "s1", String(consent.status));

const exchange = (v: string) => fetch(server.token_endpoint!, form({ grant_type: "authorization_code", client_id, code, code_verifier: v, redirect_uri: redirect }));
check("wrong PKCE verifier is refused", (await exchange("x".repeat(43))).status === 400);
const { access_token } = (await (await exchange(verifier)).json()) as { access_token: string };
check("code exchanges for a token", !!access_token);
check("a code works only once", (await exchange(verifier)).status === 400);

const client = new Client({ name: "oauth-smoke", version: "1.0.0" });
await client.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${access_token}` } } }));
check("the token works on /mcp", (await client.listTools()).tools.length === 8);
await client.close();
console.log(`\nOAUTH SMOKE: ${fail ? fail + " failed" : "all passed"}\n`);
process.exit(fail ? 1 : 0);
