// "Is this cheaper somewhere else?" answered only from menus we actually hold.
export interface Offer {
  restaurantId: string;
  restaurant: string;
  name: string;
  price: number;
}

/** The cheapest offer of the same dish, if it beats this price. */
export function cheaperOffer(dish: { name: string; price: number }, here: string, offers: Offer[]) {
  let best: Offer | null = null;
  for (const o of offers) {
    if (o.restaurantId === here || o.name !== dish.name || o.price >= dish.price) continue;
    if (!best || o.price < best.price) best = o;
  }
  return best ? { restaurantId: best.restaurantId, restaurant: best.restaurant, price: best.price } : null;
}
