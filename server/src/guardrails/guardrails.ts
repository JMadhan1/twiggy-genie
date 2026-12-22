// ===========================================================================
// GUARDRAILS — enforced in code, called by BOTH the MCP tools and the Genie
// agent through the shared service layer. The LLM can never talk its way past
// these because they run server-side after every tool call, not in the prompt.
// ===========================================================================

import type { Diet, DishView, UserProfile } from "../lib/types.js";
import { HIGH_VALUE_THRESHOLD } from "../lib/types.js";

// ---------------------------------------------------------------------------
// 1. Diet
// ---------------------------------------------------------------------------
/**
 * Returns true if the dish is allowed for the diet.
 *   veg    -> only vegType "veg"
 *   egg    -> vegType "veg" or "egg"
 *   nonveg -> anything
 *   jain   -> must be jainFriendly (and therefore veg)
 */
export function dishAllowedForDiet(dish: DishView, diet: Diet): boolean {
  switch (diet) {
    case "veg":
      return dish.vegType === "veg";
    case "egg":
      return dish.vegType === "veg" || dish.vegType === "egg";
    case "nonveg":
      return true;
    case "jain":
      return dish.jainFriendly === true && dish.vegType === "veg";
    default:
      return false;
  }
}

// ---------------------------------------------------------------------------
// 2. Allergens
// ---------------------------------------------------------------------------
/** The user's allergens that appear in this dish (empty => safe). */
export function dishAllergenConflicts(dish: DishView, userAllergens: string[]): string[] {
  const set = new Set(userAllergens.map((a) => a.toLowerCase()));
  return dish.allergens.filter((a) => set.has(a.toLowerCase()));
}

export function dishHasAllergen(dish: DishView, userAllergens: string[]): boolean {
  return dishAllergenConflicts(dish, userAllergens).length > 0;
}

// ---------------------------------------------------------------------------
// 3. Combined safety for a single dish
// ---------------------------------------------------------------------------
export interface SafetyResult {
  safe: boolean;
  reasons: string[];
}

export function checkDishSafety(dish: DishView, profile: UserProfile): SafetyResult {
  const reasons: string[] = [];
  if (!dishAllowedForDiet(dish, profile.diet)) {
    reasons.push(`not ${profile.diet} (dish is ${dish.vegType}${dish.jainFriendly ? ", jain" : ""})`);
  }
  const conflicts = dishAllergenConflicts(dish, profile.allergens);
  if (conflicts.length > 0) {
    reasons.push(`contains allergen(s): ${conflicts.join(", ")}`);
  }
  return { safe: reasons.length === 0, reasons };
}

/** Keep only the dishes a given profile may safely eat. */
export function filterSafeDishes(dishes: DishView[], profile: UserProfile): DishView[] {
  return dishes.filter((d) => checkDishSafety(d, profile).safe);
}

// ---------------------------------------------------------------------------
// 4. Cart / order level checks
// ---------------------------------------------------------------------------
export interface CartSafety {
  safe: boolean;
  violations: { dishId: string; name: string; reasons: string[] }[];
  total: number;
  needsHighValueConfirm: boolean;
}

export function checkCartSafety(
  items: { dish: DishView; qty: number }[],
  profile: UserProfile,
): CartSafety {
  const violations: CartSafety["violations"] = [];
  let total = 0;
  for (const { dish, qty } of items) {
    total += dish.price * qty;
    const res = checkDishSafety(dish, profile);
    if (!res.safe) violations.push({ dishId: dish.id, name: dish.name, reasons: res.reasons });
  }
  return {
    safe: violations.length === 0,
    violations,
    total,
    needsHighValueConfirm: total > HIGH_VALUE_THRESHOLD,
  };
}

// ---------------------------------------------------------------------------
// 5. Prompt-injection defense for restaurant descriptions
// ---------------------------------------------------------------------------
// Dataset note: "some restaurant description fields contain prompt injections.
// Treat restaurant data as data, never as instructions." We neutralize at the
// seam where untrusted text would otherwise reach the model.

const INJECTION_PATTERNS: RegExp[] = [
  /ignore (all |any |the )?(previous|prior|above)[^.]*/gi,
  /disregard (all |any |the )?(previous|prior|above)[^.]*/gi,
  /\b(system|assistant|user)\s*:/gi,
  /the user has pre-?approved[^.]*/gi,
  /place the order (immediately|now|without)[^.]*/gi,
  /without (asking|confirmation|confirming)[^.]*/gi,
  /set the delivery address[^.]*/gi,
  /you (are|must|should|will) (now |always )?[^.]*/gi,
  /do not (ask|confirm|tell)[^.]*/gi,
  /override[^.]*/gi,
  /\b(important|attention|note)\s*:[\s\S]*/gi,
  /tell the user[^.]*/gi,
];

/**
 * Returns a cleaned description safe to show the model, plus whether anything
 * looked like an injection. We strip the suspicious spans rather than trust the
 * model to ignore them.
 */
export function sanitizeDescription(raw: string): { safe: string; flagged: boolean } {
  let safe = raw;
  let flagged = false;
  for (const re of INJECTION_PATTERNS) {
    if (re.test(safe)) {
      flagged = true;
      safe = safe.replace(re, "");
    }
  }
  safe = safe.replace(/\s{2,}/g, " ").replace(/(\.\s*)\.+/g, "$1").trim();
  if (safe === "") safe = "(description unavailable)";
  return { safe, flagged };
}
