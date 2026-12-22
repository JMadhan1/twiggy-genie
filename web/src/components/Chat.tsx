import { useEffect, useRef, useState } from "react";
import { streamChat, type ChatMessage, type GenieEvent } from "../lib/api.ts";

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

const SUGGESTIONS = [
  "order something spicy under ₹300 that arrives in 30 min, no peanuts",
  "get me a light jain lunch",
  "I want prawn curry",
  "something nice",
  "chinese food, I'm allergic to soy",
];

export function Chat({ onActivity }: { onActivity: () => void }) {
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

  async function send(text: string) {
    if (!text.trim() || busy) return;
    setInput("");
    const history: ChatMessage[] = [
      ...messages.map((m) => ({ role: m.role, content: m.content })),
      { role: "user" as const, content: text },
    ];
    setMessages((m) => [
      ...m,
      { role: "user", content: text, tools: [] },
      { role: "assistant", content: "", tools: [] },
    ]);
    setBusy(true);

    const patchLast = (fn: (m: UiMessage) => UiMessage) =>
      setMessages((all) => {
        const copy = [...all];
        copy[copy.length - 1] = fn(copy[copy.length - 1]!);
        return copy;
      });

    try {
      await streamChat(history, (e: GenieEvent) => {
        if (e.type === "text") {
          patchLast((m) => ({ ...m, content: m.content + e.delta }));
        } else if (e.type === "tool-call") {
          patchLast((m) => ({ ...m, tools: [...m.tools, { name: e.toolName, args: e.args, pending: true }] }));
        } else if (e.type === "tool-result") {
          patchLast((m) => {
            const tools = [...m.tools];
            for (let i = tools.length - 1; i >= 0; i--) {
              if (tools[i]!.name === e.toolName && tools[i]!.pending) {
                tools[i] = { ...tools[i]!, result: e.result, isError: e.isError, pending: false };
                break;
              }
            }
            return { ...m, tools };
          });
          onActivity();
        } else if (e.type === "error") {
          patchLast((m) => ({ ...m, content: m.content + `\n\n⚠️ ${e.message}` }));
        }
      });
    } catch (err) {
      patchLast((m) => ({ ...m, content: m.content || `⚠️ ${(err as Error).message}` }));
    } finally {
      setBusy(false);
      onActivity();
    }
  }

  return (
    <div className="chat-col">
      <div className="messages" ref={scrollRef}>
        {messages.length === 0 && (
          <div className="msg assistant">
            <div className="who">Genie</div>
            <div className="bubble">
              Hi! I'm Genie 🍜 — tell me what you're craving and I'll find it, keep it safe for your
              diet and allergies, and show you the order before placing it.
            </div>
          </div>
        )}
        {messages.map((m, i) => (
          <div className={`msg ${m.role}`} key={i}>
            <div className="who">{m.role === "user" ? "You" : "Genie"}</div>
            {m.tools.length > 0 && (
              <div className="trace">
                {m.tools.map((t, j) => (
                  <details className={`tool ${t.pending ? "" : t.isError ? "err" : "ok"}`} key={j}>
                    <summary>
                      {t.pending ? <span className="spinner" /> : <span className="dot" />}
                      <code className="name">{t.name}</code>
                      <span style={{ color: "var(--muted)" }}>
                        {t.pending ? "running…" : t.isError ? "refused" : "done"}
                      </span>
                    </summary>
                    <pre>{JSON.stringify({ args: t.args, result: t.result }, null, 2)}</pre>
                  </details>
                ))}
              </div>
            )}
            {m.content && <div className="bubble">{m.content}</div>}
            {m.role === "assistant" && !m.content && busy && i === messages.length - 1 && m.tools.length === 0 && (
              <div className="bubble"><span className="spinner" /></div>
            )}
          </div>
        ))}
      </div>

      <div className="composer">
        {messages.length === 0 && (
          <div className="suggestions">
            {SUGGESTIONS.map((s) => (
              <button key={s} onClick={() => send(s)}>{s}</button>
            ))}
          </div>
        )}
        <form onSubmit={(e) => { e.preventDefault(); send(input); }}>
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); }
            }}
            placeholder="e.g. order paneer biryani for two under ₹600"
            rows={1}
          />
          <button className="send" disabled={busy || !input.trim()}>Send</button>
        </form>
      </div>
    </div>
  );
}
