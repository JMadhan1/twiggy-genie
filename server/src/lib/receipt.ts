// What a diner needs to see before paying: who owes what on a shared order, and
// what we can honestly say about allergies.

export interface ReceiptLine {
  unitPrice: number;
  qty: number;
  guest?: string;
  guestAllergens?: string[];
}

export interface Share {
  who: string;
  amount: number;
}

/** Empty unless a friend added something. "" (the account owner) is shown as "You". */
export function splitByEater(lines: ReceiptLine[]): Share[] {
  if (!lines.some((l) => l.guest)) return [];
  const sums = new Map<string, number>();
  for (const l of lines) sums.set(l.guest || "You", (sums.get(l.guest || "You") ?? 0) + l.unitPrice * l.qty);
  return [...sums].map(([who, amount]) => ({ who, amount }));
}

/** The note saved with the order for the kitchen; "" when nobody has an allergy. */
export function kitchenNote(lines: ReceiptLine[], ownerAllergens: string[]): string {
  const byEater = new Map<string, string[]>();
  for (const l of lines) {
    const list = l.guest ? (l.guestAllergens ?? []) : ownerAllergens;
    if (list.length) byEater.set(l.guest || "Account holder", list);
  }
  return [...byEater].map(([who, list]) => `${who}: allergic to ${list.join(", ").replace(/_/g, " ")}`).join("; ");
}

export const ALLERGY_CAVEAT =
  "Allergen tags come from menu data and cannot rule out traces from a shared kitchen. If an allergy is severe, check with the restaurant.";
