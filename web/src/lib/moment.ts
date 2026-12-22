// "What suits right now": time of day, plus live weather from Open-Meteo (free, no key).
// Only the city centre is sent, never the user's address.
import type { Food } from "./art.tsx";

export interface Moment {
  line: string;
  food: Food;
  title: string;
  text: string;
}

const CENTRES: Record<string, [number, number]> = {
  Bengaluru: [12.97, 77.59], Mumbai: [19.08, 72.88], Delhi: [28.61, 77.21],
  Pune: [18.52, 73.86], Hyderabad: [17.39, 78.49], Chennai: [13.08, 80.27],
};

function byHour(hour: number): Moment {
  if (hour < 11) return { line: "Breakfast time", food: "dosa", title: "Morning plate", text: "A quick South Indian breakfast under ₹200" };
  if (hour < 16) return { line: "Lunch time", food: "thali", title: "Proper lunch", text: "A filling lunch within my budget" };
  if (hour < 19) return { line: "Snack o'clock", food: "chaat", title: "Evening snack", text: "An evening snack under ₹200" };
  if (hour < 23) return { line: "Dinner time", food: "curry", title: "Tonight's dinner", text: "Dinner within my budget that arrives in 40 minutes" };
  return { line: "Late night", food: "noodles", title: "Midnight craving", text: "Something quick that is open right now" };
}

export async function getMoment(city: string): Promise<Moment> {
  const base = byHour(new Date().getHours());
  const at = CENTRES[city];
  if (!at) return base;
  try {
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${at[0]}&longitude=${at[1]}&current=temperature_2m,precipitation`);
    const { current } = (await res.json()) as { current: { temperature_2m: number; precipitation: number } };
    const temp = Math.round(current.temperature_2m);
    if (current.precipitation > 0.1)
      return { line: `Raining in ${city}, ${temp}°C`, food: "noodles", title: "Rainy day fix", text: "Something hot and spicy for a rainy day" };
    if (temp >= 32)
      return { line: `${temp}°C in ${city}`, food: "salad", title: "Beat the heat", text: "Something light and cooling" };
    return { ...base, line: `${base.line} · ${temp}°C in ${city}` };
  } catch {
    return base;
  }
}
