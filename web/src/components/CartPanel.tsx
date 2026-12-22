import type { CartView, OrderView } from "../lib/api.ts";

const FLOW = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];

export function CartPanel({ cart, order }: { cart: CartView | null; order: OrderView | null }) {
  return (
    <div className="cart-col">
      <h3>🛒 Cart</h3>
      <div className="cart-body">
        {!cart || cart.empty ? (
          <div className="cart-empty">Your cart is empty.<br />Ask Genie to find you something!</div>
        ) : (
          <>
            <div className="cart-rest">from <b>{cart.restaurantName}</b></div>
            {cart.items.map((it) => (
              <div className="cart-item" key={it.dishId}>
                <span><span className="q">{it.qty}×</span> {it.name}</span>
                <span>₹{it.lineTotal}</span>
              </div>
            ))}
          </>
        )}
        {order && (
          <div className="order-card">
            <div className="status">
              {order.status === "DELIVERED" ? "✅ Delivered" : order.status === "CANCELLED" ? "❌ Cancelled" : `🛵 ${order.status.replace(/_/g, " ")}`}
            </div>
            <div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 4 }}>
              {order.restaurantName} · ₹{order.total} · ETA {order.etaMinutes}m
            </div>
            {order.status !== "CANCELLED" && (
              <div className="steps">
                {FLOW.map((s) => (
                  <div key={s} className={`step ${FLOW.indexOf(order.status) >= FLOW.indexOf(s) ? "on" : ""}`} title={s} />
                ))}
              </div>
            )}
          </div>
        )}
      </div>
      {cart && !cart.empty && (
        <div className="cart-foot">
          <div className="cart-total"><span>Total</span><span>₹{cart.total}</span></div>
          {cart.etaMinutes != null && <div className="cart-eta">Delivery in ~{cart.etaMinutes} min</div>}
          {cart.needsHighValueConfirm && <div className="warn">⚠ High-value order (over ₹2000) — Genie will double-check.</div>}
        </div>
      )}
    </div>
  );
}
