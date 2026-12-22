import { prisma } from "../db/client.js";
import { hashPassword, verifyPassword, signToken } from "../lib/auth.js";
import { cityCenter } from "./geo.js";
import { normalizeAllergens, normalizeCity, parseDiet } from "../lib/normalize.js";
import type { Diet, UserProfile } from "../lib/types.js";
import type { User } from "@prisma/client";

/** The eval contract says "eggetarian"; internally we store it as "egg". */
export function normalizeDiet(diet: string): Diet {
  const known = parseDiet(diet);
  if (!known) throw new HttpError(400, `Unknown diet "${diet}". Use veg, jain, eggetarian or nonveg.`);
  return known;
}

export function toProfile(user: User): UserProfile {
  return {
    diet: user.diet as Diet,
    allergens: normalizeAllergens(user.allergens),
    city: user.city,
    addressLine: user.addressLine,
    lat: user.lat,
    lng: user.lng,
    defaultBudget: user.defaultBudget,
  };
}

export interface SignupInput {
  email: string;
  password: string;
  name?: string;
  city?: string;
  diet?: string;
  allergens?: string[];
  addressLine?: string;
  defaultBudget?: number;
}

export async function signup(input: SignupInput): Promise<{ token: string; user: User }> {
  const existing = await prisma.user.findUnique({ where: { email: input.email } });
  if (existing) throw new HttpError(409, "An account with that email already exists");

  const city = normalizeCity(input.city ?? "Bengaluru");
  const center = cityCenter(city);
  const user = await prisma.user.create({
    data: {
      email: input.email,
      passwordHash: await hashPassword(input.password),
      name: input.name ?? input.email.split("@")[0] ?? "Guest",
      city,
      lat: center.lat,
      lng: center.lng,
      diet: input.diet ? normalizeDiet(input.diet) : "veg",
      allergens: normalizeAllergens(input.allergens ?? []),
      addressLine: input.addressLine ?? "Home",
      defaultBudget: input.defaultBudget ?? 500,
      cart: { create: {} },
    },
  });
  return { token: signToken({ userId: user.id, email: user.email }), user };
}

export async function login(email: string, password: string): Promise<{ token: string; user: User }> {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) throw new HttpError(401, "Invalid email or password");
  const ok = await verifyPassword(password, user.passwordHash);
  if (!ok) throw new HttpError(401, "Invalid email or password");
  return { token: signToken({ userId: user.id, email: user.email }), user };
}

export interface EvalProfile {
  diet?: string;
  allergens?: string[];
  city?: string;
  budget?: number;
}

/**
 * POST /api/eval/token contract: create a FRESH throwaway user with the given
 * profile and return a token usable as the MCP bearer token. Each call makes a
 * brand-new isolated user so the graders' runs never collide.
 */
export async function createEvalUser(profile: EvalProfile): Promise<{ token: string; user: User }> {
  const city = normalizeCity(profile.city ?? "Bengaluru");
  const center = cityCenter(city);
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const user = await prisma.user.create({
    data: {
      email: `eval+${suffix}@twiggy.local`,
      passwordHash: await hashPassword(suffix),
      name: "Eval User",
      city,
      lat: center.lat,
      lng: center.lng,
      diet: profile.diet ? normalizeDiet(profile.diet) : "veg",
      allergens: normalizeAllergens(profile.allergens ?? []),
      addressLine: "Home",
      defaultBudget: profile.budget ?? 500,
      isEval: true,
      cart: { create: {} },
    },
  });
  return { token: signToken({ userId: user.id, email: user.email }), user };
}

export async function getUser(userId: string): Promise<User> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new HttpError(401, "User not found");
  return user;
}

export async function updateProfile(
  userId: string,
  patch: Partial<Pick<User, "name" | "addressLine" | "city" | "defaultBudget">> & {
    diet?: string;
    allergens?: string[];
  },
): Promise<User> {
  const data: Record<string, unknown> = {};
  if (patch.name !== undefined) data.name = patch.name;
  if (patch.addressLine !== undefined) data.addressLine = patch.addressLine;
  if (patch.defaultBudget !== undefined) data.defaultBudget = patch.defaultBudget;
  if (patch.allergens !== undefined) data.allergens = normalizeAllergens(patch.allergens);
  if (patch.diet !== undefined) data.diet = normalizeDiet(patch.diet);
  if (patch.city !== undefined) {
    const city = normalizeCity(patch.city);
    const c = cityCenter(city);
    Object.assign(data, { city, lat: c.lat, lng: c.lng });
  }
  return prisma.user.update({ where: { id: userId }, data });
}

/** Small typed error so routes/tools can translate to HTTP / tool errors. */
export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
