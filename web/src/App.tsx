import { useCallback, useEffect, useState } from "react";
import { Login } from "./components/Login.tsx";
import { Chat } from "./components/Chat.tsx";
import { CartPanel } from "./components/CartPanel.tsx";
import { Profile } from "./components/Profile.tsx";
import { Icon, Logo } from "./lib/art.tsx";
import {
  api,
  getToken,
  clearToken,
  subscribeOrders,
  type CartView,
  type OrderView,
  type PublicUser,
} from "./lib/api.ts";

export function App() {
  const [authed, setAuthed] = useState<boolean>(!!getToken());
  const [user, setUser] = useState<PublicUser | null>(null);
  const [cart, setCart] = useState<CartView | null>(null);
  const [order, setOrder] = useState<OrderView | null>(null);

  const [cartOpen, setCartOpen] = useState(false);
  const [editing, setEditing] = useState(false);

  const changeQty = async (dishId: string, qty: number, guest: string) => {
    try { setCart(await api.setQty(dishId, qty, guest)); } catch (e) { console.error(e); }
  };

  const refreshCart = useCallback(async () => {
    try { setCart(await api.cart()); } catch { /* ignore */ }
  }, []);
  const refreshOrder = useCallback(async () => {
    try { setOrder((await api.orders()).orders[0] ?? null); } catch { setOrder(null); }
  }, []);

  const loadSession = useCallback(async () => {
    try {
      const me = await api.me();
      setUser(me.user);
      await refreshCart();
      await refreshOrder();
    } catch {
      clearToken();
      setAuthed(false);
    }
  }, [refreshCart, refreshOrder]);

  useEffect(() => {
    if (authed) loadSession();
  }, [authed, loadSession]);

  useEffect(() => {
    if (!authed) return;
    const unsub = subscribeOrders(() => { refreshOrder(); refreshCart(); });
    return unsub;
  }, [authed, refreshOrder, refreshCart]);

  if (!authed) {
    return (
      <Login onAuth={() => setAuthed(true)} />
    );
  }

  return (
    <div className="app">
      <div className="topbar">
        <div className="brand">
          <Logo />
          <div className="word">Twiggy <em>Genie</em></div>
        </div>
        <div className="profile-chip">
          {user && (
            <>
              <button className="link" onClick={() => setEditing(true)}>Profile</button>
              <span className="tag">{user.city}</span>
              <span className="tag diet">{user.diet}</span>
              {user.allergens.map((a) => <span className="tag allergen" key={a}>no {a}</span>)}
              <span>₹{user.defaultBudget}</span>
            </>
          )}
          <button className="btn ghost cart-toggle" onClick={() => setCartOpen(true)} aria-label="Open cart"><Icon name="bag" size={17} /> {cart?.itemCount ?? 0}</button>
          <a className="link demo-link" href="/demo">Demo</a>
          <button className="link" onClick={() => { clearToken(); setAuthed(false); setUser(null); setCart(null); setOrder(null); }}>
            Log out
          </button>
        </div>
      </div>
      {editing && user && (
        <Profile user={user} onClose={() => setEditing(false)} onSaved={(u) => { setUser(u); setEditing(false); refreshCart(); }} />
      )}
      <div className="main">
        <Chat key={user?.id ?? "new"} user={user} order={order} onActivity={() => { refreshCart(); refreshOrder(); }} />
        <CartPanel cart={cart} order={order} open={cartOpen} onClose={() => setCartOpen(false)} onQty={changeQty} owner={user} />
      </div>
    </div>
  );
}
