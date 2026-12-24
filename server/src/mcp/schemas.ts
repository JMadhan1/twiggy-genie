// Typed OUTPUT schemas for the eight MCP tools. Objects are "loose" so that a
// new field never makes a client reject a valid result.
import { z } from "zod";

const o = z.looseObject;

const dish = o({
  id: z.string(), name: z.string(), vegType: z.enum(["veg", "egg", "nonveg"]),
  jainFriendly: z.boolean(), spiceLevel: z.number(), allergens: z.array(z.string()),
  price: z.number(), prepMinutes: z.number(), rating: z.number(),
});

const line = o({ dishId: z.string(), name: z.string(), unitPrice: z.number(), qty: z.number() });

const split = z.array(o({ who: z.string(), amount: z.number() }));

const cart = {
  restaurantId: z.string().nullable(),
  restaurantName: z.string().nullable(),
  items: z.array(line),
  itemCount: z.number(),
  total: z.number(),
  etaMinutes: z.number().nullable(),
  needsHighValueConfirm: z.boolean(),
  empty: z.boolean(),
  budget: z.number(),
  overBudget: z.boolean(),
  split,
};

const order = {
  orderId: z.string(),
  restaurantId: z.string(),
  restaurantName: z.string(),
  status: z.enum(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"]),
  items: z.array(line),
  total: z.number(),
  etaMinutes: z.number(),
  deliveryAddress: z.string(),
  placedAt: z.string(),
  timeline: z.array(o({ status: z.string(), at: z.string().nullable() })),
};

export const outputShapes: Record<string, z.ZodRawShape> = {
  search_restaurants: {
    results: z.array(o({
      id: z.string(), name: z.string(), cuisine: z.string(), city: z.string(), rating: z.number(),
      isOpen: z.boolean(), priceBand: z.number(), description: z.string(), etaMinutes: z.number(),
      distanceKm: z.number(), mapUrl: z.string(),
      matchingDishCount: z.number(), sampleDishes: z.array(dish),
    })),
  },
  get_menu: {
    restaurant: o({
      id: z.string(), name: z.string(), cuisine: z.string(), isOpen: z.boolean(), etaMinutes: z.number(),
      lat: z.number(), lng: z.number(), distanceKm: z.number(), mapUrl: z.string(),
      reviews: o({ count: z.number(), average: z.number().nullable() }),
    }),
    dishes: z.array(dish.extend({ safe: z.boolean(), conflicts: z.array(z.string()), etaMinutes: z.number(),
      cheaperAt: o({ restaurantId: z.string(), restaurant: z.string(), price: z.number() }).nullable(),
    })),
  },
  add_to_cart: cart,
  view_cart: cart,
  preview_order: {
    confirmationId: z.string(), restaurantId: z.string(), restaurantName: z.string(),
    items: z.array(line), total: z.number(), etaMinutes: z.number(), deliveryAddress: z.string(),
    expiresAt: z.string(), needsHighValueConfirm: z.boolean(), message: z.string(),
    budget: z.number(), overBudget: z.boolean(),
    split, kitchenNote: z.string(), allergyCaveat: z.string(),
    repeatOf: o({ orderId: z.string(), minutesAgo: z.number() }).nullable(), spentLast30Days: z.number(),
  },
  place_order: order,
  track_order: order,
  cancel_order: order,
};
