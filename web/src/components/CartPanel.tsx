import type { CartView, OrderView } from "../lib/api.ts";
import { CountUp } from "../lib/ui.tsx";
import { Icon, foodFor, photo } from "../lib/art.tsx";

const FLOW = [
  { id: "PLACED", icon: "receipt", label: "Placed" },
  { id: "ACCEPTED", icon: "check", label: "Accepted" },
  { id: "PREPARING", icon: "spark", label: "Cooking" },
  { id: "OUT_FOR_DELIVERY", icon: "bike", label: "On the way" },
  { id: "DELIVERED", icon: "star", label: "Delivered" },
];

interface Props {
  cart: CartView | null;
  order: OrderView | null;
  open: boolean;
  onClose: () => void;
  onQty: (dishId: string, qty: number) => void;
}

export function CartPanel({ cart, order, open, onClose, onQty }: Props) {
  const stage = order ? FLOW.findIndex((s) => s.id === order.status) : -1;
  return (
    <aside className={`cart-col ${open ? "open" : ""}`}>
      <header className="cart-head">
        <h3>Your cart</h3>
        <button className="icon close" onClick={onClose} aria-label="Close cart"><Icon name="close" /></button>
      </header>

      <div className="cart-body">
        {!cart || cart.empty ? (
          <div className="cart-empty"><img src={photo("thali", 240)} alt="" /><b>Your plate is empty</b>Ask Genie for something tasty.</div>
        ) : (
          <>
            <div className="cart-rest">from <b>{cart.restaurantName}</b></div>
            {cart.items.map((it) => (
              <div className="cart-item" key={it.dishId}>
                <img src={photo(foodFor(it.name), 120)} alt="" />
                <div className="name">{it.name}<small><span className={`veg ${it.vegType}`} title={it.vegType} /> ₹{it.unitPrice}</small></div>
                <div className="stepper">
                  <button onClick={() => onQty(it.dishId, it.qty - 1)} aria-label={`Fewer ${it.name}`}>−</button>
                  <b key={it.qty}>{it.qty}</b>
                  <button onClick={() => onQty(it.dishId, it.qty + 1)} aria-label={`More ${it.name}`}>+</button>
                </div>
                <span className="price">₹{it.lineTotal}</span>
              </div>
            ))}
          </>
        )}

        {order && (
          <div className="order-card">
            <div className="status">
              {order.status === "CANCELLED" ? "Cancelled" : FLOW[stage]?.label}
              <small>{order.restaurantName} · ₹{order.total} · ETA {order.etaMinutes} min</small>
            </div>
            {order.status !== "CANCELLED" && (
              <>
                <div className="road">
                  <div className="fill" style={{ width: `${(stage / (FLOW.length - 1)) * 100}%` }} />
                  <span className="rider" style={{ left: `${(stage / (FLOW.length - 1)) * 100}%` }}><Icon name={FLOW[stage]?.icon ?? "receipt"} size={16} /></span>
                </div>
                <div className="road-labels">
                  {FLOW.map((s, i) => <span key={s.id} className={i <= stage ? "on" : ""}>{s.label}</span>)}
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {cart && !cart.empty && (
        <footer className="cart-foot">
          <div className="cart-total"><span>Total</span><span>₹<CountUp value={cart.total} /></span></div>
          {cart.etaMinutes != null && <div className="cart-eta">Arrives in about {cart.etaMinutes} min</div>}
          {cart.needsHighValueConfirm && <div className="warn">Over ₹2000: Genie will double-check.</div>}
        </footer>
      )}
    </aside>
  );
}
