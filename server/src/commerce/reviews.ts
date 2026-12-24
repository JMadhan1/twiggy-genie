import { prisma } from "../db/client.js";
import { HttpError } from "./users.js";

export async function reviewSummary(restaurantId: string) {
  const s = await prisma.review.aggregate({ where: { restaurantId }, _avg: { stars: true }, _count: true });
  return { count: s._count, average: s._avg.stars === null ? null : Math.round(s._avg.stars * 10) / 10 };
}

/** Review text is for the web page only. It is never given to a model or an MCP tool. */
export async function listReviews(restaurantId: string, userId: string) {
  const [rows, delivered] = await Promise.all([
    prisma.review.findMany({
      where: { restaurantId },
      include: { user: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    hasDeliveredOrder(userId, restaurantId),
  ]);
  return {
    ...(await reviewSummary(restaurantId)),
    canReview: delivered,
    reviews: rows.map((r) => ({
      by: r.user.name.split(" ")[0] || "Guest",
      stars: r.stars,
      text: r.text,
      at: r.createdAt.toISOString(),
      mine: r.userId === userId,
    })),
  };
}

async function hasDeliveredOrder(userId: string, restaurantId: string): Promise<boolean> {
  return (await prisma.order.count({ where: { userId, restaurantId, status: "DELIVERED" } })) > 0;
}

export async function saveReview(userId: string, restaurantId: string, stars: number, text: string) {
  if (!(await hasDeliveredOrder(userId, restaurantId))) {
    throw new HttpError(403, "You can review a restaurant after an order from it has been delivered.");
  }
  await prisma.review.upsert({
    where: { userId_restaurantId: { userId, restaurantId } },
    create: { userId, restaurantId, stars, text },
    update: { stars, text },
  });
  return listReviews(restaurantId, userId);
}
