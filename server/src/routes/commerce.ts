import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "./middleware.js";
import { getUser, toProfile, createEvalUser } from "../commerce/users.js";
import { searchRestaurants, getMenu } from "../commerce/restaurants.js";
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
const evalSchema = z.object({
  diet: z.string().optional(),
  allergens: z.array(z.string()).optional(),
  city: z.string().optional(),
  budget: z.number().int().optional(),
});
commerceRouter.post("/eval/token", async (req, res) => {
  const profile = evalSchema.parse(req.body ?? {});
  const { token } = await createEvalUser(profile);
  res.json({ token });
});

// ---- Everything below requires auth ----
commerceRouter.use(requireAuth);

const searchSchema = z.object({
  city: z.string().optional(),
  cuisine: z.string().optional(),
  query: z.string().optional(),
  minRating: z.coerce.number().optional(),
  maxEtaMinutes: z.coerce.number().optional(),
  maxPrice: z.coerce.number().optional(),
  maxSpice: z.coerce.number().optional(),
  minSpice: z.coerce.number().optional(),
  openNow: z.coerce.boolean().optional(),
  includeUnsafe: z.coerce.boolean().optional(),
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

// ---- Cart ----
commerceRouter.get("/cart", async (req, res) => {
  res.json(await getCartView(req.userId!));
});

const addSchema = z.object({ dishId: z.string(), qty: z.number().int().optional() });
commerceRouter.post("/cart/items", async (req, res) => {
  const { dishId, qty } = addSchema.parse(req.body);
  res.json(await addToCart(req.userId!, dishId, qty ?? 1));
});

const qtySchema = z.object({ qty: z.number().int() });
commerceRouter.patch("/cart/items/:dishId", async (req, res) => {
  const { qty } = qtySchema.parse(req.body);
  res.json(await setCartItemQty(req.userId!, req.params.dishId, qty));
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
