// Thin client for the Twiggy server. Same-origin in prod; Vite proxies in dev.

const TOKEN_KEY = "twiggy_token";

// Empty when the server also serves this app. Set VITE_API_URL at build time
// when the frontend is hosted separately (for example on Vercel).
export const API_BASE: string = (import.meta.env.VITE_API_URL ?? "").replace(/\/+$/, "");

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}
export function setToken(t: string): void {
  localStorage.setItem(TOKEN_KEY, t);
}
export function clearToken(): void {
  localStorage.removeItem(TOKEN_KEY);
}

async function req<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const token = getToken();
  const res = await fetch(API_BASE + path, {
    ...opts,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(opts.headers ?? {}),
    },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(body.error ?? `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export interface Profile {
  diet: string;
  allergens: string[];
  city: string;
  addressLine: string;
  defaultBudget: number;
}
export interface PublicUser {
  id: string;
  email: string;
  name: string;
  city: string;
  diet: string;
  allergens: string[];
  addressLine: string;
  defaultBudget: number;
}

export const api = {
  signup: (body: Record<string, unknown>) =>
    req<{ token: string; user: PublicUser }>("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  login: (email: string, password: string) =>
    req<{ token: string; user: PublicUser }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  evalToken: (body: Record<string, unknown>) =>
    req<{ token: string }>("/api/eval/token", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  me: () => req<{ user: PublicUser; profile: Profile }>("/api/auth/me"),
  cart: () => req<CartView>("/api/cart"),
  setQty: (dishId: string, qty: number, guest?: string) =>
    req<CartView>(`/api/cart/items/${dishId}`, { method: "PATCH", body: JSON.stringify({ qty, guest }) }),
  updateProfile: (body: Record<string, unknown>) =>
    req<{ user: PublicUser }>("/api/auth/me", { method: "PATCH", body: JSON.stringify(body) }),
  share: () => req<{ code: string }>("/api/group", { method: "POST" }),
  group: (code: string, diet: string, allergens: string[]) =>
    req<GroupView>(`/api/group/${code}?diet=${diet}&allergens=${allergens.join(",")}`),
  groupAdd: (code: string, body: Record<string, unknown>) =>
    req<GroupView>(`/api/group/${code}/items`, { method: "POST", body: JSON.stringify(body) }),
  track: (orderId?: string) =>
    req<OrderView>(`/api/orders/track${orderId ? `?orderId=${orderId}` : ""}`),
  orders: () => req<{ orders: OrderView[] }>("/api/orders"),
  menu: (id: string) => req<MenuView>(`/api/restaurants/${id}/menu`),
  reviews: (id: string) => req<ReviewsView>(`/api/restaurants/${id}/reviews`),
  review: (id: string, stars: number, text: string) =>
    req<ReviewsView>(`/api/restaurants/${id}/reviews`, { method: "POST", body: JSON.stringify({ stars, text }) }),
};

export interface GroupView {
  restaurantName: string;
  host: string;
  hidden: number;
  dishes: { id: string; name: string; price: number; vegType: string; spiceLevel: number }[];
  items: { name: string; qty: number; guest: string; lineTotal: number }[];
}

export interface CartItemView {
  guest: string;
  guestDiet: string | null;
  guestAllergens: string[];
  dishId: string;
  name: string;
  unitPrice: number;
  qty: number;
  lineTotal: number;
  vegType: string;
  spiceLevel: number;
}
export interface CartView {
  restaurantId: string | null;
  restaurantName: string | null;
  items: CartItemView[];
  itemCount: number;
  total: number;
  etaMinutes: number | null;
  needsHighValueConfirm: boolean;
  empty: boolean;
  split: { who: string; amount: number }[];
}
export interface MenuView {
  restaurant: { id: string; name: string; rating: number; etaMinutes: number; lat: number; lng: number; distanceKm: number; mapUrl: string };
  dishes: { id: string; name: string; price: number; safe: boolean; cheaperAt: { restaurant: string; price: number } | null }[];
}
export interface ReviewsView {
  count: number;
  average: number | null;
  canReview: boolean;
  reviews: { by: string; stars: number; text: string; mine: boolean }[];
}
export interface OrderView {
  orderId: string;
  restaurantId: string;
  restaurantName: string;
  status: string;
  items: { name: string; unitPrice: number; qty: number }[];
  total: number;
  etaMinutes: number;
  deliveryAddress: string;
  timeline: { status: string; at: string | null }[];
}

export type GenieEvent =
  | { type: "text"; delta: string }
  | { type: "tool-call"; toolName: string; args: unknown }
  | { type: "tool-result"; toolName: string; result: unknown; isError: boolean }
  | { type: "done"; text: string; toolCalls: number; usage: unknown }
  | { type: "error"; message: string };

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

/** Streams the agent reply, invoking onEvent for each SSE event. */
export async function streamChat(
  messages: ChatMessage[],
  onEvent: (e: GenieEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const token = getToken();
  const res = await fetch(`${API_BASE}/api/genie/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ messages }),
    signal,
  });
  if (!res.ok || !res.body) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(body.error ?? "chat failed");
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split("\n\n");
    buffer = frames.pop() ?? "";
    for (const frame of frames) {
      const line = frame.split("\n").find((l) => l.startsWith("data:"));
      if (!line) continue;
      const json = line.slice(5).trim();
      if (!json) continue;
      try {
        onEvent(JSON.parse(json) as GenieEvent);
      } catch {
        /* ignore keep-alives */
      }
    }
  }
}

/** Subscribe to live order status updates via SSE. Returns an unsubscribe fn. */
export function subscribeOrders(onUpdate: (orderId: string, status: string) => void): () => void {
  const token = getToken();
  if (!token) return () => {};
  const es = new EventSource(`${API_BASE}/api/genie/orders/stream?token=${encodeURIComponent(token)}`);
  es.onmessage = (ev) => {
    try {
      const data = JSON.parse(ev.data);
      if (data.type === "order-update") onUpdate(data.orderId, data.status);
    } catch {
      /* ignore */
    }
  };
  return () => es.close();
}
