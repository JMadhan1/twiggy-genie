import { EventEmitter } from "node:events";
import { prisma } from "../db/client.js";
import { env } from "../lib/env.js";
import type { OrderStatus } from "@prisma/client";

// Emits "update" with { userId, orderId, status } whenever an order advances.
// The web app / MCP can subscribe for live tracking (G3).
export const orderEvents = new EventEmitter();
orderEvents.setMaxListeners(0);

const ORDER_FLOW: OrderStatus[] = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

const STAGE_TIMESTAMP: Record<OrderStatus, string | null> = {
  PLACED: "placedAt",
  ACCEPTED: "acceptedAt",
  PREPARING: "preparingAt",
  OUT_FOR_DELIVERY: "outForDeliveryAt",
  DELIVERED: "deliveredAt",
  CANCELLED: "cancelledAt",
};

let timer: NodeJS.Timeout | null = null;

/**
 * Single global ticker. Every few seconds it advances any non-terminal order to
 * the next lifecycle stage once it has spent SIM_STAGE_SECONDS in the current
 * one. Driving it off DB timestamps (not per-order setTimeout) means it survives
 * restarts and never double-fires.
 */
export function startSimulator(): void {
  if (timer) return;
  const stageMs = env.SIM_STAGE_SECONDS * 1000;
  timer = setInterval(() => {
    void tick(stageMs).catch((e) => console.error("[simulator] tick error", e));
  }, 2000);
  // don't keep the process alive just for the ticker
  if (typeof timer.unref === "function") timer.unref();
}

export function stopSimulator(): void {
  if (timer) clearInterval(timer);
  timer = null;
}

async function tick(stageMs: number): Promise<void> {
  const active = await prisma.order.findMany({
    where: { status: { in: ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY"] } },
  });
  const now = Date.now();
  for (const order of active) {
    const idx = ORDER_FLOW.indexOf(order.status);
    if (idx < 0 || idx >= ORDER_FLOW.length - 1) continue;

    const enteredField = STAGE_TIMESTAMP[order.status];
    const enteredAt = enteredField
      ? ((order as unknown as Record<string, Date | null>)[enteredField] ?? order.placedAt)
      : order.placedAt;
    if (now - new Date(enteredAt).getTime() < stageMs) continue;

    const next = ORDER_FLOW[idx + 1]!;
    const nextField = STAGE_TIMESTAMP[next]!;
    // skip if it was cancelled or moved since the list was read
    const moved = await prisma.order.updateMany({
      where: { id: order.id, status: order.status },
      data: { status: next, [nextField]: new Date() },
    });
    if (moved.count !== 1) continue;
    orderEvents.emit("update", { userId: order.userId, orderId: order.id, status: next });
  }
}
