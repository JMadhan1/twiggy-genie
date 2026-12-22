import { Router } from "express";
import { z } from "zod";
import { signup, login, getUser, updateProfile, toProfile } from "../commerce/users.js";
import { requireAuth } from "./middleware.js";
import { clearCart, voidConfirmations } from "../commerce/cart.js";

export const authRouter = Router();

const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  name: z.string().optional(),
  city: z.string().optional(),
  diet: z.enum(["veg", "egg", "eggetarian", "nonveg", "jain"]).optional(),
  allergens: z.array(z.string()).optional(),
  addressLine: z.string().optional(),
  defaultBudget: z.number().int().positive().optional(),
});

authRouter.post("/signup", async (req, res) => {
  const input = signupSchema.parse(req.body);
  const { token, user } = await signup(input);
  res.status(201).json({ token, user: publicUser(user) });
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string(),
});

// Slow down password guessing: 10 tries per email and address every 10 minutes.
const attempts = new Map<string, { n: number; until: number }>();
function tooManyAttempts(key: string): boolean {
  const now = Date.now();
  if (attempts.size > 10_000) attempts.clear();
  const a = attempts.get(key);
  if (!a || a.until < now) {
    attempts.set(key, { n: 1, until: now + 600_000 });
    return false;
  }
  return ++a.n > 10;
}

authRouter.post("/login", async (req, res) => {
  if (tooManyAttempts(`${req.ip}:${String(req.body?.email).toLowerCase()}`)) {
    res.status(429).json({ error: "Too many attempts. Try again in 10 minutes." });
    return;
  }
  const { email, password } = loginSchema.parse(req.body);
  const { token, user } = await login(email, password);
  res.json({ token, user: publicUser(user) });
});

authRouter.get("/me", requireAuth, async (req, res) => {
  const user = await getUser(req.userId!);
  res.json({ user: publicUser(user), profile: toProfile(user) });
});

const profileSchema = z.object({
  name: z.string().optional(),
  city: z.string().optional(),
  diet: z.enum(["veg", "egg", "eggetarian", "nonveg", "jain"]).optional(),
  allergens: z.array(z.string()).optional(),
  addressLine: z.string().optional(),
  defaultBudget: z.number().int().positive().optional(),
});

authRouter.patch("/me", requireAuth, async (req, res) => {
  const patch = profileSchema.parse(req.body);
  const user = await updateProfile(req.userId!, patch);
  // the old cart may now be unsafe or from another city
  if (patch.city || patch.diet || patch.allergens) await clearCart(req.userId!);
  else if (patch.addressLine) await voidConfirmations(req.userId!);
  res.json({ user: publicUser(user), profile: toProfile(user) });
});

function publicUser(user: {
  id: string;
  email: string;
  name: string;
  city: string;
  diet: string;
  allergens: string[];
  addressLine: string;
  defaultBudget: number;
}) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    city: user.city,
    diet: user.diet,
    allergens: user.allergens,
    addressLine: user.addressLine,
    defaultBudget: user.defaultBudget,
  };
}
