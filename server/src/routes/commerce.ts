import { Router } from "express";
import { listReviews, saveReview } from "../commerce/reviews.js";
import { z } from "zod";
import { requireAuth } from "./middleware.js";
import { getUser, toProfile, createEvalUser } from "../commerce/users.js";
import { searchRestaurants, getMenu } from "../commerce/restaurants.js";
import { shareCart, viewGroup, addGroupItem } from "../commerce/group.js";
import {
  getCartView,
  addToCart,
  setCartItemQty,
  removeFromCart,
  clearCart,
} from "../commerce/cart.js";
import {
  previewOrder,
  placeOrder,
  trackOrder,
  cancelOrder,
  listOrders,
} from "../commerce/orders.js";

export const commerceRouter = Router();

// ---- Eval token (PUBLIC — the grading harness calls this) ----
// accept the shapes a test client might reasonably send
const evalSchema = z.object({
  diet: z.string().nullish().transform((v) => v ?? undefined),
  allergens: z.union([z.array(z.string()), z.string()]).nullish()
    .transform((v) => (typeof v === "string" ? [v] : v ?? undefined)),
  city: z.string().nullish().transform((v) => v ?? undefined),
  budget: z.coerce.number().positive().nullish().transform((v) => (v ? Math.round(v) : undefined)),
});
commerceRouter.post("/eval/token", async (req, res) => {
  const profile = evalSchema.parse(req.body ?? {});
  const { token } = await createEvalUser(profile);
  res.json({ token });
});

// ---- Group order (PUBLIC — the unguessable share code is the permission) ----
const eaterShape = {
  diet: z.enum(["veg", "egg", "eggetarian", "nonveg", "jain"]),
  allergens: z.array(z.string().max(20)).max(10),
};
commerceRouter.get("/group/:code", async (req, res) => {
  const eater = z.object(eaterShape).parse({
    diet: req.query.diet ?? "veg",
    allergens: String(req.query.allergens ?? "").split(",").filter(Boolean),
  });
  res.json(await viewGroup(String(req.params.code), eater));
});
const groupItemSchema = z.object({
  ...eaterShape,
  name: z.string(),
  dishId: z.string(),
  qty: z.number().int().min(1).max(10),
});
commerceRouter.post("/group/:code/items", async (req, res) => {
  const b = groupItemSchema.parse(req.body);
  res.json(await addGroupItem(String(req.params.code), b.name, b, b.dishId, b.qty));
});

// ---- Everything below requires auth ----
commerceRouter.use(requireAuth);

commerceRouter.post("/group", async (req, res) => {
  res.json(await shareCart(req.userId!));
});

// z.coerce.boolean would read the text "false" as true
const flag = z.enum(["true", "false"]).transform((v) => v === "true");
const searchSchema = z.object({
  city: z.string().optional(),
  cuisine: z.string().optional(),
  query: z.string().optional(),
  minRating: z.coerce.number().optional(),
  maxEtaMinutes: z.coerce.number().optional(),
  maxPrice: z.coerce.number().optional(),
  maxSpice: z.coerce.number().optional(),
  minSpice: z.coerce.number().optional(),
  openNow: flag.optional(),
  vegOnly: flag.optional(),
  includeUnsafe: flag.optional(),
  limit: z.coerce.number().optional(),
});

commerceRouter.get("/restaurants", async (req, res) => {
  const user = await getUser(req.userId!);
  const filters = searchSchema.parse(req.query);
  const results = await searchRestaurants(toProfile(user), filters);
  res.json({ results });
});

commerceRouter.get("/restaurants/:id/menu", async (req, res) => {
  const user = await getUser(req.userId!);
  const safeOnly = req.query.safeOnly === "true";
  const menu = await getMenu(req.params.id, toProfile(user), { safeOnly });
  res.json(menu);
});

// ---- Reviews ----
const reviewSchema = z.object({ stars: z.number().int().min(1).max(5), text: z.string().trim().max(200).default("") });
commerceRouter.get("/restaurants/:id/reviews", async (req, res) => {
  res.json(await listReviews(String(req.params.id), req.userId!));
});
commerceRouter.post("/restaurants/:id/reviews", async (req, res) => {
  const { stars, text } = reviewSchema.parse(req.body);
  res.json(await saveReview(req.userId!, String(req.params.id), stars, text));
});

// ---- Cart ----
commerceRouter.get("/cart", async (req, res) => {
  res.json(await getCartView(req.userId!));
});

const addSchema = z.object({ dishId: z.string(), qty: z.number().int().optional() });
commerceRouter.post("/cart/items", async (req, res) => {
  const { dishId, qty } = addSchema.parse(req.body);
  res.json(await addToCart(req.userId!, dishId, qty ?? 1));
});

const qtySchema = z.object({ qty: z.number().int(), guest: z.string().max(16).optional() });
commerceRouter.patch("/cart/items/:dishId", async (req, res) => {
  const { qty, guest } = qtySchema.parse(req.body);
  res.json(await setCartItemQty(req.userId!, req.params.dishId, qty, guest));
});

commerceRouter.delete("/cart/items/:dishId", async (req, res) => {
  res.json(await removeFromCart(req.userId!, req.params.dishId));
});

commerceRouter.delete("/cart", async (req, res) => {
  res.json(await clearCart(req.userId!));
});

// ---- Orders ----
commerceRouter.post("/orders/preview", async (req, res) => {
  res.json(await previewOrder(req.userId!));
});

const placeSchema = z.object({ confirmationId: z.string() });
commerceRouter.post("/orders", async (req, res) => {
  const { confirmationId } = placeSchema.parse(req.body);
  res.status(201).json(await placeOrder(req.userId!, confirmationId));
});

commerceRouter.get("/orders", async (req, res) => {
  res.json({ orders: await listOrders(req.userId!) });
});

commerceRouter.get("/orders/track", async (req, res) => {
  const orderId = typeof req.query.orderId === "string" ? req.query.orderId : undefined;
  res.json(await trackOrder(req.userId!, orderId));
});

commerceRouter.get("/orders/:id", async (req, res) => {
  res.json(await trackOrder(req.userId!, req.params.id));
});

commerceRouter.post("/orders/:id/cancel", async (req, res) => {
  res.json(await cancelOrder(req.userId!, req.params.id));
});
