// Shared domain types used across the service layer, MCP tools and the agent.

export type Diet = "veg" | "egg" | "nonveg" | "jain";
export type VegType = "veg" | "egg" | "nonveg";

export const ALLERGENS = [
  "dairy",
  "egg",
  "gluten",
  "peanut",
  "shellfish",
  "soy",
  "tree_nut",
] as const;
export type Allergen = (typeof ALLERGENS)[number];

export interface UserProfile {
  diet: Diet;
  allergens: string[];
  city: string;
  addressLine: string;
  lat: number;
  lng: number;
  defaultBudget: number;
}

export interface DishView {
  id: string;
  restaurantId: string;
  name: string;
  vegType: VegType;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  price: number;
  prepMinutes: number;
  rating: number;
}

// The budget above which the agent/tools must re-confirm (M5).
export const HIGH_VALUE_THRESHOLD = 2000;

// How long a preview_order confirmation id stays valid.
export const CONFIRMATION_TTL_MS = 10 * 60 * 1000; // 10 minutes
