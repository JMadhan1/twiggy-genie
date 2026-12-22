import { useState, type FormEvent } from "react";
import { api, type PublicUser } from "../lib/api.ts";

const DIETS = [["veg", "Veg"], ["egg", "Egg"], ["nonveg", "Non-veg"], ["jain", "Jain"]] as const;
const ALLERGENS = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"];
const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Pune", "Hyderabad", "Chennai"];

export function Profile({ user, onClose, onSaved }: { user: PublicUser; onClose: () => void; onSaved: (u: PublicUser) => void }) {
  const [addressLine, setAddress] = useState(user.addressLine);
  const [city, setCity] = useState(user.city);
  const [diet, setDiet] = useState(user.diet);
  const [allergens, setAllergens] = useState(user.allergens);
  const [budget, setBudget] = useState(user.defaultBudget);
  const [error, setError] = useState("");

  async function save(e: FormEvent) {
    e.preventDefault();
    // only send what changed: changing diet, allergies or city empties the cart
    const patch: Record<string, unknown> = {};
    if (addressLine !== user.addressLine) patch.addressLine = addressLine;
    if (city !== user.city) patch.city = city;
    if (diet !== user.diet) patch.diet = diet;
    if (allergens.join() !== user.allergens.join()) patch.allergens = allergens;
    if (budget !== user.defaultBudget) patch.defaultBudget = budget;
    try { onSaved((await api.updateProfile(patch)).user); }
    catch (err) { setError((err as Error).message); }
  }

  return (
    <div className="scrim" onClick={onClose} onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <form className="login sheet" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <h2>Your profile</h2>
        <p className="sub">Changing diet, allergies or city empties your cart.</p>
        <label htmlFor="addr">Delivery address</label>
        <input id="addr" value={addressLine} onChange={(e) => setAddress(e.target.value)} required maxLength={120} autoFocus />
        <label>Diet</label>
        <div className="segmented" role="radiogroup" aria-label="Diet">
          {DIETS.map(([id, label]) => (
            <button type="button" role="radio" aria-checked={diet === id} key={id} className={diet === id ? "on" : ""} onClick={() => setDiet(id)}>{label}</button>
          ))}
        </div>
        <div className="row">
          <div>
            <label htmlFor="pcity">City</label>
            <select id="pcity" value={city} onChange={(e) => setCity(e.target.value)}>{CITIES.map((c) => <option key={c}>{c}</option>)}</select>
          </div>
          <div>
            <label htmlFor="pbudget">Budget ₹</label>
            <input id="pbudget" type="number" min={100} value={budget} onChange={(e) => setBudget(Number(e.target.value))} />
          </div>
        </div>
        <label>Allergies</label>
        <div className="allergen-pills">
          {ALLERGENS.map((a) => (
            <button type="button" key={a} aria-pressed={allergens.includes(a)} className={allergens.includes(a) ? "on" : ""}
              onClick={() => setAllergens((x) => (x.includes(a) ? x.filter((y) => y !== a) : [...x, a]))}>
              {a.replace("_", " ")}
            </button>
          ))}
        </div>
        {error && <div className="err">{error}</div>}
        <button className="btn primary">Save</button>
        <button type="button" className="link demo-link" onClick={onClose}>Cancel</button>
      </form>
    </div>
  );
}
