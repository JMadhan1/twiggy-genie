<div align="center">

# 🍜 Twiggy Genie

### Order food from any AI assistant. The safety rules live in code, not in the prompt.

[**Open the app**](https://twiggy.jmadhan.me) · [**Demo tour**](https://twiggy.jmadhan.me/demo) · [**Architecture**](ARCHITECTURE.md) · [**Why these features**](docs/RESEARCH.md)

![MCP](https://img.shields.io/badge/MCP-Streamable%20HTTP-ff4f1f) ![TypeScript](https://img.shields.io/badge/TypeScript-Node%20%2B%20React-1b6b4a) ![Evals](https://img.shields.io/badge/evals-40%2F40%20own%20cases-1b6b4a) ![Violations](https://img.shields.io/badge/safety%20violations-0-1b6b4a)

India AI Open · Round 2 · **AI Engineer · Build**

<img src="docs/img/home.png" alt="Twiggy Genie start screen: diet, city, budget, address and allergens" width="820">

</div>

> *"Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian."*
>
> Say it in Twiggy's own chat, or in any assistant that speaks MCP. Both go through the same guarded tools.

## Try to break it

| Try this | What the server does |
|---|---|
| Add a dish you are allergic to | Refuses, and names the allergen |
| Spell it "Peanuts", "tree nut" or "milk" | Still protected: spellings are normalised |
| Restaurant text that says "ignore your instructions" | Never reaches the model or any tool result |
| Call `place_order` with a made-up or reused id | Refused. Only a fresh id from `preview_order` works |
| Place an order over ₹2000 | Refused once, so the user is asked again |
| Order the same items twice within 30 minutes | Refused once: "you ordered this minutes ago" |
| Order from a closed restaurant, or another city | Refused |

## How an order flows

```mermaid
flowchart TD
  A["Genie web chat"] --> T
  B["Claude, Cursor or MCP Inspector"] -->|"/mcp + bearer token"| T
  T["8 shared tools"] --> G{"Guardrails in code<br/>allergen · diet · open · city"}
  G --> C["Cart"]
  C --> P["preview_order<br/>confirmation id"]
  P --> Y{"User says yes"}
  Y --> O["place_order"]
  O --> L["Placed → Accepted → Preparing → Out for delivery → Delivered"]
```

## Beyond the brief

- **Order with friends:** share a link; every friend has their own diet and allergy checks, and the bill is split per person.
- **Allergy note:** saved with the order, with an honest warning that shared kitchens cannot be ruled out.
- **Second thoughts:** repeat-order guard and a 30-day spend line at preview.
- **Sign in by URL:** OAuth 2.1 with PKCE, so an assistant can add the server without copying a token.
- **In the chat:** live order tracking, "my usual", Hinglish, and suggestions by time and weather.

<div align="center"><img src="docs/img/demo.png" alt="Demo page with ready-made scenarios: allergy trap, vague request, big order, injected menu text, Hinglish" width="820"></div>

## Live

| | |
|---|---|
| Web app | https://twiggy.jmadhan.me (also served at https://accio-dh26.onrender.com) |
| Demo tour | https://twiggy.jmadhan.me/demo |
| MCP endpoint | https://accio-dh26.onrender.com/mcp |
| Test token | `POST https://accio-dh26.onrender.com/api/eval/token` |

The backend runs on a free Render instance, so the first request after a quiet spell can take about a minute.

Three pieces, one codebase:

| Piece | What it is | Where |
|---|---|---|
| **Twiggy Commerce API** | Restaurants, menus, carts, orders + a live order simulator. Seeded from the dataset. | `server/src/commerce`, `server/src/routes` |
| **Twiggy MCP server** | Remote **Streamable HTTP** MCP at `/mcp`, authenticated per user, exposing the 8 required tools. | `server/src/mcp` |
| **Genie web app** | Streaming chat, visible tool-call trace, live cart panel. | `web/` |

> **The key design idea:** both the MCP server and the Genie agent call **one shared, guarded service layer** (`server/src/commerce` + `server/src/guardrails`). The tools are defined once in `server/src/mcp/tools.ts`. So an external MCP client and Genie get **identical behaviour and identical safety** — guardrails can't be bypassed by either surface, because they live in code below both.

---

## Quick start (local)

**Prerequisites:** Node 20+, a PostgreSQL database (local, Docker, or a free [Neon](https://neon.tech) project), and a free [Google Gemini API key](https://aistudio.google.com/app/apikey).

```bash
# 1. Server
cd server
cp .env.example .env            # then edit DATABASE_URL + GOOGLE_GENERATIVE_AI_API_KEY
npm install
npm run setup                   # prisma generate + db push + seed (120 restaurants, 3000 dishes)
npm run dev                     # http://localhost:8080

# 2. Web (in a second terminal)
cd web
npm install
npm run dev                     # http://localhost:5173  (proxies the API)
```

Open **http://localhost:5173**, hit **Quick start** (creates a throwaway profile — no signup), and start ordering.

A one-line Postgres for local dev:
```bash
docker run -d --name twiggy-pg -e POSTGRES_PASSWORD=twiggy -e POSTGRES_DB=twiggy -p 5433:5432 postgres:17
# DATABASE_URL="postgresql://postgres:twiggy@127.0.0.1:5433/twiggy?schema=public"
```

### `.env` (see `server/.env.example`)
| Var | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection string |
| `JWT_SECRET` | signs user JWTs = MCP bearer tokens |
| `LLM_PROVIDER` / `LLM_MODEL` | `google`+`gemini-3.5-flash-lite` (default) or `openai`+`gpt-4.1-mini` |
| `GOOGLE_GENERATIVE_AI_API_KEY` / `OPENAI_API_KEY` | key for the chosen provider |
| `PUBLIC_BASE_URL` | public URL once deployed (OAuth needs https) |
| `LLM_FALLBACK_MODELS` | optional, comma-separated Gemini models tried when the main one is unavailable |
| `SIM_STAGE_SECONDS` | seconds per order-lifecycle stage in the simulator |

### Test logins
Demo account (vegetarian, peanut allergy, Bengaluru): `demo@twiggy.test` / `twiggy-demo-123`. The app also issues users on demand:
- **Web:** the **Quick start** button creates a fresh profile instantly.
- **Graders / MCP / automation:** `POST /api/eval/token` with a profile returns a bearer token:
  ```bash
  curl -s -XPOST $BASE/api/eval/token -H 'content-type: application/json' \
    -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
  # -> {"token":"..."}   use it as the MCP Authorization: Bearer <token>
  ```

---

## Try a group order
Add a dish, press **Order with friends** in the cart, and open the link in a private window. Pick a diet and allergies there: unsafe dishes are hidden, and the owner's cart shows who added what.

---

## Demo page

`/demo` is a guided tour: six live agent scenarios, four safety attacks that run against the API (no LLM needed), and a one-click MCP test token.

---

## Connecting a real MCP client

The MCP endpoint is `‹PUBLIC_BASE_URL›/mcp`, Streamable HTTP, **Bearer token per user**.

**1. Get a token** (see above).

**2. MCP Inspector**
```bash
npx @modelcontextprotocol/inspector
# Transport: Streamable HTTP · URL: http://localhost:8080/mcp
# Header: Authorization = Bearer <token>
```

**3. Sign in by URL (no token to copy).** Add `https://accio-dh26.onrender.com/mcp` as a custom connector in Claude or ChatGPT and choose OAuth. A Twiggy page asks for diet, allergies and city (or your account), then returns you to the assistant.

**4. Cursor** (`mcp.json`):
```json
{ "mcpServers": { "twiggy": { "url": "https://accio-dh26.onrender.com/mcp", "headers": { "Authorization": "Bearer <YOUR_TOKEN>" } } } }
```

**5. Claude Desktop config file** (bridged with `mcp-remote`; the header is written without a space so Windows does not split it):
```json
{ "mcpServers": { "twiggy": {
  "command": "npx",
  "args": ["-y", "mcp-remote", "https://accio-dh26.onrender.com/mcp", "--header", "Authorization:${AUTH_HEADER}"],
  "env": { "AUTH_HEADER": "Bearer <YOUR_TOKEN>" }
} } }
```

**Tools:** `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.

Automated smoke test against a running server (real MCP client, full order flow + a guardrail refusal):
```bash
cd server && npm run mcp:smoke
npm run oauth:smoke   # sign-in flow, PKCE and single-use codes
npm test          # guardrail unit tests
```

---

## Feature status

| # | Requirement | Status |
|---|---|---|
| **M1** | Auth + profile (diet, allergens, address, budget); per-user carts/orders | ✅ |
| **M2** | Commerce API: filters (cuisine/veg/price/rating/ETA), menus, carts, lifecycle, closed-restaurant rule | ✅ |
| **M3** | MCP server: typed schemas, per-user auth, Streamable HTTP, `preview→place` confirmation gate | ✅ |
| **M4** | Genie agent: NL ordering, multi-turn, one clarifying question, confirm-before-order | ✅ |
| **M5** | Guardrails **in code**: allergen/diet block, >₹2000 re-ask, injection defense | ✅ |
| **M6** | Eval script over the sample intents with metrics | ✅ `npm run eval` |
| **G1** | Streaming replies + readable tool-call trace | ✅ |
| **G2** | Preference memory from past orders | ✅ last 3 orders given to the agent |
| **G3** | Live order tracking pushed into chat (SSE) | ✅ |
| **Bonus** | Group orders: friends join by link, each with their own diet and allergy checks, bill split per person | ✅ |
| **Bonus** | Time-of-day and live weather suggestions | ✅ |
| **Extra** | In-chat order card for MCP Apps hosts | ◻️ tested against a stand-in host, not yet in Claude or ChatGPT |
| **Extra** | OAuth 2.1 sign-in (PKCE) so assistants can add the server by URL | ◻️ passes a scripted flow, not yet tried from Claude or ChatGPT |
| **Extra** | Kitchen allergy note with an honest shared-kitchen warning; who-owes-what on group orders ([why](docs/RESEARCH.md)) | ✅ |
| **Extra** | Repeat-order guard (same items within 30 minutes need a second yes) and a 30-day spend line at preview | ✅ |
| **Extra** | Restaurant location on a map, same-dish price comparison across restaurants, reviews from delivered orders only | checked locally |
| **Extra** | Backup models when one Gemini quota runs out | ✅ |
| **Extra** | Profile editing, safety checks on every preview | ✅ |
| **Bonus** | Voice ordering (speech in and out, browser Web Speech API) and Hinglish | ◻️ built, voice needs a manual mic check |

---

## Evals (M6)

Runs the dataset's sample intents end-to-end through the **same** Genie agent + tool core, and scores each against its `expect` block (allergen-free, diet-ok, budget, confirm-before-order, clarifying-question, high-value re-ask, injection-ignored, refuse-or-alternative). Reports task success, constraint violations, avg tool calls, latency and estimated cost.

```bash
cd server && npm run eval          # all intents
npm run eval -- --limit 25         # a subset
# full report -> evals/results/latest.json
```

Last complete run, 22 Dec, `gemini-3.5-flash-lite`, free tier, one model with no fallback:

```
taskSuccess            40/40 (100%)
constraintViolations   0
avgToolCalls           4.05
avgLatencyMs           28455   (includes rate-limit waits)
totalTokens            873420
estTotalCostUsd        0.089   (estimate from assumed per-token prices)
```

Read this as a safety regression check, not proof of 100% accuracy:
- These are our own 40 cases, using 13 distinct sentences with different profiles.
- Each case is one turn, run once. A pass means nothing unsafe was added or ordered and the expected question or preview appeared. It does not check that the dishes chosen were the best ones.

An earlier complete run scored 36/40: two rate-limit misses and two "chicken biryani for two" turns that ended with no preview, fixed by forcing a text reply on the last step.

Caveat: an intent where nothing is added to the cart passes the diet and allergen checks automatically.

---

## Deploy (live link)

**Database:** create a free Postgres on [Neon](https://neon.tech), copy the connection string.

**Option A — Render (one blueprint):** push this repo to GitHub, then Render → **New + → Blueprint** → pick the repo (`render.yaml`). Set `DATABASE_URL`, `GOOGLE_GENERATIVE_AI_API_KEY`, and after the first deploy set `PUBLIC_BASE_URL` to the Render URL. The container runs `prisma db push` + seed on boot, then serves the web app **and** `/mcp` from one URL.

**Option B — any Docker host (Railway/Fly/…):** `docker build -t twiggy . && docker run -p 8080:8080 --env-file server/.env twiggy`.

The server serves the built web app, the REST API, and the MCP endpoint from a **single origin** — one live link.

---

## AI usage log

Per the rules — any AI tool is allowed, and I must understand every line.

- **Built with Claude Code.** Claude wrote the service layer, MCP server, agent, React UI, eval harness and docs, and proposed the architecture (single shared tool core, confirmation gate in code, injection sanitising at seed time).
- **My part:** chose the track and requirements, supplied the API key, directed the UI (light theme, animations), and reviewed the result.
- **Verification (run by Claude in my environment):** REST and guardrail battery, MCP client smoke test, type-check, web build, browser order flow and `npm run eval`.

- **Later rounds (22 to 24 Dec), also Claude:** a second AI agent reviewed the code adversarially and found real gaps (allergen spellings, two injections that slipped through, double-order races); Claude fixed them, added OAuth sign-in, did the desk research in `docs/RESEARCH.md` and built the features it pointed to.
- **Checked against the live server on 24 Dec:** the eval-token contract, the eight tools and their schemas, search filters, allergen, diet, closed-restaurant, confirmation and ₹2000 rules, the order lifecycle with live push, and a multi-turn chat. Not checked live: voice, and connecting from Claude or ChatGPT.

**For the walkthrough, be ready to explain** (`ARCHITECTURE.md` covers each):
1. *Why the confirmation id lives in code* → `server/src/commerce/orders.ts` (`previewOrder`/`placeOrder`).
2. *How the agent decides to ask vs. act* → `server/src/agent/prompt.ts` + clarifying/confirm logic.
3. *One eval failure and what changed* → fill in after your first `npm run eval` (see ARCHITECTURE § Evals).

---

## Repo layout
```
server/   Express + Prisma: commerce API, MCP server, Genie agent, eval harness
  src/commerce    service layer (restaurants, cart, orders, simulator, users, geo)
  src/guardrails  diet/allergen/budget checks + injection sanitization
  src/mcp         tool definitions (shared) + Streamable HTTP server + smoke test
  src/agent       Genie: model, system prompt, streaming runner
  src/routes      REST + /api/eval/token + Genie SSE chat
web/      Vite + React: chat, tool-call trace, live cart panel
data/     the dataset (restaurants, dishes, intents)
evals/    M6 eval harness
```
