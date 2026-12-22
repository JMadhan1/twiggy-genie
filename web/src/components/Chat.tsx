import { useEffect, useRef, useState } from "react";
import { streamChat, type ChatMessage, type GenieEvent } from "../lib/api.ts";
import { Confetti, RichText } from "../lib/ui.tsx";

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
  items: { name: string; qty: number; unitPrice: number }[];
  total: number;
  etaMinutes: number;
  deliveryAddress: string;
  needsHighValueConfirm: boolean;
}

const SUGGESTIONS = [
  { icon: "🌶️", text: "Order something spicy under ₹300 that arrives in 30 minutes" },
  { icon: "🥗", text: "Get me a light jain lunch" },
  { icon: "🍚", text: "Chicken biryani for two" },
  { icon: "🍨", text: "A dessert under ₹150" },
  { icon: "🗣️", text: "Bhai, kuch teekha mangwa do 300 ke andar" },
];

const LABELS: Record<string, string> = {
  search_restaurants: "🔎 Searching restaurants",
  get_menu: "📖 Reading the menu",
  add_to_cart: "➕ Adding to cart",
  view_cart: "🛒 Checking cart",
  preview_order: "🧾 Preparing preview",
  place_order: "🚀 Placing order",
  track_order: "🛵 Tracking order",
  cancel_order: "✖️ Cancelling order",
  remove_from_cart: "➖ Removing item",
  set_cart_quantity: "🔢 Updating quantity",
  clear_cart: "🧹 Clearing cart",
};

// Web Speech API: voice in and voice out, no extra service or key.
const Recognition =
  (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;

function speak(text: string) {
  window.speechSynthesis?.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/[*#_]/g, "").replace(/₹/g, "rupees "));
  u.lang = "en-IN";
  window.speechSynthesis?.speak(u);
}

export function Chat({ onActivity }: { onActivity: () => void }) {
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceOut, setVoiceOut] = useState(false);
  const [party, setParty] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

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
            <div className="orb"><span>🧞</span></div>
            <h2>What are you <em>craving</em>?</h2>
            <p>Say it your way. Genie keeps it safe for your diet and allergies, and never orders without your yes.</p>
            <div className="bento">
              {SUGGESTIONS.map((s, i) => (
                <button key={s.text} style={{ animationDelay: `${i * 70}ms` }} onClick={() => send(s.text)}>
                  <span>{s.icon}</span>{s.text}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m, i) => (
          <div className={`msg ${m.role}`} key={i}>
            {m.tools.length > 0 && (
              <div className="trace">
                {m.tools.map((t, j) => (
                  <details className={`tool ${t.pending ? "run" : t.isError ? "err" : "ok"}`} key={j}>
                    <summary>
                      <span className="dot" />
                      <span className="label">{LABELS[t.name] ?? t.name}</span>
                      <code>{t.name}</code>
                      <span className="state">{t.pending ? "running" : t.isError ? "blocked" : "done"}</span>
                    </summary>
                    <pre>{JSON.stringify({ args: t.args, result: t.result }, null, 2)}</pre>
                  </details>
                ))}
              </div>
            )}
            {m.content && <div className="bubble"><RichText text={m.content} /></div>}
            {m.role === "assistant" && !m.content && busy && i === messages.length - 1 && (
              <div className="bubble typing"><i /><i /><i /></div>
            )}
          </div>
        ))}

        {preview && (
          <div className="ticket">
            <header><b>{preview.restaurantName}</b><span>~{preview.etaMinutes} min</span></header>
            {preview.items.map((it) => (
              <div className="row" key={it.name}><span>{it.qty}× {it.name}</span><span>₹{it.qty * it.unitPrice}</span></div>
            ))}
            <div className="row sum"><span>Total</span><span>₹{preview.total}</span></div>
            <small>Deliver to {preview.deliveryAddress}</small>
            {preview.needsHighValueConfirm && <div className="warn">High-value order: please double-check.</div>}
            <div className="actions">
              <button className="btn" onClick={() => send("Yes, place this order")}>Yes, place it</button>
              <button className="btn ghost" onClick={() => setInput("Change ")}>Change something</button>
            </div>
          </div>
        )}
      </div>

      <form className="composer" onSubmit={(e) => { e.preventDefault(); send(input); }}>
        {Recognition && (
          <button type="button" className={`icon ${listening ? "live" : ""}`} onClick={listen} aria-label="Speak your order" title="Speak your order">🎙️</button>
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
          {voiceOut ? "🔊" : "🔇"}
        </button>
        <button className="btn send" disabled={busy || !input.trim()} aria-label="Send">➤</button>
      </form>
    </section>
  );
}
