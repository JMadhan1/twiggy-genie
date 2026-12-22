import { useState } from "react";
import { api, setToken } from "../lib/api.ts";
import { Icon, Logo, photo, type Food } from "../lib/art.tsx";

const WORDS = ["spicy", "jain", "peanut-free", "under ₹300", "in 30 min"];
const PLATES: Food[] = ["biryani", "dosa", "curry", "noodles", "salad", "sweet"];

const ALLERGENS = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"];
const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const DIETS = ["veg", "egg", "nonveg", "jain"];

export function Login({ onAuth }: { onAuth: () => void }) {
  const [mode, setMode] = useState<"quick" | "login" | "signup">("quick");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [diet, setDiet] = useState("veg");
  const [city, setCity] = useState("Bengaluru");
  const [budget, setBudget] = useState(500);
  const [address, setAddress] = useState("");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  function toggleAllergen(a: string) {
    setAllergens((xs) => (xs.includes(a) ? xs.filter((x) => x !== a) : [...xs, a]));
  }

  async function go(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      if (mode === "quick") {
        const { token } = await api.evalToken({ diet, allergens, city, budget });
        setToken(token);
        if (address.trim()) await api.updateProfile({ addressLine: address.trim() });
      } else if (mode === "login") {
        const { token } = await api.login(email, password);
        setToken(token);
      } else {
        const { token } = await api.signup({ email, password, diet, allergens, city, defaultBudget: budget, addressLine: address.trim() || undefined });
        setToken(token);
      }
      onAuth();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="landing">
      <section className="pitch">
        <div className="brand"><Logo /><div className="word">Twiggy <em>Genie</em></div></div>
        <h1>
          Dinner,<br />
          <span className="swap" aria-label="your way">
            <span aria-hidden>{[...WORDS, WORDS[0]].map((w, i) => <i key={i}>{w}</i>)}</span>
          </span><br />
          and safe.
        </h1>
        <p>Order by chatting here, or from any AI assistant over MCP. Allergies and diet are checked in code.</p>
        <div className="orbit" aria-hidden>
          {PLATES.map((f, i) => (
            <img key={f} src={photo(f, 320)} alt="" style={{ animationDelay: `${i * -1.3}s` }} />
          ))}
        </div>
        <ul className="proof">
          <li><Icon name="shield" size={16} /> Allergens blocked</li>
          <li><Icon name="check" size={16} /> Nothing ordered without your yes</li>
          <li><Icon name="bike" size={16} /> Live tracking</li>
        </ul>
      </section>
      <form className="login" onSubmit={go}>
        <h2>Who's eating?</h2>
        <p className="sub">Tell Genie once. It remembers for every order.</p>

        {mode !== "quick" && (
          <>
            <label>Email</label>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="you@example.com" />
            <label>Password</label>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} placeholder="••••••••" />
          </>
        )}

        {mode !== "login" && (
          <>
            <label>Diet</label>
            <div className="segmented" role="radiogroup" aria-label="Diet">
              {DIETS.map((d) => (
                <button type="button" role="radio" aria-checked={diet === d} key={d} className={diet === d ? "on" : ""} onClick={() => setDiet(d)}>
                  {d === "nonveg" ? "Non-veg" : d[0]!.toUpperCase() + d.slice(1)}
                </button>
              ))}
            </div>
            <div className="row">
              <div>
                <label htmlFor="city">City</label>
                <select id="city" value={city} onChange={(e) => setCity(e.target.value)}>
                  {CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="budget">Budget ₹</label>
                <input id="budget" type="number" value={budget} onChange={(e) => setBudget(Number(e.target.value))} min={100} />
              </div>
            </div>
            <label htmlFor="address">Delivery address</label>
            <input id="address" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Flat, street, area" maxLength={120} />
            <label>Allergens to avoid</label>
            <div className="allergen-pills">
              {ALLERGENS.map((a) => (
                <button type="button" key={a} className={allergens.includes(a) ? "on" : ""} onClick={() => toggleAllergen(a)}>
                  {a.replace("_", " ")}
                </button>
              ))}
            </div>
          </>
        )}

        <button className="btn primary" disabled={busy}>
          {busy ? "…" : mode === "quick" ? "Start ordering →" : mode === "login" ? "Log in" : "Create account"}
        </button>

        {err && <div className="err">{err}</div>}

        {mode === "quick" ? (
          <div className="toggle">
            Have an account? <button type="button" className="link" onClick={() => setMode("login")}>Log in</button>
            {" · "}
            <button type="button" className="link" onClick={() => setMode("signup")}>Sign up</button>
          </div>
        ) : (
          <div className="toggle">
            <button type="button" className="link" onClick={() => setMode("quick")}>← Quick start (no account)</button>
          </div>
        )}
        <a className="demo-link" href="/demo">See the live demo tour</a>
      </form>
    </div>
  );
}
