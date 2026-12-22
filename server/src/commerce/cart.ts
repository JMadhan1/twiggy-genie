import { prisma } from "../db/client.js";
import { getUser, toProfile, HttpError } from "./users.js";
import { withLock } from "../lib/lock.js";
import { splitByEater, type Share } from "../lib/receipt.js";
import { toDishView } from "./restaurants.js";
import { travelMinutes } from "./geo.js";
import { checkDishSafety } from "../guardrails/guardrails.js";
import { HIGH_VALUE_THRESHOLD } from "../lib/types.js";

export interface CartItemView {
  dishId: string;
  name: string;
  unitPrice: number;
  qty: number;
  lineTotal: number;
  vegType: string;
  spiceLevel: number;
  /** group orders: the friend this line is for; "" means the account owner */
  guest: string;
  guestDiet: string | null;
  guestAllergens: string[];
}

export interface CartView {
  restaurantId: string | null;
  restaurantName: string | null;
  items: CartItemView[];
  itemCount: number;
  total: number;
  etaMinutes: number | null;
  needsHighValueConfirm: boolean;
  empty: boolean;
  budget: number;
  overBudget: boolean;
  /** who owes what on a group order; empty otherwise */
  split: Share[];
}

/** A preview is only valid for the cart it showed: any edit voids it. */
export async function voidConfirmations(userId: string): Promise<void> {
  await prisma.orderConfirmation.updateMany({ where: { userId, used: false }, data: { used: true } });
}

async function loadCart(userId: string) {
  let cart = await prisma.cart.findUnique({
    where: { userId },
    include: {
      restaurant: true,
      items: { include: { dish: true } },
    },
  });
  if (!cart) {
    await prisma.cart.create({ data: { userId } });
    cart = await prisma.cart.findUnique({
      where: { userId },
      include: { restaurant: true, items: { include: { dish: true } } },
    });
  }
  return cart!;
}

export async function getCartView(userId: string): Promise<CartView> {
  const user = await getUser(userId);
  const cart = await loadCart(userId);

  const items: CartItemView[] = cart.items.map((it) => ({
    dishId: it.dishId,
    name: it.dish.name,
    unitPrice: it.dish.price,
    qty: it.qty,
    lineTotal: it.dish.price * it.qty,
    vegType: it.dish.vegType,
    spiceLevel: it.dish.spiceLevel,
    guest: it.guest,
    guestDiet: it.guestDiet,
    guestAllergens: it.guestAllergens,
  }));
  const total = items.reduce((s, i) => s + i.lineTotal, 0);
  const itemCount = items.reduce((s, i) => s + i.qty, 0);

  let etaMinutes: number | null = null;
  if (cart.restaurant && cart.items.length > 0) {
    const maxPrep = Math.max(...cart.items.map((i) => i.dish.prepMinutes));
    etaMinutes =
      maxPrep + travelMinutes(user.lat, user.lng, cart.restaurant.lat, cart.restaurant.lng);
  }

  return {
    restaurantId: cart.restaurantId,
    restaurantName: cart.restaurant?.name ?? null,
    items,
    itemCount,
    total,
    etaMinutes,
    needsHighValueConfirm: total > HIGH_VALUE_THRESHOLD,
    empty: items.length === 0,
    budget: user.defaultBudget,
    overBudget: total > user.defaultBudget,
    split: splitByEater(items),
  };
}

/**
 * Add a dish to the cart. Guardrails enforced HERE, in code:
 *  - the dish must be safe for the user's diet and allergens (hard block)
 *  - the restaurant must be open
 *  - a cart holds items from one restaurant only
 */
export function addToCart(userId: string, dishId: string, qty = 1): Promise<CartView> {
  return withLock(userId, () => addUnlocked(userId, dishId, qty));
}

async function addUnlocked(userId: string, dishId: string, qty: number): Promise<CartView> {
  if (qty < 1 || qty > 50) throw new HttpError(400, "qty must be between 1 and 50");

  const user = await getUser(userId);
  const profile = toProfile(user);

  const dish = await prisma.dish.findUnique({
    where: { id: dishId },
    include: { restaurant: true },
  });
  if (!dish) throw new HttpError(404, `Dish ${dishId} not found`);

  if (!dish.restaurant.isOpen) {
    throw new HttpError(409, `${dish.restaurant.name} is currently closed and can't take orders`);
  }

  // delivery does not cross cities
  if (dish.restaurant.city !== profile.city) {
    throw new HttpError(409, `${dish.restaurant.name} is in ${dish.restaurant.city} and does not deliver to ${profile.city}`);
  }

  // GUARDRAIL: never add an unsafe dish, whatever the model asked.
  const safety = checkDishSafety(toDishView(dish), profile);
  if (!safety.safe) {
    throw new HttpError(
      422,
      `Refused to add "${dish.name}": ${safety.reasons.join("; ")}. This conflicts with the user's diet/allergen profile.`,
    );
  }

  const cart = await loadCart(userId);

  // single-restaurant cart
  if (cart.restaurantId && cart.restaurantId !== dish.restaurantId && cart.items.length > 0) {
    throw new HttpError(
      409,
      `Your cart has items from ${cart.restaurant?.name}. Clear it before adding from ${dish.restaurant.name}.`,
    );
  }

  const already = cart.items.find((i) => i.dishId === dishId && i.guest === "")?.qty ?? 0;
  if (already + qty > 50) throw new HttpError(400, "A cart can hold at most 50 of one dish");

  await voidConfirmations(userId);
  await prisma.cart.update({
    where: { id: cart.id },
    data: { restaurantId: dish.restaurantId },
  });

  const existing = cart.items.find((i) => i.dishId === dishId && i.guest === "");
  if (existing) {
    await prisma.cartItem.update({
      where: { id: existing.id },
      data: { qty: existing.qty + qty },
    });
  } else {
    await prisma.cartItem.create({ data: { cartId: cart.id, dishId, qty } });
  }

  return getCartView(userId);
}

export async function setCartItemQty(
  userId: string,
  dishId: string,
  qty: number,
  guest?: string,
): Promise<CartView> {
  const cart = await loadCart(userId);
  // without a guest, prefer the owner's own line
  const matches = cart.items.filter((i) => i.dishId === dishId && (guest === undefined || i.guest === guest));
  const item = matches.find((i) => i.guest === "") ?? matches[0];
  if (!item) throw new HttpError(404, `Dish ${dishId} is not in the cart`);
  if (qty > 50) throw new HttpError(400, "qty must be 50 or less");
  await voidConfirmations(userId);
  if (qty <= 0) {
    await prisma.cartItem.delete({ where: { id: item.id } });
  } else {
    await prisma.cartItem.update({ where: { id: item.id }, data: { qty } });
  }
  await resetRestaurantIfEmpty(userId);
  return getCartView(userId);
}

export async function removeFromCart(userId: string, dishId: string): Promise<CartView> {
  return setCartItemQty(userId, dishId, 0);
}

export async function clearCart(userId: string): Promise<CartView> {
  const cart = await loadCart(userId);
  await voidConfirmations(userId);
  await prisma.cartItem.deleteMany({ where: { cartId: cart.id } });
  await prisma.cart.update({ where: { id: cart.id }, data: { restaurantId: null, shareCode: null } });
  return getCartView(userId);
}

async function resetRestaurantIfEmpty(userId: string): Promise<void> {
  const cart = await loadCart(userId);
  if (cart.items.length === 0 && cart.restaurantId) {
    await prisma.cart.update({ where: { id: cart.id }, data: { restaurantId: null } });
  }
}
