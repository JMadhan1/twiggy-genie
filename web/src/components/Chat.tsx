import { useEffect, useRef, useState, useCallback } from "react";
import { RestaurantSheet } from "./RestaurantSheet.tsx";
import { streamChat, type ChatMessage, type GenieEvent, type OrderView, type PublicUser } from "../lib/api.ts";
import { Confetti, RichText } from "../lib/ui.tsx";
import { Icon, Logo, foodFor, photo, type Food } from "../lib/art.tsx";
import { getMoment, type Moment } from "../lib/moment.ts";

interface ToolEvent {
  name: string;
  args: unknown;
  result?: unknown;
  isError?: boolean;
  pending: boolean;
}
interface UiMessage {
  role: "user" | "assistant";
  content: string;
  tools: ToolEvent[];
}
interface Preview {
  restaurantName: string;
  items: { name: string; qty: number; unitPrice: number; guest?: string }[];
  total: number;
  etaMinutes: number;
  deliveryAddress: string;
  needsHighValueConfirm: boolean;
  split?: { who: string; amount: number }[];
  kitchenNote?: string;
  allergyCaveat?: string;
  repeatOf?: { orderId: string; minutesAgo: number } | null;
  spentLast30Days?: number;
}

interface Place {
  id: string;
  name: string;
  cuisine: string;
  rating: number;
  etaMinutes: number;
  sampleDishes: { id: string; name: string; price: number }[];
}

const SUGGESTIONS: { food: Food; title: string; text: string }[] = [
  { food: "chaat", title: "Spicy and fast", text: "Order something spicy under ₹300 that arrives in 30 minutes" },
  { food: "thali", title: "Jain lunch", text: "Get me a light jain lunch" },
  { food: "biryani", title: "Biryani for two", text: "Chicken biryani for two" },
  { food: "sweet", title: "Sweet tooth", text: "A dessert under ₹150" },
  { food: "salad", title: "Keep it light", text: "Something healthy under ₹250" },
  { food: "curry", title: "Hinglish", text: "Bhai, kuch teekha mangwa do 300 ke andar" },
];

const STEPS: Record<string, [string, string]> = {
  search_restaurants: ["search", "Searched restaurants"],
  get_menu: ["book", "Read the menu"],
  add_to_cart: ["plus", "Added to cart"],
  view_cart: ["bag", "Checked the cart"],
  preview_order: ["receipt", "Prepared your preview"],
  place_order: ["check", "Placed the order"],
  track_order: ["bike", "Tracked the order"],
  cancel_order: ["close", "Cancelled the order"],
  remove_from_cart: ["close", "Removed an item"],
  set_cart_quantity: ["plus", "Changed quantity"],
  clear_cart: ["bag", "Cleared the cart"],
};

/** Swipeable cards for whatever the latest search returned. */
function Places({ places, onPick }: { places: Place[]; onPick: (p: Place) => void }) {
  const [open, setOpen] = useState("");
  const close = useCallback(() => setOpen(""), []);
  return (
    <>
    <div className="rail">
      {places.slice(0, 6).map((p, i) => (
        <article className="place" key={p.id} style={{ animationDelay: `${i * 90}ms` }}>
          <div className="pic">
            <img src={photo(foodFor(`${p.sampleDishes[0]?.name ?? ""} ${p.cuisine}`), 360)} alt="" loading="lazy" />
            <span className="eta"><Icon name="clock" size={13} /> {p.etaMinutes} min</span>
          </div>
          <div className="body">
            <b>{p.name}</b>
            <small><span className="rating"><Icon name="star" size={12} /> {p.rating}</span> {p.cuisine}</small>
            <small>{p.sampleDishes[0]?.name} · ₹{p.sampleDishes[0]?.price}</small>
            <button type="button" onClick={() => onPick(p)}>See menu</button>
            <button type="button" className="place-details" onClick={() => setOpen(p.id)}>Map, prices, reviews</button>
          </div>
        </article>
      ))}
    </div>
    {open && <RestaurantSheet restaurantId={open} onClose={close} />}
    </>
  );
}

// Web Speech API: voice in and voice out, no extra service or key.
const Recognition =
  (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;

function speak(text: string) {
  window.speechSynthesis?.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/[*#_]/g, "").replace(/₹/g, "rupees "));
  u.lang = "en-IN";
  window.speechSynthesis?.speak(u);
}

interface Props {
  onActivity: () => void;
  user: PublicUser | null;
  order: OrderView | null;
}

const LIVE: Record<string, [string, string]> = {
  PLACED: ["receipt", "Order placed"],
  ACCEPTED: ["check", "The restaurant accepted it"],
  PREPARING: ["spark", "Your food is being cooked"],
  OUT_FOR_DELIVERY: ["bike", "Your rider is on the way"],
  DELIVERED: ["star", "Delivered. Enjoy!"],
};

export function Chat({ onActivity, user, order }: Props) {
  const [moment, setMoment] = useState<Moment | null>(null);
  useEffect(() => {
    if (user) getMoment(user.city).then(setMoment);
  }, [user?.city]);
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceOut, setVoiceOut] = useState(false);
  const [party, setParty] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, busy, order?.status]);

  useEffect(() => {
    if (!party) return;
    const t = setTimeout(() => setParty(0), 3200);
    return () => clearTimeout(t);
  }, [party]);

  // A scenario picked on /demo is sent once, on arrival.
  const sentDemo = useRef(false);
  useEffect(() => {
    const prompt = sessionStorage.getItem("demo_prompt");
    if (!prompt || sentDemo.current) return;
    sentDemo.current = true;
    sessionStorage.removeItem("demo_prompt");
    send(prompt);
  }, []);

  function listen() {
    if (!Recognition || listening) return;
    const rec = new Recognition();
    rec.lang = "en-IN";
    rec.interimResults = true;
    rec.onresult = (e: any) =>
      setInput(Array.from(e.results as ArrayLike<any>).map((r: any) => r[0].transcript).join(""));
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    setListening(true);
    rec.start();
  }

  async function send(text: string) {
    if (!text.trim() || busy) return;
    setInput("");
    const history: ChatMessage[] = [
      // skip empty replies (failed turns): providers reject empty messages
      ...messages.filter((m) => m.content).map((m) => ({ role: m.role, content: m.content })),
      { role: "user" as const, content: text },
    ];
    setMessages((m) => [
      ...m,
      { role: "user", content: text, tools: [] },
      { role: "assistant", content: "", tools: [] },
    ]);
    setBusy(true);
    let reply = "";

    const patchLast = (fn: (m: UiMessage) => UiMessage) =>
      setMessages((all) => [...all.slice(0, -1), fn(all[all.length - 1]!)]);

    try {
      await streamChat(history, (e: GenieEvent) => {
        if (e.type === "text") {
          reply += e.delta;
          patchLast((m) => ({ ...m, content: m.content + e.delta }));
        } else if (e.type === "tool-call") {
          patchLast((m) => ({ ...m, tools: [...m.tools, { name: e.toolName, args: e.args, pending: true }] }));
        } else if (e.type === "tool-result") {
          patchLast((m) => {
            const tools = [...m.tools];
            const i = tools.findIndex((t) => t.name === e.toolName && t.pending);
            if (i >= 0) tools[i] = { ...tools[i]!, result: e.result, isError: e.isError, pending: false };
            return { ...m, tools };
          });
          if (e.toolName === "place_order" && !e.isError) setParty(Date.now());
          onActivity();
        } else if (e.type === "error") {
          patchLast((m) => ({ ...m, content: `${m.content}\n⚠️ ${e.message.startsWith("Genie is busy") ? e.message : "Genie hit a problem. Please try again."}` }));
          console.error(e.message);
        }
      });
      if (voiceOut && reply) speak(reply);
    } catch (err) {
      patchLast((m) => ({ ...m, content: m.content || `⚠️ ${(err as Error).message}` }));
    } finally {
      setBusy(false);
      onActivity();
    }
  }

  // Show one-tap confirmation when the latest reply carries an unplaced preview.
  const last = messages[messages.length - 1];
  const preview =
    !busy && last?.role === "assistant" && !last.tools.some((t) => t.name === "place_order" && !t.isError)
      ? ([...last.tools].reverse().find((t) => t.name === "preview_order" && !t.pending && !t.isError)
          ?.result as Preview | undefined)
      : undefined;

  return (
    <section className="chat-col">
      {party > 0 && <Confetti key={party} />}
      <div className="messages" ref={scrollRef}>
        {messages.length === 0 && (
          <div className="hero">
            <h1>Hungry? <span className="mark">Just say it.</span></h1>
            <p>Genie finds it, keeps it safe for your diet and allergies, and waits for your yes.</p>
            {moment && <div className="now"><Icon name="clock" size={14} /> {moment.line}</div>}
            <div className="cravings">
              {[
                ...(order
                  ? [{ food: foodFor(order.items[0]?.name ?? ""), title: "Your usual", text: `Order my usual from ${order.restaurantName}` }]
                  : []),
                ...(moment ? [moment] : []),
                ...SUGGESTIONS,
              ].slice(0, 6).map((s, i) => (
                <button key={s.text} style={{ animationDelay: `${i * 80}ms` }} onClick={() => send(s.text)}>
                  <img src={photo(s.food, 420)} alt="" />
                  <span><b>{s.title}</b><small>{s.text}</small></span>
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m, i) => (
          <div className={`msg ${m.role}`} key={i}>
            {m.tools.length > 0 && (
              <div className="trace">
                {m.tools.map((t, j) => {
                  const [icon, label] = STEPS[t.name] ?? ["spark", t.name];
                  return (
                    <details className={`tool ${t.pending ? "run" : t.isError ? "err" : "ok"}`} key={j}>
                      <summary>
                        <span className="badge"><Icon name={t.isError ? "shield" : icon} size={14} /></span>
                        {t.isError ? "Blocked for safety" : label}
                      </summary>
                      <pre>{`${t.name}\n${JSON.stringify({ args: t.args, result: t.result }, null, 2)}`}</pre>
                    </details>
                  );
                })}
              </div>
            )}
            {(() => {
              const found = [...m.tools].reverse().find(
                (t) => t.name === "search_restaurants" && Array.isArray(t.result) && t.result.length > 0,
              );
              return found ? (
                <Places places={found.result as Place[]} onPick={(p) => send(`Show me the menu at ${p.name} (${p.id})`)} />
              ) : null;
            })()}
            {m.content && <div className="bubble"><RichText text={m.content} /></div>}
            {m.role === "assistant" && !m.content && busy && i === messages.length - 1 && (
              <div className="cooking"><Logo /><span>Cooking up an answer…</span></div>
            )}
          </div>
        ))}

        {preview && (
          <div className="ticket">
            <header><b>{preview.restaurantName}</b><span><Icon name="clock" size={14} /> {preview.etaMinutes} min</span></header>
            {preview.items.map((it) => (
              <div className="row" key={`${it.name}-${it.guest ?? ""}`}><img src={photo(foodFor(it.name), 80)} alt="" /><span>{it.qty}× {it.name}{it.guest ? <small> for {it.guest}</small> : null}</span><b>₹{it.qty * it.unitPrice}</b></div>
            ))}
            <div className="row sum"><span>Total</span><span>₹{preview.total}</span></div>
            {preview.split?.map((s) => <small key={s.who}>{s.who} pays ₹{s.amount}</small>)}
            <small>Deliver to {preview.deliveryAddress}</small>
            {preview.kitchenNote && <small>Kitchen note: {preview.kitchenNote}. {preview.allergyCaveat}</small>}
            <ul className="checks-row" aria-label="Checked by the server">
              <li><Icon name="shield" size={13} /> Diet and allergies checked</li>
              <li><Icon name="check" size={13} /> Restaurant open</li>
              {user && preview.total > user.defaultBudget
                ? <li className="over">₹{preview.total - user.defaultBudget} over your budget</li>
                : <li><Icon name="check" size={13} /> Within budget</li>}
              <li><Icon name="check" size={13} /> No extra fees</li>
            </ul>
            {preview.repeatOf && <div className="warn">You ordered these same items {preview.repeatOf.minutesAgo} min ago.</div>}
            {!!preview.spentLast30Days && <small>With this order: ₹{preview.spentLast30Days + preview.total} in the last 30 days</small>}
            {preview.needsHighValueConfirm && <div className="warn">High-value order: please double-check.</div>}
            <div className="actions">
              <button className="btn" onClick={() => send("Yes, place this order")}>Yes, place it</button>
              <button className="btn ghost" onClick={() => setInput("Change ")}>Change something</button>
            </div>
          </div>
        )}
        {order && LIVE[order.status] && messages.length > 0 && (
          <div className="livecard" role="status" key={order.status}>
            <span><Icon name={LIVE[order.status]![0]} size={18} /></span>
            <div><b>{LIVE[order.status]![1]}</b><small>{order.restaurantName} · ₹{order.total}</small></div>
          </div>
        )}
      </div>

      <form className="composer" onSubmit={(e) => { e.preventDefault(); send(input); }}>
        {Recognition && (
          <button type="button" className={`icon ${listening ? "live" : ""}`} onClick={listen} aria-label="Speak your order" title="Speak your order"><Icon name="mic" /></button>
        )}
        <textarea
          value={input}
          rows={1}
          aria-label="Message Genie"
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); }
          }}
          placeholder={listening ? "Listening…" : "What are you craving?"}
        />
        <button
          type="button"
          className={`icon ${voiceOut ? "on" : ""}`}
          aria-pressed={voiceOut}
          aria-label="Read replies aloud"
          title="Read replies aloud"
          onClick={() => { window.speechSynthesis?.cancel(); setVoiceOut(!voiceOut); }}
        >
          <Icon name={voiceOut ? "sound" : "mute"} />
        </button>
        <button className="btn send" disabled={busy || !input.trim()} aria-label="Send"><Icon name="send" /></button>
      </form>
    </section>
  );
}
