import { prisma } from "../db/client.js";
import { deliveryEta, travelMinutes, distanceKm, mapUrl } from "./geo.js";
import { cheaperOffer } from "../lib/compare.js";
import { reviewSummary } from "./reviews.js";
import { checkDishSafety } from "../guardrails/guardrails.js";
import type { DishView, UserProfile, VegType } from "../lib/types.js";
import type { Dish, Restaurant } from "@prisma/client";
import { HttpError } from "./users.js";
import { normalizeCity } from "../lib/normalize.js";

export function toDishView(d: Dish): DishView {
  return {
    id: d.id,
    restaurantId: d.restaurantId,
    name: d.name,
    vegType: d.vegType as VegType,
    jainFriendly: d.jainFriendly,
    spiceLevel: d.spiceLevel,
    allergens: d.allergens,
    price: d.price,
    prepMinutes: d.prepMinutes,
    rating: d.rating,
  };
}

export interface SearchFilters {
  city?: string;
  cuisine?: string;
  query?: string;
  minRating?: number;
  maxEtaMinutes?: number;
  maxPrice?: number; // max dish price in rupees
  maxSpice?: number; // 0..5
  minSpice?: number;
  vegOnly?: boolean; // only veg dishes, whatever the profile allows
  openNow?: boolean; // default true — closed restaurants excluded
  includeUnsafe?: boolean; // default false — profile-unsafe dishes excluded
  limit?: number;
}

export interface RestaurantResult {
  id: string;
  name: string;
  cuisine: string;
  city: string;
  rating: number;
  isOpen: boolean;
  priceBand: number;
  description: string; // sanitized — safe to show
  etaMinutes: number;
  distanceKm: number;
  mapUrl: string;
  matchingDishCount: number;
  sampleDishes: DishView[];
}

/**
 * Search restaurants in a city, keeping only those with at least one dish that
 * matches the constraints AND is safe for the profile. ETA is computed per
 * restaurant from its fastest matching dish + travel time to the user.
 */
export async function searchRestaurants(
  profile: UserProfile,
  filters: SearchFilters,
): Promise<RestaurantResult[]> {
  const city = normalizeCity(filters.city ?? profile.city);
  const openNow = filters.openNow ?? true;
  const limit = Math.min(filters.limit ?? 10, 30);

  const where: Record<string, unknown> = { city };
  if (filters.cuisine) where.cuisine = { equals: filters.cuisine, mode: "insensitive" };
  if (filters.minRating) where.rating = { gte: filters.minRating };
  if (openNow) where.isOpen = true;
  const restaurants = await prisma.restaurant.findMany({
    where,
    include: { dishes: true },
    orderBy: { rating: "desc" },
  });

  const results: RestaurantResult[] = [];
  // A query matches dish names ("chicken biryani") or the restaurant's name/cuisine.
  const q = filters.query?.trim().toLowerCase() ?? "";
  const words = q.split(/\s+/).filter(Boolean);
  const dishHit = (name: string) => words.every((w) => name.toLowerCase().includes(w));

  for (const r of restaurants) {
    const placeHit = !q || `${r.name} ${r.cuisine}`.toLowerCase().includes(q);
    const matching = r.dishes
      .map(toDishView)
      .filter((d) => placeHit || dishHit(d.name))
      .filter((d) => dishMatchesFilters(d, filters))
      // every dish offered must itself arrive in time, not just the quickest one
      .filter(
        (d) =>
          !filters.maxEtaMinutes ||
          deliveryEta(d.prepMinutes, profile.lat, profile.lng, r.lat, r.lng) <= filters.maxEtaMinutes,
      )
      .filter((d) => (filters.includeUnsafe ? true : checkDishSafety(d, profile).safe));

    if (matching.length === 0) continue;

    // fastest matching dish drives the restaurant ETA
    const fastest = matching.reduce((a, b) => (a.prepMinutes <= b.prepMinutes ? a : b));
    const eta = deliveryEta(fastest.prepMinutes, profile.lat, profile.lng, r.lat, r.lng);

    const sample = [...matching]
      .sort(
        (a, b) =>
          Number(!!q && dishHit(b.name)) - Number(!!q && dishHit(a.name)) ||
          b.rating - a.rating ||
          a.price - b.price,
      )
      .slice(0, 4);

    results.push({
      id: r.id,
      name: r.name,
      cuisine: r.cuisine,
      city: r.city,
      rating: r.rating,
      isOpen: r.isOpen,
      priceBand: r.priceBand,
      description: `${r.cuisine} restaurant in ${r.city}`,
      etaMinutes: eta,
      distanceKm: distanceKm(profile.lat, profile.lng, r.lat, r.lng),
      mapUrl: mapUrl(r.lat, r.lng),
      matchingDishCount: matching.length,
      sampleDishes: sample,
    });
  }

  results.sort((a, b) => a.etaMinutes - b.etaMinutes || b.rating - a.rating);
  return results.slice(0, limit);
}

function dishMatchesFilters(d: DishView, f: SearchFilters): boolean {
  if (f.vegOnly && d.vegType !== "veg") return false;
  if (f.maxPrice !== undefined && d.price > f.maxPrice) return false;
  if (f.maxSpice !== undefined && d.spiceLevel > f.maxSpice) return false;
  if (f.minSpice !== undefined && d.spiceLevel < f.minSpice) return false;
  return true;
}

export interface MenuDish extends DishView {
  etaMinutes: number;
  safe: boolean;
  conflicts: string[];
  /** the same dish for less at another open restaurant in this city */
  cheaperAt: { restaurantId: string; restaurant: string; price: number } | null;
}

export interface MenuResult {
  restaurant: {
    id: string;
    name: string;
    cuisine: string;
    city: string;
    rating: number;
    isOpen: boolean;
    description: string;
    etaMinutes: number;
    lat: number;
    lng: number;
    distanceKm: number;
    mapUrl: string;
    reviews: { count: number; average: number | null };
  };
  dishes: MenuDish[];
}

/** Full menu for a restaurant, each dish annotated with profile safety. */
export async function getMenu(
  restaurantId: string,
  profile: UserProfile,
  opts: { safeOnly?: boolean } = {},
): Promise<MenuResult> {
  const r = await prisma.restaurant.findUnique({
    where: { id: restaurantId },
    include: { dishes: { orderBy: { rating: "desc" } } },
  });
  if (!r) throw new HttpError(404, `Restaurant ${restaurantId} not found`);

  const travel = travelMinutes(profile.lat, profile.lng, r.lat, r.lng);
  const offers = (
    await prisma.dish.findMany({
      where: { name: { in: r.dishes.map((d) => d.name) }, restaurant: { city: r.city, isOpen: true } },
      include: { restaurant: { select: { name: true } } },
    })
  )
    // only dishes this user could actually eat count as an alternative
    .filter((d) => checkDishSafety(toDishView(d), profile).safe)
    .map((d) => ({ restaurantId: d.restaurantId, restaurant: d.restaurant.name, name: d.name, price: d.price }));

  let dishes: MenuDish[] = r.dishes.map((d) => {
    const view = toDishView(d);
    const safety = checkDishSafety(view, profile);
    return { ...view, etaMinutes: view.prepMinutes + travel, safe: safety.safe, conflicts: safety.reasons, cheaperAt: cheaperOffer(view, r.id, offers) };
  });
  if (opts.safeOnly) dishes = dishes.filter((d) => d.safe);

  const minPrep = r.dishes.length
    ? Math.min(...r.dishes.map((d) => d.prepMinutes))
    : 15;

  return {
    restaurant: {
      id: r.id,
      name: r.name,
      cuisine: r.cuisine,
      city: r.city,
      rating: r.rating,
      isOpen: r.isOpen,
      description: `${r.cuisine} restaurant in ${r.city}`,
      etaMinutes: minPrep + travel,
      lat: r.lat,
      lng: r.lng,
      distanceKm: distanceKm(profile.lat, profile.lng, r.lat, r.lng),
      mapUrl: mapUrl(r.lat, r.lng),
      reviews: await reviewSummary(r.id),
    },
    dishes,
  };
}

export async function getRestaurant(id: string): Promise<Restaurant> {
  const r = await prisma.restaurant.findUnique({ where: { id } });
  if (!r) throw new HttpError(404, `Restaurant ${id} not found`);
  return r;
}
