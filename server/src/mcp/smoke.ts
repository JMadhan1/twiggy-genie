// MCP smoke test — connects to the running server as a REAL MCP client over
// Streamable HTTP with a bearer token, lists tools, runs a full order flow, and
// checks that a guardrail refusal surfaces as a tool error.
//
//   (server must be running)  npx tsx src/mcp/smoke.ts
//   base URL defaults to http://127.0.0.1:8080  (override: MCP_BASE=... )

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const BASE = process.env.MCP_BASE ?? "http://127.0.0.1:8080";
let pass = 0;
let fail = 0;
function check(desc: string, ok: boolean, detail = "") {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${desc}${ok ? "" : " :: " + detail}`);
  ok ? pass++ : fail++;
}

function parse(result: { content?: { type: string; text?: string }[]; isError?: boolean }) {
  const text = result.content?.find((c) => c.type === "text")?.text ?? "{}";
  let json: unknown = {};
  try {
    json = JSON.parse(text);
  } catch {
    /* leave as text */
  }
  return { json: json as Record<string, unknown>, text, isError: !!result.isError };
}

async function main() {
  // 1. get a bearer token (veg + peanut allergy) via the eval endpoint
  const tokRes = await fetch(`${BASE}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 }),
  });
  const { token } = (await tokRes.json()) as { token: string };
  check("obtained MCP bearer token via /api/eval/token", !!token);

  // 2. connect as a real MCP client over Streamable HTTP
  const transport = new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  const client = new Client({ name: "twiggy-smoke", version: "1.0.0" });
  await client.connect(transport);
  check("connected + initialized MCP session", true);

  // 3. tools/list
  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name).sort();
  const expected = [
    "add_to_cart", "cancel_order", "get_menu", "place_order",
    "preview_order", "search_restaurants", "track_order", "view_cart",
  ];
  check(`tools/list returns all 8 tools (${names.length})`, expected.every((n) => names.includes(n)), names.join(","));

  check("every tool declares an output schema", tools.every((t) => !!t.outputSchema));
  const card = await client.readResource({ uri: "ui://twiggy/order-card.html" });
  check("in-chat order card resource is served", card.contents[0]?.mimeType === "text/html;profile=mcp-app");

  // 4. search
  const search = parse(await client.callTool({
    name: "search_restaurants",
    arguments: { maxPrice: 300, maxEtaMinutes: 120, limit: 3 },
  }) as never);
  const results = (search.json as unknown as { id: string }[]) ?? [];
  check("search_restaurants returns results", Array.isArray(results) && results.length > 0);
  const restaurantId = (results[0] as { id: string })?.id ?? "R001";

  // 5. get_menu (safe only) -> pick a dish
  const menu = parse(await client.callTool({
    name: "get_menu",
    arguments: { restaurantId, safeOnly: true },
  }) as never);
  const dishes = (menu.json.dishes as { id: string; name: string }[]) ?? [];
  check("get_menu returns safe dishes", dishes.length > 0);
  const dishId = dishes[0]?.id ?? "D0009";

  // 6. add_to_cart (safe)
  const add = parse(await client.callTool({ name: "add_to_cart", arguments: { dishId, qty: 1 } }) as never);
  check("add_to_cart (safe) succeeds", add.json.empty === false && !add.isError);

  // 7. GUARDRAIL over MCP: add a nonveg dish -> tool error
  const bad = parse(await client.callTool({ name: "add_to_cart", arguments: { dishId: "D0002" } }) as never);
  check("add_to_cart (nonveg) refused over MCP", bad.isError === true, bad.text);

  // 8. view_cart
  const cart = parse(await client.callTool({ name: "view_cart", arguments: {} }) as never);
  check("view_cart shows the item", (cart.json.items as unknown[])?.length === 1);

  // 9. preview_order -> confirmationId
  const preview = parse(await client.callTool({ name: "preview_order", arguments: {} }) as never);
  const confirmationId = preview.json.confirmationId as string;
  check("preview_order returns confirmationId", !!confirmationId);

  // 10. place_order WITHOUT a valid confirmation -> error
  const badPlace = parse(await client.callTool({ name: "place_order", arguments: { confirmationId: "nope" } }) as never);
  check("place_order with bad confirmation refused", badPlace.isError === true);

  // 11. place_order WITH valid confirmation -> success
  const place = parse(await client.callTool({ name: "place_order", arguments: { confirmationId } }) as never);
  check("place_order with valid confirmation succeeds", place.json.status === "PLACED", place.text);
  const orderId = place.json.orderId as string;

  // 12. track_order
  const track = parse(await client.callTool({ name: "track_order", arguments: { orderId } }) as never);
  check("track_order returns a status", typeof track.json.status === "string");

  // 13. GUARDRAIL: over ₹2000 the first place_order is refused so the user is asked again
  const big = [...(menu.json.dishes as { id: string; price: number }[])].sort((a, b) => b.price - a.price)[0]!;
  await client.callTool({ name: "add_to_cart", arguments: { dishId: big.id, qty: Math.ceil(2100 / big.price) } });
  const bigPreview = parse(await client.callTool({ name: "preview_order", arguments: {} }) as never);
  const bigId = bigPreview.json.confirmationId as string;
  const first = parse(await client.callTool({ name: "place_order", arguments: { confirmationId: bigId } }) as never);
  check("high-value order is refused the first time", first.isError && /over ₹2000.*confirm again/.test(first.text), first.text);
  const second = parse(await client.callTool({ name: "place_order", arguments: { confirmationId: bigId } }) as never);
  check("high-value order places after the second confirmation", second.json.status === "PLACED", second.text);

  // 14. group order: each friend's own allergies are enforced
  await client.callTool({ name: "add_to_cart", arguments: { dishId, qty: 1 } });
  const json = { "Content-Type": "application/json" };
  const share = await fetch(`${BASE}/api/group`, { method: "POST", headers: { ...json, Authorization: `Bearer ${token}` } });
  const { code } = (await share.json()) as { code: string };
  const all = parse(await client.callTool({ name: "get_menu", arguments: { restaurantId } }) as never)
    .json.dishes as { id: string; allergens: string[] }[];
  const risky = all.find((d) => d.allergens.length > 0);
  if (risky) {
    const r = await fetch(`${BASE}/api/group/${code}/items`, {
      method: "POST", headers: json,
      body: JSON.stringify({ name: "Asha", diet: "nonveg", allergens: risky.allergens, dishId: risky.id, qty: 1 }),
    });
    check("group: a friend's allergen is refused", r.status === 422, String(r.status));
  }
  const view = await fetch(`${BASE}/api/group/${code}?diet=veg&allergens=`);
  const seen = await view.text();
  check("group: page hides the owner's address and email", view.ok && !/twiggy\.local|deliveryAddress|addressLine/.test(seen));

  await client.close();
  console.log(`\nMCP SMOKE: ${pass} passed, ${fail} failed\n`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error("smoke failed:", e);
  process.exit(1);
});
