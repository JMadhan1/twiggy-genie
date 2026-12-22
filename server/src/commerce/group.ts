// Group orders: the cart owner shares a link and friends add their own dishes.
// Each line is checked against THAT friend's diet and allergens, here in code.
import { randomBytes } from "node:crypto";
import { prisma } from "../db/client.js";
import { HttpError, normalizeDiet } from "./users.js";
import { toDishView } from "./restaurants.js";
import { voidConfirmations } from "./cart.js";
import { withLock } from "../lib/lock.js";
import { normalizeAllergens } from "../lib/normalize.js";
import { orderEvents } from "./simulator.js";
import { checkDishSafety } from "../guardrails/guardrails.js";
import type { UserProfile } from "../lib/types.js";

const MAX_LINES = 30;

export interface Eater {
  diet: string;
  allergens: string[];
}

/** Friend names reach the model through view_cart, so allow one short word only. */
export function cleanGuestName(name: string): string {
  const clean = name.trim();
  if (!/^\p{L}{1,16}$/u.test(clean)) throw new HttpError(400, "Use a first name: letters only, up to 16");
  return clean;
}

function asProfile(owner: UserProfile, eater: Eater): UserProfile {
  return { ...owner, diet: normalizeDiet(eater.diet), allergens: normalizeAllergens(eater.allergens) };
}

export async function shareCart(userId: string): Promise<{ code: string }> {
  const cart = await prisma.cart.findUnique({ where: { userId }, include: { items: true } });
  if (!cart?.restaurantId || cart.items.length === 0) {
    throw new HttpError(400, "Add a dish first, then invite friends to the same restaurant");
  }
  if (cart.shareCode) return { code: cart.shareCode };
  const code = randomBytes(9).toString("base64url");
  await prisma.cart.update({ where: { id: cart.id }, data: { shareCode: code } });
  return { code };
}

async function loadShared(code: string) {
  const cart = await prisma.cart.findUnique({
    where: { shareCode: code },
    include: { user: true, restaurant: { include: { dishes: true } }, items: { include: { dish: true } } },
  });
  if (!cart?.restaurant) throw new HttpError(404, "This group order has ended");
  return { ...cart, restaurant: cart.restaurant };
}

/** What a friend sees: only dishes that are safe for them. No address, no email. */
export async function viewGroup(code: string, eater: Eater) {
  const cart = await loadShared(code);
  const profile = asProfile(cart.user as unknown as UserProfile, eater);
  const views = cart.restaurant.dishes.map(toDishView);
  const dishes = views.filter((d) => checkDishSafety(d, profile).safe);
  return {
    restaurantName: cart.restaurant.name,
    host: cart.user.isEval ? "a friend" : cart.user.name,
    hidden: views.length - dishes.length,
    dishes: dishes.map((d) => ({ id: d.id, name: d.name, price: d.price, vegType: d.vegType, spiceLevel: d.spiceLevel })),
    items: cart.items.map((i) => ({ name: i.dish.name, qty: i.qty, guest: i.guest, lineTotal: i.qty * i.dish.price })),
  };
}

export function addGroupItem(code: string, guestName: string, eater: Eater, dishId: string, qty: number) {
  return withLock(`group:${code}`, () => addForGuest(code, guestName, eater, dishId, qty));
}

async function addForGuest(code: string, guestName: string, eater: Eater, dishId: string, qty: number) {
  const guest = cleanGuestName(guestName);
  const cart = await loadShared(code);
  if (!cart.restaurant.isOpen) throw new HttpError(409, `${cart.restaurant.name} is closed and can't take orders`);
  const dish = cart.restaurant.dishes.find((d) => d.id === dishId);
  if (!dish) throw new HttpError(404, "That dish is not on this restaurant's menu");

  const safety = checkDishSafety(toDishView(dish), asProfile(cart.user as unknown as UserProfile, eater));
  if (!safety.safe) throw new HttpError(422, `Not safe for ${guest}: ${safety.reasons.join("; ")}`);

  const existing = cart.items.find((i) => i.dishId === dishId && i.guest === guest);
  if (!existing && cart.items.length >= MAX_LINES) throw new HttpError(409, "This group order is full");
  if ((existing?.qty ?? 0) + qty > 10) throw new HttpError(400, "Up to 10 of one dish per person");

  await voidConfirmations(cart.userId);
  const limits = { guestDiet: normalizeDiet(eater.diet), guestAllergens: normalizeAllergens(eater.allergens) };
  await prisma.cartItem.upsert({
    where: { cartId_dishId_guest: { cartId: cart.id, dishId, guest } },
    create: { cartId: cart.id, dishId, guest, qty, ...limits },
    update: { qty: { increment: qty }, ...limits },
  });
  // tells the owner's open app to refresh its cart
  orderEvents.emit("update", { userId: cart.userId, orderId: "", status: "CART" });
  return viewGroup(code, eater);
}
