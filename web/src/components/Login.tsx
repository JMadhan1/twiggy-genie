import { useState } from "react";
import { api, setToken } from "../lib/api.ts";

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
      } else if (mode === "login") {
        const { token } = await api.login(email, password);
        setToken(token);
      } else {
        const { token } = await api.signup({ email, password, diet, allergens, city, defaultBudget: budget });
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
    <div className="login-wrap">
      <form className="login" onSubmit={go}>
        <div className="orb small"><span>🧞</span></div>
        <h1>Twiggy <em>Genie</em></h1>
        <p className="sub">Say what you crave. We keep it safe.</p>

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
            <div className="row">
              <div>
                <label>Diet</label>
                <select value={diet} onChange={(e) => setDiet(e.target.value)}>
                  {DIETS.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
              </div>
              <div>
                <label>City</label>
                <select value={city} onChange={(e) => setCity(e.target.value)}>
                  {CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label>Budget ₹</label>
                <input type="number" value={budget} onChange={(e) => setBudget(Number(e.target.value))} min={100} />
              </div>
            </div>
            <label>Allergens to avoid</label>
            <div className="allergen-pills">
              {ALLERGENS.map((a) => (
                <button type="button" key={a} className={allergens.includes(a) ? "on" : ""} onClick={() => toggleAllergen(a)}>
                  {a}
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
      </form>
    </div>
  );
}
