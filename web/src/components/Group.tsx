// /group/:code — a friend joins someone's order. No account needed.
import { useCallback, useEffect, useState } from "react";
import { api, type GroupView } from "../lib/api.ts";
import { Icon, Logo, foodFor, photo } from "../lib/art.tsx";

const DIETS = [["veg", "Veg"], ["egg", "Egg"], ["nonveg", "Non-veg"], ["jain", "Jain"]] as const;
const ALLERGENS = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"];

export function Group({ code }: { code: string }) {
  const [name, setName] = useState("");
  const [diet, setDiet] = useState("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [view, setView] = useState<GroupView | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");

  const load = useCallback(async () => {
    try { setView(await api.group(code, diet, allergens)); setError(""); }
    catch (e) { setError((e as Error).message); }
  }, [code, diet, allergens]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { const t = setInterval(load, 5000); return () => clearInterval(t); }, [load]);

  async function add(dishId: string) {
    if (!name.trim()) { setError("Type your first name, then add dishes."); window.scrollTo(0, 0); return; }
    try { setView(await api.groupAdd(code, { name: name.trim(), diet, allergens, dishId, qty: 1 })); setError(""); }
    catch (e) { setError((e as Error).message); }
  }

  const mine = name.trim() ? view?.items.filter((i) => i.guest === name.trim()) ?? [] : [];
  const shown = view?.dishes.filter((d) => d.name.toLowerCase().includes(search.toLowerCase())) ?? [];

  return (
    <main className="demo">
      <header className="demo-hero">
        <Logo />
        <h1>{view ? <>Join {view.host}'s order at <em>{view.restaurantName}</em></> : "Group order"}</h1>
        <p>Pick your own dishes. You only see food that is safe for you.</p>
      </header>
      {error && <p className="demo-error" role="alert">{error}</p>}
      {view && (
        <>
          <section className="login">
            <label htmlFor="gname">Your first name</label>
            <input id="gname" value={name} maxLength={16} onChange={(e) => setName(e.target.value)} />
            <label>Your diet</label>
            <div className="segmented" role="radiogroup" aria-label="Diet">
              {DIETS.map(([id, label]) => (
                <button type="button" role="radio" aria-checked={diet === id} key={id} className={diet === id ? "on" : ""} onClick={() => setDiet(id)}>{label}</button>
              ))}
            </div>
            <label>Your allergies</label>
            <div className="allergen-pills">
              {ALLERGENS.map((a) => (
                <button type="button" key={a} aria-pressed={allergens.includes(a)} className={allergens.includes(a) ? "on" : ""}
                  onClick={() => setAllergens((x) => (x.includes(a) ? x.filter((y) => y !== a) : [...x, a]))}>
                  {a.replace("_", " ")}
                </button>
              ))}
            </div>
          </section>
          {mine.length > 0 && (
            <section>
              <h2>Your share: ₹{mine.reduce((s, i) => s + i.lineTotal, 0)}</h2>
              {mine.map((i) => <p key={i.name}>{i.qty} × {i.name}</p>)}
              <p>{view.host} reviews the whole order and places it.</p>
            </section>
          )}
          <section>
            <h2>{view.dishes.length} dishes safe for you</h2>
            {view.hidden > 0 && <p><Icon name="shield" size={14} /> {view.hidden} hidden because of your diet or allergies.</p>}
            <input className="search" aria-label="Search dishes" placeholder="Search dishes" value={search} onChange={(e) => setSearch(e.target.value)} />
            <div className="dishes">
              {shown.slice(0, 30).map((d) => (
                <div className="cart-item" key={d.id}>
                  <img src={photo(foodFor(d.name), 120)} alt="" loading="lazy" />
                  <div className="name">{d.name}<small><span className={`veg ${d.vegType}`} /> ₹{d.price} · spice {d.spiceLevel}/5</small></div>
                  <button className="btn" onClick={() => add(d.id)} aria-label={`Add ${d.name}`}>Add</button>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </main>
  );
}
