import { prisma } from "../db/client.js";
import { getUser, toProfile, normalizeDiet, HttpError } from "./users.js";
import { toDishView } from "./restaurants.js";
import { travelMinutes } from "./geo.js";
import { getCartView, clearCart, voidConfirmations } from "./cart.js";
import { checkDishSafety } from "../guardrails/guardrails.js";
import { CONFIRMATION_TTL_MS, HIGH_VALUE_THRESHOLD } from "../lib/types.js";
import { orderEvents } from "./simulator.js";
import { withLock } from "../lib/lock.js";
import { findRepeat } from "../lib/repeat.js";
import { splitByEater, kitchenNote, ALLERGY_CAVEAT, type Share } from "../lib/receipt.js";
import type { OrderStatus } from "@prisma/client";

interface SnapshotItem {
  dishId: string;
  name: string;
  unitPrice: number;
  qty: number;
  /** set on group-order lines, with that friend's own limits */
  guest?: string;
  guestDiet?: string;
  guestAllergens?: string[];
}
interface OrderSnapshot {
  restaurantId: string;
  restaurantName: string;
  items: SnapshotItem[];
  total: number;
  etaMinutes: number;
  deliveryAddress: string;
  city: string;
  kitchenNote?: string;
}

/** Orders from the last 30 days that were not cancelled, newest first. */
async function recentOrders(userId: string) {
  return prisma.order.findMany({
    where: { userId, status: { not: "CANCELLED" }, placedAt: { gt: new Date(Date.now() - 30 * 86_400_000) } },
    include: { items: true },
    orderBy: { placedAt: "desc" },
  });
}

const asPast = (orders: Awaited<ReturnType<typeof recentOrders>>) =>
  orders.map((o) => ({ orderId: o.id, placedAt: o.placedAt, lines: o.items }));

export interface PreviewResult {
  confirmationId: string;
  restaurantId: string;
  restaurantName: string;
  items: SnapshotItem[];
  total: number;
  etaMinutes: number;
  deliveryAddress: string;
  expiresAt: string;
  needsHighValueConfirm: boolean;
  budget: number;
  overBudget: boolean;
  split: Share[];
  /** saved with the order for the kitchen */
  kitchenNote: string;
  allergyCaveat: string;
  /** an identical order placed in the last 30 minutes, if any */
  repeatOf: { orderId: string; minutesAgo: number } | null;
  /** total of this account's orders in the last 30 days, before this one */
  spentLast30Days: number;
  message: string;
}

/**
 * preview_order — freezes the current cart into an immutable confirmation and
 * returns a confirmation id. The delivery address is taken from the user's
 * PROFILE here, never from any tool/restaurant text (injection defense).
 */
export async function previewOrder(userId: string): Promise<PreviewResult> {
  const user = await getUser(userId);
  const profile = toProfile(user);
  const cart = await prisma.cart.findUnique({
    where: { userId },
    include: { restaurant: true, items: { include: { dish: true } } },
  });

  if (!cart || cart.items.length === 0) throw new HttpError(400, "Your cart is empty");
  if (!cart.restaurant) throw new HttpError(400, "Cart has no restaurant");
  if (!cart.restaurant.isOpen) {
    throw new HttpError(409, `${cart.restaurant.name} is closed and can't take orders`);
  }

  // Defense in depth: re-validate every line against the profile.
  for (const it of cart.items) {
    const eater = it.guest
      ? { ...profile, diet: normalizeDiet(it.guestDiet ?? "veg"), allergens: it.guestAllergens }
      : profile;
    const safety = checkDishSafety(toDishView(it.dish), eater);
    if (!safety.safe) {
      throw new HttpError(
        422,
        `Cannot preview: "${it.dish.name}" ${safety.reasons.join("; ")}. Remove it first.`,
      );
    }
  }

  const items: SnapshotItem[] = cart.items.map((it) => ({
    dishId: it.dishId,
    name: it.dish.name,
    unitPrice: it.dish.price,
    qty: it.qty,
    ...(it.guest ? { guest: it.guest, guestDiet: it.guestDiet ?? "veg", guestAllergens: it.guestAllergens } : {}),
  }));
  const total = items.reduce((s, i) => s + i.unitPrice * i.qty, 0);
  const maxPrep = Math.max(...cart.items.map((i) => i.dish.prepMinutes));
  const eta = maxPrep + travelMinutes(user.lat, user.lng, cart.restaurant.lat, cart.restaurant.lng);

  const snapshot: OrderSnapshot = {
    restaurantId: cart.restaurantId!,
    restaurantName: cart.restaurant.name,
    items,
    total,
    etaMinutes: eta,
    deliveryAddress: user.addressLine, // from profile, trusted
    city: user.city,
    kitchenNote: kitchenNote(items, profile.allergens),
  };

  // only the newest preview can be placed
  await voidConfirmations(userId);
  const confirmation = await prisma.orderConfirmation.create({
    data: {
      userId,
      restaurantId: cart.restaurantId!,
      snapshot: snapshot as unknown as object,
      totalAmount: total,
      expiresAt: new Date(Date.now() + CONFIRMATION_TTL_MS),
    },
  });

  const needsHighValueConfirm = total > HIGH_VALUE_THRESHOLD;
  const past = await recentOrders(userId);
  const repeatOf = findRepeat(items, asPast(past));
  const spentLast30Days = past.reduce((s, o) => s + o.totalAmount, 0);
  return {
    confirmationId: confirmation.id,
    restaurantId: snapshot.restaurantId,
    restaurantName: snapshot.restaurantName,
    items,
    total,
    etaMinutes: eta,
    deliveryAddress: snapshot.deliveryAddress,
    expiresAt: confirmation.expiresAt.toISOString(),
    needsHighValueConfirm,
    budget: user.defaultBudget,
    overBudget: total > user.defaultBudget,
    split: splitByEater(items),
    kitchenNote: snapshot.kitchenNote ?? "",
    allergyCaveat: snapshot.kitchenNote ? ALLERGY_CAVEAT : "",
    repeatOf,
    spentLast30Days,
    message: repeatOf
      ? `The same items were ordered ${repeatOf.minutesAgo} minutes ago (order ${repeatOf.orderId}). Tell the user and ask if they really want it again.`
      : needsHighValueConfirm
      ? `This order is ₹${total} (over ₹${HIGH_VALUE_THRESHOLD}). Confirm again that the user really wants to spend this much before placing.`
      : total > user.defaultBudget
        ? `This is ₹${total - user.defaultBudget} over the user's ₹${user.defaultBudget} budget. Say so, and get an explicit "yes" before calling place_order.`
        : `Show this summary to the user and get an explicit "yes" before calling place_order.`,
  };
}

export interface OrderView {
  orderId: string;
  restaurantId: string;
  restaurantName: string;
  status: OrderStatus;
  items: SnapshotItem[];
  total: number;
  etaMinutes: number;
  deliveryAddress: string;
  placedAt: string;
  timeline: { status: OrderStatus; at: string | null }[];
}

/** Latest confirmation that could still be placed, if any. */
export async function getPendingConfirmation(userId: string): Promise<string | null> {
  const c = await prisma.orderConfirmation.findFirst({
    where: { userId, used: false, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
  });
  return c?.id ?? null;
}

/**
 * place_order — ONLY succeeds with a valid, unused, unexpired confirmation id
 * belonging to this user. There is no code path that creates an Order without
 * one. This is why confirmation lives in code, not the prompt.
 */
export function placeOrder(userId: string, confirmationId: string): Promise<OrderView> {
  return withLock(`order:${userId}`, () => placeUnlocked(userId, confirmationId));
}

async function placeUnlocked(userId: string, confirmationId: string): Promise<OrderView> {
  if (!confirmationId || typeof confirmationId !== "string") {
    throw new HttpError(400, "A confirmation id from preview_order is required");
  }
  const confirmation = await prisma.orderConfirmation.findUnique({
    where: { id: confirmationId },
  });
  if (!confirmation || confirmation.userId !== userId) {
    throw new HttpError(403, "Invalid confirmation id. Call preview_order first.");
  }
  if (confirmation.used) {
    throw new HttpError(409, "This confirmation was already used. Call preview_order again.");
  }
  if (confirmation.expiresAt.getTime() < Date.now()) {
    throw new HttpError(410, "This confirmation has expired. Call preview_order again.");
  }

  const snapshot = confirmation.snapshot as unknown as OrderSnapshot;

  // Re-validate safety against the live profile one more time.
  const user = await getUser(userId);
  const profile = toProfile(user);
  const dishes = await prisma.dish.findMany({
    where: { id: { in: snapshot.items.map((i) => i.dishId) } },
  });
  for (const line of snapshot.items) {
    const d = dishes.find((x) => x.id === line.dishId);
    if (!d) throw new HttpError(404, `Dish ${line.dishId} is no longer on the menu`);
    const eater = line.guest
      ? { ...profile, diet: normalizeDiet(line.guestDiet ?? "veg"), allergens: line.guestAllergens ?? [] }
      : profile;
    const safety = checkDishSafety(toDishView(d), eater);
    if (!safety.safe) {
      throw new HttpError(422, `Cannot place order: "${d.name}" ${safety.reasons.join("; ")}`);
    }
  }

  // GUARDRAIL: a high-value or repeated order is refused once, so the user is asked again.
  const repeatOf = findRepeat(snapshot.items, asPast(await recentOrders(userId)));
  const reasons = [
    ...(snapshot.total > HIGH_VALUE_THRESHOLD ? [`it is ₹${snapshot.total}, over ₹${HIGH_VALUE_THRESHOLD}`] : []),
    ...(repeatOf ? [`the same items were ordered ${repeatOf.minutesAgo} minutes ago`] : []),
  ];
  if (reasons.length && !confirmation.reconfirmAsked) {
    await prisma.orderConfirmation.update({ where: { id: confirmation.id }, data: { reconfirmAsked: true } });
    throw new HttpError(
      409,
      `Not placed yet because ${reasons.join(" and ")}. Ask the user to confirm again, then call place_order with the same confirmation id.`,
    );
  }

  const order = await prisma.$transaction(async (tx) => {
    // Claim the confirmation first, so two parallel calls cannot both order.
    const claimed = await tx.orderConfirmation.updateMany({
      where: { id: confirmation.id, used: false },
      data: { used: true },
    });
    if (claimed.count !== 1) throw new HttpError(409, "This confirmation was already used.");
    const created = await tx.order.create({
      data: {
        userId,
        restaurantId: snapshot.restaurantId,
        status: "PLACED",
        totalAmount: snapshot.total,
        addressLine: snapshot.deliveryAddress, // trusted, from profile snapshot
        etaMinutes: snapshot.etaMinutes,
        confirmationId: confirmation.id,
        items: {
          create: snapshot.items.map((i) => ({
            dishId: i.dishId,
            name: i.guest ? `${i.name} (for ${i.guest})` : i.name,
            price: i.unitPrice,
            qty: i.qty,
          })),
        },
      },
    });
    return created;
  });

  await clearCart(userId);
  orderEvents.emit("update", { userId, orderId: order.id, status: "PLACED" });
  return getOrderView(userId, order.id);
}

export async function getOrderView(userId: string, orderId: string): Promise<OrderView> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { restaurant: true, items: true },
  });
  if (!order || order.userId !== userId) throw new HttpError(404, `Order ${orderId} not found`);

  return {
    orderId: order.id,
    restaurantId: order.restaurantId,
    restaurantName: order.restaurant.name,
    status: order.status,
    items: order.items.map((i) => ({
      dishId: i.dishId,
      name: i.name,
      unitPrice: i.price,
      qty: i.qty,
    })),
    total: order.totalAmount,
    etaMinutes: order.etaMinutes,
    deliveryAddress: order.addressLine,
    placedAt: order.placedAt.toISOString(),
    timeline: [
      { status: "PLACED", at: order.placedAt?.toISOString() ?? null },
      { status: "ACCEPTED", at: order.acceptedAt?.toISOString() ?? null },
      { status: "PREPARING", at: order.preparingAt?.toISOString() ?? null },
      { status: "OUT_FOR_DELIVERY", at: order.outForDeliveryAt?.toISOString() ?? null },
      { status: "DELIVERED", at: order.deliveredAt?.toISOString() ?? null },
    ],
  };
}

/** track_order — latest order if no id supplied. */
export async function trackOrder(userId: string, orderId?: string): Promise<OrderView> {
  if (orderId) return getOrderView(userId, orderId);
  const latest = await prisma.order.findFirst({
    where: { userId },
    orderBy: { placedAt: "desc" },
  });
  if (!latest) throw new HttpError(404, "You have no orders yet");
  return getOrderView(userId, latest.id);
}

export async function cancelOrder(userId: string, orderId: string): Promise<OrderView> {
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order || order.userId !== userId) throw new HttpError(404, `Order ${orderId} not found`);

  const cancellable: OrderStatus[] = ["PLACED", "ACCEPTED", "PREPARING"];
  if (!cancellable.includes(order.status)) {
    throw new HttpError(
      409,
      `Order is ${order.status} and can no longer be cancelled (only before it's out for delivery).`,
    );
  }
  // only if it has not moved on since we looked
  const done = await prisma.order.updateMany({
    where: { id: orderId, status: { in: cancellable } },
    data: { status: "CANCELLED", cancelledAt: new Date() },
  });
  if (done.count !== 1) throw new HttpError(409, "The order just went out for delivery and can no longer be cancelled.");
  orderEvents.emit("update", { userId, orderId, status: "CANCELLED" });
  return getOrderView(userId, orderId);
}

export async function listOrders(userId: string, limit = 10): Promise<OrderView[]> {
  const orders = await prisma.order.findMany({
    where: { userId },
    orderBy: { placedAt: "desc" },
    take: limit,
  });
  return Promise.all(orders.map((o) => getOrderView(userId, o.id)));
}
