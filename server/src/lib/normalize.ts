// Callers spell things many ways. A spelling we fail to recognise must never
// quietly turn a safety rule off, so profile input is canonicalised here.

const ALLERGEN_ALIASES: Record<string, string[]> = {
  dairy: ["dairy", "milk", "lactose", "cheese", "butter", "paneer", "curd", "ghee", "cream"],
  egg: ["egg"],
  gluten: ["gluten", "wheat", "maida"],
  peanut: ["peanut", "groundnut"],
  shellfish: ["shellfish", "prawn", "shrimp", "crab", "lobster", "seafood"],
  soy: ["soy", "soya", "soybean"],
  tree_nut: ["treenut", "almond", "cashew", "walnut", "pistachio", "hazelnut"],
};

/** "Peanuts" -> ["peanut"], "nuts" -> both nut groups, "Tree Nut" -> ["tree_nut"]. */
export function normalizeAllergens(input: readonly string[]): string[] {
  const out = new Set<string>();
  for (const raw of input.flatMap((a) => a.split(/[,;]|\band\b/i))) {
    const flat = raw.toLowerCase().replace(/allerg\w*|\bfree\b|\bno\b|intoleran\w*/g, "").replace(/[^a-z]/g, "");
    if (!flat || flat === "none") continue;
    const word = flat.replace(/s$/, "");
    if (word === "nut") {
      out.add("peanut").add("tree_nut");
      continue;
    }
    const hit = Object.entries(ALLERGEN_ALIASES).find(([, names]) => names.includes(word) || names.includes(flat));
    out.add(hit ? hit[0] : raw.trim().toLowerCase());
  }
  return [...out];
}

/** Returns null for a diet we do not know, so callers can refuse it. */
export function parseDiet(input: string): "veg" | "egg" | "nonveg" | "jain" | null {
  const d = input.toLowerCase().replace(/[^a-z]/g, "");
  if (d.startsWith("jain")) return "jain";
  if (d.startsWith("nonveg")) return "nonveg";
  if (d.startsWith("egg")) return "egg";
  if (d === "veg" || d === "vegetarian" || d === "pureveg") return "veg";
  return null;
}

const CITY_ALIASES: Record<string, string> = {
  bengaluru: "Bengaluru", bangalore: "Bengaluru", mumbai: "Mumbai", bombay: "Mumbai",
  delhi: "Delhi", newdelhi: "Delhi", hyderabad: "Hyderabad", chennai: "Chennai",
  madras: "Chennai", pune: "Pune", poona: "Pune",
};

export function normalizeCity(input: string): string {
  return CITY_ALIASES[input.toLowerCase().replace(/[^a-z]/g, "")] ?? input.trim();
}
