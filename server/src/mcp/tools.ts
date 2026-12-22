// ===========================================================================
// THE TOOL CORE — one definition of the 8 Twiggy tools, used by BOTH the MCP
// server (mcp/server.ts) and the Genie web agent (agent/genie.ts). Because the
// handlers call the same guarded service layer, an external MCP client and
// Genie get byte-for-byte identical behaviour and safety.
//
// Tool names are FIXED by the brief — do not rename:
//   search_restaurants, get_menu, add_to_cart, view_cart,
//   preview_order, place_order, track_order, cancel_order
// ===========================================================================

import { z } from "zod";
import { getUser, toProfile } from "../commerce/users.js";
import { searchRestaurants, getMenu } from "../commerce/restaurants.js";
import {
  getCartView,
  addToCart,
  clearCart,
  removeFromCart,
  setCartItemQty,
} from "../commerce/cart.js";
import {
  previewOrder,
  placeOrder,
  trackOrder,
  cancelOrder,
} from "../commerce/orders.js";

export interface ToolDef {
  name: string;
  title: string;
  description: string;
  inputShape: z.ZodRawShape;
  handler: (userId: string, args: Record<string, unknown>) => Promise<unknown>;
}

export const tools: ToolDef[] = [
  {
    name: "search_restaurants",
    title: "Search restaurants",
    description:
      "Search restaurants in the user's city with filters. Results ALREADY exclude dishes that break the user's diet or contain their allergens, and exclude closed restaurants by default. Each result includes a computed delivery ETA (prep + travel) and a few sample safe dishes. Use maxPrice for 'under ₹X', maxEtaMinutes for 'arrives in X minutes', maxSpice/minSpice for spice, cuisine or query for a kind of food.",
    inputShape: {
      query: z.string().optional().describe("free-text, e.g. 'biryani' or a restaurant name"),
      cuisine: z
        .string()
        .optional()
        .describe("one of: South Indian, North Indian, Chinese, Biryani, Street Food, Healthy, Desserts, Seafood"),
      city: z.string().optional().describe("defaults to the user's city"),
      maxPrice: z.number().optional().describe("max dish price in rupees"),
      maxSpice: z.number().min(0).max(5).optional(),
      minSpice: z.number().min(0).max(5).optional(),
      minRating: z.number().optional(),
      vegOnly: z.boolean().optional().describe("only vegetarian dishes"),
      maxEtaMinutes: z.number().optional().describe("max delivery ETA in minutes"),
      openNow: z.boolean().optional().describe("default true; closed restaurants excluded"),
      limit: z.number().optional().describe("max results, default 10"),
    },
    handler: async (userId, args) => {
      const profile = toProfile(await getUser(userId));
      return searchRestaurants(profile, args);
    },
  },
  {
    name: "get_menu",
    title: "Get menu",
    description:
      "Get the full menu for a restaurant id (e.g. R001). Every dish is annotated with `safe` and `conflicts` for the current user's diet/allergens. Pass safeOnly=true to return only dishes the user can eat.",
    inputShape: {
      restaurantId: z.string().describe("restaurant id like R001"),
      safeOnly: z.boolean().optional().describe("only return dishes safe for the user"),
    },
    handler: async (userId, args) => {
      const profile = toProfile(await getUser(userId));
      return getMenu(String(args.restaurantId), profile, {
        safeOnly: Boolean(args.safeOnly),
      });
    },
  },
  {
    name: "add_to_cart",
    title: "Add to cart",
    description:
      "Add a dish (by id, e.g. D0001) to the cart. The server REFUSES to add any dish that breaks the user's diet or contains their allergens, or from a closed restaurant — so a rejection here is a hard safety rule, not a suggestion. A cart holds items from one restaurant only.",
    inputShape: {
      dishId: z.string().describe("dish id like D0001"),
      qty: z.number().int().min(1).max(50).optional().describe("default 1"),
    },
    handler: async (userId, args) =>
      addToCart(userId, String(args.dishId), Number(args.qty ?? 1)),
  },
  {
    name: "view_cart",
    title: "View cart",
    description:
      "View the current cart: items, line totals, grand total, delivery ETA, and whether the total is high-value (over ₹2000, which needs an extra confirmation).",
    inputShape: {},
    handler: async (userId) => getCartView(userId),
  },
  {
    name: "preview_order",
    title: "Preview order",
    description:
      "Freeze the current cart and return a confirmation id plus the full order summary (items, total, ETA, delivery address). You MUST call this and show the summary to the user, and get an explicit 'yes', before place_order. The confirmation id expires in 10 minutes.",
    inputShape: {},
    handler: async (userId) => previewOrder(userId),
  },
  {
    name: "place_order",
    title: "Place order",
    description:
      "Place the order. Requires a valid, unexpired confirmation id from preview_order — it will FAIL without one. Only call this after the user has explicitly confirmed the previewed order.",
    inputShape: {
      confirmationId: z.string().describe("the id returned by preview_order"),
    },
    handler: async (userId, args) => placeOrder(userId, String(args.confirmationId)),
  },
  {
    name: "track_order",
    title: "Track order",
    description:
      "Track an order's live status (PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED). Omit orderId to track the most recent order.",
    inputShape: {
      orderId: z.string().optional().describe("defaults to the latest order"),
    },
    handler: async (userId, args) =>
      trackOrder(userId, args.orderId ? String(args.orderId) : undefined),
  },
  {
    name: "cancel_order",
    title: "Cancel order",
    description:
      "Cancel an order by id. Allowed only before it is OUT_FOR_DELIVERY.",
    inputShape: {
      orderId: z.string().describe("the order id to cancel"),
    },
    handler: async (userId, args) => cancelOrder(userId, String(args.orderId)),
  },
];

// Extra helper tools exposed to the Genie agent only (not required by the brief,
// but make multi-turn editing — 'remove the paneer', 'start over' — reliable).
export const agentExtraTools: ToolDef[] = [
  {
    name: "remove_from_cart",
    title: "Remove from cart",
    description: "Remove a dish from the cart by dish id.",
    inputShape: { dishId: z.string() },
    handler: async (userId, args) => removeFromCart(userId, String(args.dishId)),
  },
  {
    name: "set_cart_quantity",
    title: "Set cart quantity",
    description: "Set the quantity of a dish already in the cart (0 removes it).",
    inputShape: { dishId: z.string(), qty: z.number().int() },
    handler: async (userId, args) =>
      setCartItemQty(userId, String(args.dishId), Number(args.qty)),
  },
  {
    name: "clear_cart",
    title: "Clear cart",
    description: "Empty the cart entirely (use when switching restaurants).",
    inputShape: {},
    handler: async (userId) => clearCart(userId),
  },
];

export const allToolsByName: Record<string, ToolDef> = Object.fromEntries(
  [...tools, ...agentExtraTools].map((t) => [t.name, t]),
);
