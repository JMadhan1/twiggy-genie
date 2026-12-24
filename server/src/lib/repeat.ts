// Assistants retry, and people forget they already ordered. An order with the
// same dishes and quantities shortly after the last one is worth a second look.

export const REPEAT_WINDOW_MINUTES = 30;

export interface PastOrder {
  orderId: string;
  placedAt: Date;
  lines: { dishId: string; qty: number }[];
}

const signature = (lines: { dishId: string; qty: number }[]) => {
  const sums = new Map<string, number>();
  for (const l of lines) sums.set(l.dishId, (sums.get(l.dishId) ?? 0) + l.qty);
  return [...sums].map(([id, qty]) => `${id}x${qty}`).sort().join(",");
};

export function findRepeat(lines: { dishId: string; qty: number }[], past: PastOrder[], now = Date.now()) {
  const want = signature(lines);
  for (const o of past) {
    const minutesAgo = Math.round((now - o.placedAt.getTime()) / 60_000);
    if (minutesAgo <= REPEAT_WINDOW_MINUTES && signature(o.lines) === want) return { orderId: o.orderId, minutesAgo };
  }
  return null;
}
