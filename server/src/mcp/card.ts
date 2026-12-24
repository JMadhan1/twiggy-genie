// The order card that MCP Apps hosts draw inside the chat (spec 2026-01-26).
// Plain HTML with no external requests. Every value is set with textContent, so
// restaurant or dish text can never become markup.
export const CARD_URI = "ui://twiggy/order-card.html";
export const CARD_MIME = "text/html;profile=mcp-app";

export const CARD_HTML = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Twiggy order</title><style>
:root{color-scheme:light}
*{box-sizing:border-box}
body{margin:0;padding:10px;font:14px/1.45 system-ui,"Segoe UI",sans-serif;background:transparent;color:#13231b}
#card{background:#fff;border:1px solid #e2e8e0;border-top:6px solid #ff4f1f;border-radius:20px;padding:16px;max-width:440px}
h1{font-size:18px;margin:0 0 2px}
.sub{color:#5b6b62;font-size:12.5px;margin-bottom:10px}
.row{display:flex;justify-content:space-between;gap:12px;padding:8px 0;border-bottom:1px dashed #e2e8e0}
.total{font-size:19px;font-weight:800;border:0}
ul{list-style:none;display:flex;flex-wrap:wrap;gap:6px;padding:0;margin:8px 0}
li{background:#dcf4e8;color:#0c6b4b;border-radius:99px;padding:3px 10px;font-size:12px;font-weight:700}
li.warn{background:#fff0d6;color:#8a4b00}
button{margin-top:8px;border:0;border-radius:99px;padding:10px 20px;font:700 14px system-ui;background:#ff4f1f;color:#fff;cursor:pointer}
button:disabled{opacity:.5;cursor:default}
</style></head><body><div id="card" role="region" aria-label="Twiggy order">Waiting for your order…</div>
<script>
(function(){
  var card = document.getElementById("card"), nextId = 2;
  function post(msg){ msg.jsonrpc = "2.0"; window.parent.postMessage(msg, "*"); }
  function el(tag, text, cls){ var n = document.createElement(tag); if (text !== undefined) n.textContent = text; if (cls) n.className = cls; return n; }
  function size(){ post({ method: "ui/notifications/size-changed", params: { width: document.body.scrollWidth, height: document.body.scrollHeight } }); }

  function draw(d){
    if (!d || !d.items) return;
    var title = d.status ? "Order " + d.status.replace(/_/g, " ").toLowerCase() : d.confirmationId ? "Check before you order" : "Your cart";
    card.textContent = "";
    card.appendChild(el("h1", title));
    card.appendChild(el("div", (d.restaurantName || "") + (d.etaMinutes ? " · " + d.etaMinutes + " min" : ""), "sub"));
    d.items.forEach(function(i){
      var r = el("div", undefined, "row");
      r.appendChild(el("span", i.qty + " × " + i.name + (i.guest ? " (for " + i.guest + ")" : "")));
      r.appendChild(el("b", "₹" + i.qty * i.unitPrice));
      card.appendChild(r);
    });
    var t = el("div", undefined, "row total"); t.appendChild(el("span", "Total")); t.appendChild(el("span", "₹" + d.total)); card.appendChild(t);
    (d.split || []).forEach(function(s){ card.appendChild(el("div", s.who + " pays ₹" + s.amount, "sub")); });
    if (d.kitchenNote) card.appendChild(el("div", "Kitchen note: " + d.kitchenNote, "sub"));
    if (d.allergyCaveat) card.appendChild(el("div", d.allergyCaveat, "sub"));
    if (d.deliveryAddress) card.appendChild(el("div", "Deliver to " + d.deliveryAddress, "sub"));
    if (d.confirmationId) {
      var u = el("ul");
      u.appendChild(el("li", "✓ Diet and allergens checked"));
      u.appendChild(el("li", "✓ Restaurant open"));
      u.appendChild(el("li", "✓ Not ordered yet"));
      if (d.repeatOf) u.appendChild(el("li", "You ordered this " + d.repeatOf.minutesAgo + " min ago", "warn"));
      if (d.spentLast30Days) u.appendChild(el("li", "With this: ₹" + (d.spentLast30Days + d.total) + " in 30 days"));
      if (d.needsHighValueConfirm) u.appendChild(el("li", "Over ₹2000: you will be asked twice", "warn"));
      card.appendChild(u);
      var b = el("button", "Yes, place this order");
      b.onclick = function(){
        b.disabled = true;
        post({ id: nextId++, method: "ui/message", params: { role: "user", content: { type: "text", text: "Yes, place this order (₹" + d.total + ")." } } });
      };
      card.appendChild(b);
    }
    size();
  }

  window.addEventListener("message", function(e){
    if (e.source !== window.parent) return;
    var m = e.data;
    if (!m || m.jsonrpc !== "2.0") return;
    if (m.id === 1 && m.result) { post({ method: "ui/notifications/initialized", params: {} }); size(); }
    else if (m.method === "ui/notifications/tool-result") draw(m.params.structuredContent);
    else if (m.id !== undefined && (m.method === "ping" || m.method === "ui/resource-teardown")) post({ id: m.id, result: {} });
  });
  post({ id: 1, method: "ui/initialize", params: { protocolVersion: "2026-01-26", appInfo: { name: "twiggy-order-card", version: "1.0.0" }, appCapabilities: {} } });
})();
</script></body></html>`;
