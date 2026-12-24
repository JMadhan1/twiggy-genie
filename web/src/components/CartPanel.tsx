import { useCallback, useState } from "react";
import { RestaurantSheet } from "./RestaurantSheet.tsx";
import { api, type CartView, type OrderView } from "../lib/api.ts";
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
  onQty: (dishId: string, qty: number, guest: string) => void;
  owner: { diet: string; allergens: string[] } | null;
}

const rules = (diet: string, allergens: string[]) =>
  [diet === "nonveg" ? "any diet" : diet, ...allergens.map((a) => `no ${a.replace("_", " ")}`)].join(", ");

export function CartPanel({ cart, order, open, onClose, onQty, owner }: Props) {
  const [link, setLink] = useState("");
  const [rating, setRating] = useState("");
  const closeRating = useCallback(() => setRating(""), []);
  const [copied, setCopied] = useState(false);
  const eaters = [...new Set(cart?.items.map((i) => i.guest) ?? [])].sort();
  const grouped = eaters.some(Boolean);

  async function invite() {
    const { code } = await api.share();
    const url = `${location.origin}/group/${code}`;
    setLink(url);
    try { await navigator.clipboard.writeText(url); setCopied(true); } catch { setCopied(false); }
  }
  const [splitCopied, setSplitCopied] = useState(false);
  async function copySplit() {
    if (!cart) return;
    const rows = cart.split.map((s) => `${s.who}: ₹${s.amount}`).join("\n");
    await navigator.clipboard.writeText(`${cart.restaurantName}, total ₹${cart.total}\n${rows}`);
    setSplitCopied(true);
    setTimeout(() => setSplitCopied(false), 2500);
  }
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
            {eaters.map((who) => {
              const lines = cart.items.filter((i) => i.guest === who);
              const diet = who ? lines[0]!.guestDiet ?? "veg" : owner?.diet ?? "veg";
              const allergens = who ? lines[0]!.guestAllergens : owner?.allergens ?? [];
              return (
                <section className="eater" key={who || "me"}>
                  {grouped && (
                    <header>
                      <span className="avatar">{(who || "You")[0]}</span>
                      <div><b>{who || "You"}</b><small><Icon name="shield" size={12} /> checked: {rules(diet, allergens)}</small></div>
                      <b>₹{lines.reduce((s, i) => s + i.lineTotal, 0)}</b>
                    </header>
                  )}
                  {lines.map((it) => (
                    <div className="cart-item" key={it.dishId}>
                      <img src={photo(foodFor(it.name), 120)} alt="" />
                      <div className="name">{it.name}<small><span className={`veg ${it.vegType}`} title={it.vegType} /> ₹{it.unitPrice}</small></div>
                      <div className="stepper">
                        <button onClick={() => onQty(it.dishId, it.qty - 1, it.guest)} aria-label={`Fewer ${it.name}`}>−</button>
                        <b key={it.qty}>{it.qty}</b>
                        <button onClick={() => onQty(it.dishId, it.qty + 1, it.guest)} aria-label={`More ${it.name}`}>+</button>
                      </div>
                      <span className="price">₹{it.lineTotal}</span>
                    </div>
                  ))}
                </section>
              );
            })}
            {cart.split.length > 0 && (
              <button className="btn ghost invite" onClick={copySplit}>
                <Icon name="receipt" size={16} /> {splitCopied ? "Copied, paste it in your group" : "Copy who owes what"}
              </button>
            )}
            <button className="btn ghost invite" onClick={invite}><Icon name="plus" size={16} /> Order with friends</button>
            {link && (
              <p className="share" role="status">
                {copied ? "Link copied. " : "Share this link: "}
                <a href={link} target="_blank" rel="noreferrer">{link}</a>
              </p>
            )}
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
            {order.status === "DELIVERED" && (
              <button className="btn ghost invite" onClick={() => setRating(order.restaurantId)}>
                <Icon name="star" size={16} /> Rate this restaurant
              </button>
            )}
          </div>
        )}
        {rating && <RestaurantSheet restaurantId={rating} onClose={closeRating} />}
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
