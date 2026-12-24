import { useEffect, useState } from "react";
import { api, type MenuView, type ReviewsView } from "../lib/api.ts";

interface Props {
  restaurantId: string;
  onClose: () => void;
}

const ZOOM = 15;
const TILE = 256;

/** Plain OpenStreetMap tiles with the restaurant pinned in the middle. */
function MiniMap({ lat, lng, name }: { lat: number; lng: number; name: string }) {
  const n = 2 ** ZOOM;
  const x = ((lng + 180) / 360) * n;
  const rad = (lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
  const tiles = [-1, 0, 1].flatMap((dy) => [-2, -1, 0, 1, 2].map((dx) => ({ tx: Math.floor(x) + dx, ty: Math.floor(y) + dy })));
  return (
    <div className="minimap" role="img" aria-label={`Map showing ${name}`}>
      {tiles.map(({ tx, ty }) => (
        <img
          key={`${tx}-${ty}`}
          src={`https://tile.openstreetmap.org/${ZOOM}/${tx}/${ty}.png`}
          alt=""
          style={{ left: `calc(50% + ${(tx - x) * TILE}px)`, top: `calc(50% + ${(ty - y) * TILE}px)` }}
        />
      ))}
      <span className="pin" />
      <small>© OpenStreetMap contributors</small>
    </div>
  );
}

/** Where a restaurant is, what it costs compared with others, and what diners said. */
export function RestaurantSheet({ restaurantId, onClose }: Props) {
  const [menu, setMenu] = useState<MenuView | null>(null);
  const [reviews, setReviews] = useState<ReviewsView | null>(null);
  const [stars, setStars] = useState(5);
  const [text, setText] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([api.menu(restaurantId), api.reviews(restaurantId)])
      .then(([m, r]) => { setMenu(m); setReviews(r); })
      .catch((e) => setError((e as Error).message));
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [restaurantId, onClose]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try { setReviews(await api.review(restaurantId, stars, text)); setText(""); }
    catch (x) { setError((x as Error).message); }
  }

  const r = menu?.restaurant;
  return (
    <div className="sheet-back" onClick={onClose}>
      <section className="sheet" role="dialog" aria-modal="true" aria-label={r?.name ?? "Restaurant"} onClick={(e) => e.stopPropagation()}>
        <button className="btn ghost sheet-close" onClick={onClose}>Close</button>
        {error && <p className="warn" role="alert">{error}</p>}
        {!r ? !error && <p>Loading…</p> : (
          <>
            <h3>{r.name}</h3>
            <p>★ {r.rating} · {r.distanceKm} km away · about {r.etaMinutes} min</p>
            <MiniMap lat={r.lat} lng={r.lng} name={r.name} />
            <p><a href={r.mapUrl} target="_blank" rel="noreferrer">Open in a full map</a> · <small>Location from the demo dataset</small></p>

            <h4>Prices</h4>
            <ul className="prices">
              {menu.dishes.filter((d) => d.safe).slice(0, 8).map((d) => (
                <li key={d.id}>
                  <span>{d.name}</span><b>₹{d.price}</b>
                  <small>{d.cheaperAt ? `₹${d.cheaperAt.price} at ${d.cheaperAt.restaurant}` : "No other restaurant in this city has it cheaper"}</small>
                </li>
              ))}
            </ul>

            <h4>Reviews from delivered orders</h4>
            {reviews?.count ? <p>★ {reviews.average} from {reviews.count}</p> : <p>No reviews yet.</p>}
            {reviews?.reviews.map((v, i) => (
              <p className="review" key={i}><b>{"★".repeat(v.stars)}</b> {v.text} <small>{v.mine ? "You" : v.by}</small></p>
            ))}
            {reviews?.canReview ? (
              <form onSubmit={submit} className="review-form">
                <label>Stars
                  <select value={stars} onChange={(e) => setStars(Number(e.target.value))}>
                    {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
                <input value={text} maxLength={200} onChange={(e) => setText(e.target.value)} placeholder="How was it?" aria-label="Your review" />
                <button className="btn">Post</button>
              </form>
            ) : <small>You can review after an order from here is delivered.</small>}
          </>
        )}
      </section>
    </div>
  );
}
